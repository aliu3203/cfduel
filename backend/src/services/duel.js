import pool from '../db.js';
import { selectDuelProblem } from './duelProblem.js';

/* 
Sanjay [GenAI Use] Prompt:
Implement US3 duel creation (given context of our existing database). Make sure to lock concurrent transactions to stop overwrites.
Generate an initial UML diagram for your thought process before writing your code.
 * [GenAI Use] AI-generated or substantially AI-assisted functions:
 *
 * - DuelError
 * - createDuel
 * - validateDuelId
 * - lockDuel
 * - checkPending
 * - acceptDuel
 * - cancelDuel
 * - readyDuel
 * - duelDTO
 * - getDuelState
 * - getDuelRequests
 * - startDuel
Reflection: I used the methods outlined in the Gen AI Lecture 19 for this section, and most of the code in these functions is AI generated. However, reviewing the code 
proved to be difficult and there were a few implementation bugs in the createDuel/checkPending function, where requests where not going through. This was somewhat difficult to find when searching.
We lock the database between query so that requests that come near each other do not modify the same rows in the database, violating ACID Consistency.
The READY method here does the same thing even if its called multiple times, making sure that duplicates don't cause an "un"ready (since we already have an unready function)
*/

export class DuelError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

export async function createDuel(userId, oppUsername, problemRating) {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Lock both users in a consistent order.
        // This prevents simultaneous requests from bypassing
        // the pending-duel restrictions.
        const { rows: users } = await client.query(
            `SELECT id, username, cf_handle
             FROM users
             WHERE id = $1 OR username = $2
             ORDER BY id
             FOR UPDATE`,
            [userId, oppUsername]
        );

        const challenger = users.find(
            user => user.id === userId
        );

        const opponent = users.find(
            user => user.username.toLowerCase() === oppUsername.toLowerCase()
        );

        // Check that the users exist.
        if (!challenger) {
            throw new DuelError(404, 'Challenger not found');
        }

        if (!opponent) {
            throw new DuelError(404, 'This is an invalid user');
        }

        // Prevent self-challenges.
        if (challenger.id === opponent.id) {
            throw new DuelError(400, 'You cannot challenge yourself');
        }

        // Both players need linked Codeforces handles.
        if (!challenger.cf_handle) {
            throw new DuelError(
                403,
                'You must link your Codeforces handle first'
            );
        }

        if (!opponent.cf_handle) {
            throw new DuelError(
                409,
                'This user has not linked a Codeforces handle'
            );
        }

        // Challenger cannot already be in an active duel.
        const { rows: activeDuels } = await client.query(
            `SELECT id
             FROM duels
             WHERE status = 'active'
               AND (
                   player1_username = $1
                   OR player2_username = $1
               )
             LIMIT 1`,
            [challenger.username]
        );

        if (activeDuels.length > 0) {
            throw new DuelError(409, 'You are already in a duel');
        }

        // Challenger cannot have an unexpired outgoing request.
        const { rows: pendingDuels } = await client.query(
            `SELECT id
             FROM duels
             WHERE player1_username = $1
               AND status = 'pending'
               AND expires_at > NOW()
             LIMIT 1`,
            [challenger.username]
        );

        if (pendingDuels.length > 0) {
            throw new DuelError(
                409,
                'You already have a pending duel request'
            );
        }

        // Prevent reverse challenges.
        // If the opponent already challenged the current user,
        // the current user must respond to that challenge.
        const { rows: reverseDuels } = await client.query(
            `SELECT id
             FROM duels
             WHERE player1_username = $1
               AND player2_username = $2
               AND status = 'pending'
               AND expires_at > NOW()
             LIMIT 1`,
            [opponent.username, challenger.username]
        );

        if (reverseDuels.length > 0) {
            throw new DuelError(
                409,
                'This user has already challenged you'
            );
        }

        // Create a pending duel.
        // The specific Codeforces problem is not chosen yet.
        const { rows: created } = await client.query(
            `INSERT INTO duels (
                player1_username,
                player2_username,
                status,
                problem_rating,
                expires_at
             )
             VALUES (
                $1,
                $2,
                'pending',
                $3,
                NOW() + INTERVAL '10 minutes'
             )
             RETURNING id::text AS id, expires_at`,
            [
                challenger.username,
                opponent.username,
                problemRating
            ]
        );

        await client.query('COMMIT');

        // Return the exact fields required by the API contract.
        return {
            id: created[0].id,
            expiresAt: created[0].expires_at.toISOString()
        };

    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

/* ai-assisted implementation, duelDecide and winsIfAccepted below by Kyle Lei
Prompt: (after asking which parts I could do without US1-US3) for now just simply have the first
accepted result we see win.
Reflection: Claude Code heled me write the function with TDD process test first and I reviewed each step or wrote part of. 
This is a pure function so all I had to do was check the logic. Since it is free of any network calls everything is able to run basically instantaneously
Follow-up prompt: I pasted Andrew's suggestion to pass in two submission objects instead of two times,
and to wait while the earlier submission is still being judged.
Reflection: Claude helped me refactor it so that it would take in submission object which included changing the all the tests and helper functions in there.
I checked that the logic was still the same with the addition of evaluating judging cases.
*/
// Rules for deciding how a duel stands at a given moment.
// Returns the winner ('player1' or 'player2'), 'draw', or null while the duel is still going.
// These match the values stored in the duels table's result column.
// Each player's submission is their earliest one that wasn't rejected, as { time, status }, or null.
// A submission still being judged might be accepted, so it makes the duel wait for its verdict.
export function duelDecide({ startTime, durationSeconds, now, player1Submission, player2Submission }) {
    const endTime = new Date(startTime.getTime() + durationSeconds * 1000);
    const player1SubmitTime = player1Submission?.time;
    const player2SubmitTime = player2Submission?.time;

    // A submission counts if it was made by the time the timer hit 0, even if we only see it later.
    const player1SubmittedInTime = player1SubmitTime && player1SubmitTime <= endTime;
    const player2SubmittedInTime = player2SubmitTime && player2SubmitTime <= endTime;

    if (player1SubmittedInTime && player2SubmittedInTime) {
        if (player1SubmitTime < player2SubmitTime) {
            return winsIfAccepted('player1', player1Submission);
        }
        if (player2SubmitTime < player1SubmitTime) {
            return winsIfAccepted('player2', player2Submission);
        }
        // Same second: a draw once both are accepted.
        const bothAccepted = player1Submission.status === 'accepted' && player2Submission.status === 'accepted';
        return bothAccepted ? 'draw' : null;
    }
    if (player1SubmittedInTime) {
        return winsIfAccepted('player1', player1Submission);
    }
    if (player2SubmittedInTime) {
        return winsIfAccepted('player2', player2Submission);
    }
    if (now >= endTime) {
        return 'draw';
    }
    return null; // still going
}

// The player wins if their submission is accepted; if it is still being judged, wait (null).
function winsIfAccepted(player, submission) {
    return submission.status === 'accepted' ? player : null;
}

function validateDuelId(duelId) {
    if (!/^[1-9]\d*$/.test(String(duelId))) {
        throw new DuelError(400, 'Invalid duel ID');
    }
}

// Lock the duel row so concurrent accept/reject/ready
// requests cannot modify the same state simultaneously.
async function lockDuel(client, duelId, userId) {
    validateDuelId(duelId);

    const { rows } = await client.query(
        `SELECT d.*, u.username AS actor_username
         FROM duels d
         JOIN users u ON u.id = $2
         WHERE d.id = $1
         FOR UPDATE OF d`,
        [duelId, userId]
    );

    if (rows.length === 0) {
        throw new DuelError(404, 'Duel not found');
    }

    return rows[0];
}

function checkPending(duel) {
    if (duel.status !== 'pending') {
        throw new DuelError(409, 'Duel is no longer pending');
    }

    if (!duel.expires_at || duel.expires_at <= new Date()) {
        throw new DuelError(409, 'Duel request has expired');
    }
}

// Opponent accepts the challenge.
export async function acceptDuel(duelId, userId) {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const duel = await lockDuel(client, duelId, userId);

        if (duel.actor_username !== duel.player2_username) {
            throw new DuelError(403, 'Only the opponent can accept');
        }

        checkPending(duel);

        if (duel.accepted_at !== null) {
            throw new DuelError(409, 'Duel already accepted');
        }

        const { rows } = await client.query(
            `UPDATE duels
             SET accepted_at = NOW()
             WHERE id = $1
             RETURNING id::text AS id, status, accepted_at`,
            [duelId]
        );

        await client.query('COMMIT');

        return {
            id: rows[0].id,
            status: rows[0].status,
            acceptedAt: rows[0].accepted_at.toISOString()
        };

    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

// Opponent rejects an unanswered challenge.
export async function cancelDuel(duelId, userId) {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const duel = await lockDuel(client, duelId, userId);

        if (duel.actor_username !== duel.player1_username &&
            duel.actor_username !== duel.player2_username) {
            throw new DuelError(403, 'You are not a participant');
        }

        checkPending(duel);

        if (duel.accepted_at !== null) {
            throw new DuelError(409, 'Duel already accepted');
        }

        const { rows } = await client.query(
            `UPDATE duels
             SET status = 'cancelled'
             WHERE id = $1
             RETURNING id::text AS id, status`,
            [duelId]
        );

        await client.query('COMMIT');

        return rows[0];

    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

// Either participant marks themselves ready after acceptance.
export async function readyDuel(duelId, userId) {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const duel = await lockDuel(client, duelId, userId);

        const isPlayer1 = duel.actor_username === duel.player1_username;
        const isPlayer2 = duel.actor_username === duel.player2_username;

        if (!isPlayer1 && !isPlayer2) {
            throw new DuelError(403, 'You are not a participant');
        }

        checkPending(duel);

        if (duel.accepted_at === null) {
            throw new DuelError(409, 'Duel has not been accepted');
        }

        // Ready is idempotent: repeated calls keep readiness true.
        const column = isPlayer1 ? 'player1_ready' : 'player2_ready';

        const { rows } = await client.query(
            `UPDATE duels
             SET ${column} = TRUE
             WHERE id = $1
             RETURNING id::text AS id, status,
                       player1_ready, player2_ready`,
            [duelId]
        );

        await client.query('COMMIT');

        return {
            id: rows[0].id,
            status: rows[0].status,
            player1Ready: rows[0].player1_ready,
            player2Ready: rows[0].player2_ready,
            bothReady: rows[0].player1_ready && rows[0].player2_ready
        };

    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}


function duelDTO(d) {
    return {
        id: String(d.id),
        player1Username: d.player1_username,
        player2Username: d.player2_username,
        status: d.status,
        problemRating: d.problem_rating,
        problemId: d.problem_id,
        player1Ready: d.player1_ready,
        player2Ready: d.player2_ready,
        acceptedAt: d.accepted_at?.toISOString() ?? null,
        expiresAt: d.expires_at?.toISOString() ?? null,
        startedAt: d.started_at?.toISOString() ?? null,
        durationSeconds: d.duration_seconds,
        result: d.result
    };
}

export async function getDuelState(duelId, userId) {
    validateDuelId(duelId);

    const { rows } = await pool.query(
        `SELECT d.*, u.username AS actor_username
         FROM duels d
         JOIN users u ON u.id = $2
         WHERE d.id = $1`,
        [duelId, userId]
    );

    if (!rows.length) {
        throw new DuelError(404, 'Duel not found');
    }

    const d = rows[0];

    if (d.actor_username !== d.player1_username &&
        d.actor_username !== d.player2_username) {
        throw new DuelError(403, 'You are not a participant');
    }

    return duelDTO(d);
}

export async function getDuelRequests(userId) {
    const { rows: users } = await pool.query(
        'SELECT username FROM users WHERE id = $1',
        [userId]
    );

    if (!users.length) {
        throw new DuelError(401, 'Not authenticated');
    }

    const username = users[0].username;

    const { rows } = await pool.query(
        `SELECT *
         FROM duels
         WHERE (player1_username = $1 OR player2_username = $1)
           AND (
               (status = 'pending' AND expires_at > NOW())
               OR status = 'active'
           )
         ORDER BY created_at DESC`,
        [username]
    );

    return {
        incoming: rows
            .filter(d => d.status === 'pending' &&
                         d.player2_username === username)
            .map(duelDTO),
        outgoing: rows
            .filter(d => d.status === 'pending' &&
                         d.player1_username === username)
            .map(duelDTO),
        active: rows
            .filter(d => d.status === 'active')
            .map(duelDTO)
    };
}

export async function startDuel(duelId, userId) {
    validateDuelId(duelId);

    // Preliminary checks, before any external API calls.
    const { rows: initial } = await pool.query(
        `SELECT d.*, u.username AS actor_username,
                p1.id AS player1_id, p2.id AS player2_id,
                p1.cf_handle AS handle1, p2.cf_handle AS handle2
         FROM duels d
         JOIN users u ON u.id = $2
         JOIN users p1 ON p1.username = d.player1_username
         JOIN users p2 ON p2.username = d.player2_username
         WHERE d.id = $1`,
        [duelId, userId]
    );

    if (!initial.length) {
        throw new DuelError(404, 'Duel not found');
    }

    const d = initial[0];

    if (d.actor_username !== d.player1_username &&
        d.actor_username !== d.player2_username) {
        throw new DuelError(403, 'You are not a participant');
    }

    // Starting an already-started duel is idempotent.
    if (d.status === 'active') {
        return duelDTO(d);
    }

    if (d.status !== 'pending' ||
        !d.expires_at || d.expires_at <= new Date()) {
        throw new DuelError(409, 'Duel is no longer available');
    }

    if (!d.accepted_at || !d.player1_ready || !d.player2_ready) {
        throw new DuelError(409, 'Both players must be ready');
    }

    if (!d.handle1 || !d.handle2) {
        throw new DuelError(409, 'Codeforces handle missing');
    }

    // External requests happen OUTSIDE the transaction.
    const problemId = await selectDuelProblem(
        d.handle1, d.handle2, d.problem_rating
    );

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Acquire user locks in ascending ID order.
        // This coordinates simultaneous starts of different duels.
        const ids = [d.player1_id, d.player2_id].sort((a, b) =>
            BigInt(a) < BigInt(b) ? -1 :
            BigInt(a) > BigInt(b) ? 1 : 0
        );

        for (const id of ids) {
            await client.query(
                'SELECT id FROM users WHERE id = $1 FOR UPDATE',
                [id]
            );
        }

        const { rows } = await client.query(
            'SELECT * FROM duels WHERE id = $1 FOR UPDATE',
            [duelId]
        );

        const current = rows[0];

        // Another request might have started it while we fetched CF data.
        if (current.status === 'active') {
            await client.query('COMMIT');
            return duelDTO(current);
        }

        if (current.status !== 'pending' ||
            !current.expires_at ||
            current.expires_at <= new Date() ||
            !current.accepted_at ||
            !current.player1_ready ||
            !current.player2_ready) {
            throw new DuelError(409, 'Duel cannot be started');
        }

        // Recheck current handles while holding user locks.
        const { rows: handles } = await client.query(
            `SELECT username, cf_handle FROM users
             WHERE id = ANY($1::bigint[])`,
            [ids]
        );

        if (handles.some(u => !u.cf_handle) ||
            handles.find(u => u.username === current.player1_username)
                ?.cf_handle !== d.handle1 ||
            handles.find(u => u.username === current.player2_username)
                ?.cf_handle !== d.handle2) {
            throw new DuelError(409, 'Codeforces handles changed');
        }

        // Neither participant may already be active elsewhere.
        const { rows: conflicts } = await client.query(
            `SELECT id FROM duels
             WHERE id <> $1
               AND status = 'active'
               AND (
                   player1_username IN ($2, $3)
                   OR player2_username IN ($2, $3)
               )
             LIMIT 1`,
            [
                duelId,
                current.player1_username,
                current.player2_username
            ]
        );

        if (conflicts.length) {
            throw new DuelError(409, 'A player is already in an active duel');
        }

        const { rows: updated } = await client.query(
            `UPDATE duels
             SET status = 'active',
                 problem_id = $2,
                 started_at = NOW()
             WHERE id = $1
             RETURNING *`,
            [duelId, problemId]
        );

        await client.query('COMMIT');

        return duelDTO(updated[0]);

    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}