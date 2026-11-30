// Checks active duels against Codeforces and finishes the ones that have been decided.

import pool from '../db.js';
import { getEarliestSubmission } from './codeforces.js';
import { duelDecide } from './duel.js';

// How long to wait after one round of checks finishes before starting the next.
const POLL_INTERVAL_MS = 10_000;

// Codeforces asks API clients to make at most one request every 2 seconds.
const CODEFORCES_REQUEST_GAP_MS = 2_000;

// Wraps an async function so calls to it start at least `gapMs` apart, however they are made.
export function spaceOut(fn, gapMs) {
    let nextFreeAt = 0;
    return async (...args) => {
        const now = Date.now();
        const wait = Math.max(0, nextFreeAt - now);
        nextFreeAt = now + wait + gapMs;
        if (wait > 0) {
            await new Promise((resolve) => setTimeout(resolve, wait));
        }
        return fn(...args);
    };
}

const spacedGetEarliestSubmission = spaceOut(getEarliestSubmission, CODEFORCES_REQUEST_GAP_MS);

// Asks Codeforces whether either player has solved the duel's problem, and returns the columns
// to update in the duels row, or null if there is nothing to save yet.
// `duel` is a duels row joined with both players' Codeforces handles.
// `getSubmission` looks up a player's earliest submission; tests pass in a fake so they never call Codeforces.
export async function checkDuel(duel, now, getSubmission = getEarliestSubmission) {
    // These run one after the other; pollActiveDuels passes a getSubmission that spaces them out.
    const player1Submission = await getSubmission(duel.player1_handle, duel.problem_id, duel.started_at);
    const player2Submission = await getSubmission(duel.player2_handle, duel.problem_id, duel.started_at);

    const result = duelDecide({
        startTime: duel.started_at,
        durationSeconds: duel.duration_seconds,
        now,
        player1Submission,
        player2Submission,
    });
    if (result === null) {
        return null;
    }

    // Only save solves that counted, so a solve after the timer hit 0, or a submission that might
    // still be rejected, isn't mistaken for a real one.
    const endTime = new Date(duel.started_at.getTime() + duel.duration_seconds * 1000);
    return {
        result,
        ended_at: now,
        player1_submission_at: solveThatCounted(player1Submission, endTime),
        player2_submission_at: solveThatCounted(player2Submission, endTime),
    };
}

// Returns the submission's time if it was accepted and made by the end of the duel, or null otherwise.
function solveThatCounted(submission, endTime) {
    if (submission?.status === 'accepted' && submission.time <= endTime) {
        return submission.time;
    }
    return null;
}

// Saves a decided duel. Returns true if this call finished it, or false if it was no longer active
// (e.g. another poll already finished it), in which case nothing is changed.
export async function finishDuel(duelId, update) {
    const { rowCount } = await pool.query(
        `UPDATE duels
         SET status = 'finished',
             result = $2,
             ended_at = $3,
             player1_submission_at = $4,
             player2_submission_at = $5
         WHERE id = $1 AND status = 'active'`,
        [
            duelId,
            update.result,
            update.ended_at,
            update.player1_submission_at,
            update.player2_submission_at,
        ]
    );
    return rowCount === 1;
}

// Checks every active duel once and finishes the ones that have been decided.
// A duel whose check fails (e.g. Codeforces is down) is logged and left active for the next poll,
// without stopping the other duels from being checked.
// Returns how many duels were checked, finished, and failed.
export async function pollActiveDuels({ now = () => new Date(), getSubmission = spacedGetEarliestSubmission } = {}) {
    const { rows: duels } = await pool.query(
        `SELECT d.id, d.problem_id, d.started_at, d.duration_seconds,
                p1.cf_handle AS player1_handle,
                p2.cf_handle AS player2_handle
         FROM duels d
         JOIN users p1 ON p1.username = d.player1_username
         JOIN users p2 ON p2.username = d.player2_username
         WHERE d.status = 'active'
         ORDER BY d.started_at`
    );

    const summary = { checked: duels.length, finished: 0, failed: 0 };
    for (const duel of duels) {
        try {
            const update = await checkDuel(duel, now(), getSubmission);
            if (update && await finishDuel(duel.id, update)) {
                summary.finished += 1;
            }
        } catch (err) {
            summary.failed += 1;
            console.error(`Could not check duel ${duel.id}:`, err.message);
        }
    }
    return summary;
}

// Starts polling active duels in the background, one round every POLL_INTERVAL_MS.
// Each round starts only after the previous one finishes, so slow Codeforces responses never
// make rounds overlap. Returns a function that stops the poller.
export function startDuelPoller({ intervalMs = POLL_INTERVAL_MS, ...pollOptions } = {}) {
    let timer = null;
    let stopped = false;

    async function round() {
        try {
            await pollActiveDuels(pollOptions);
        } catch (err) {
            // e.g. the database is unreachable; try again next round.
            console.error('Duel poller round failed:', err.message);
        }
        if (!stopped) {
            timer = setTimeout(round, intervalMs);
        }
    }

    timer = setTimeout(round, 0);
    return () => {
        stopped = true;
        clearTimeout(timer);
    };
}
