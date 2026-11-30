import { describe, test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import pool from '../../src/db.js';
import { pollActiveDuels, finishDuel } from '../../src/services/duelPoller.js';

// Every duel here started at 18:00 UTC and lasts 2 hours, so time runs out at 20:00.
const STARTED_AT = '2026-11-20T18:00:00Z';

before(async () => {
    const { rows } = await pool.query('SELECT current_database() AS db');
    if (!rows[0].db.endsWith('_test')) {
        throw new Error('use a database ending with _test');
    }

    await pool.query('DROP TABLE IF EXISTS cf_verifications, duels, users CASCADE');

    for (const file of [
        '001_users.sql',
        '002_duels.sql',
        '003_cf_verifications.sql',
        '004_duel_requests.sql'
    ]) {
        const path = new URL(`../../migrations/${file}`, import.meta.url);
        await pool.query(fs.readFileSync(path, 'utf8'));
    }
});

beforeEach(async () => {
    await pool.query('TRUNCATE duels, users RESTART IDENTITY CASCADE');

    await pool.query(`
        INSERT INTO users (username, email, password_hash, cf_handle)
        VALUES
            ('anna', 'anna@example.com', 'x', 'anna_cf'),
            ('boris', 'boris@example.com', 'x', 'boris_cf'),
            ('carol', 'carol@example.com', 'x', 'carol_cf'),
            ('dima', 'dima@example.com', 'x', 'dima_cf')
    `);
});

after(() => pool.end());

// Inserts an active duel and returns its id.
async function insertActiveDuel(player1, player2, problemId = '1850A') {
    const { rows } = await pool.query(
        `INSERT INTO duels (player1_username, player2_username, status, problem_id,
                            problem_rating, started_at, duration_seconds)
         VALUES ($1, $2, 'active', $3, 800, $4, 7200)
         RETURNING id`,
        [player1, player2, problemId, STARTED_AT]
    );
    return rows[0].id;
}

async function getDuel(id) {
    const { rows } = await pool.query('SELECT * FROM duels WHERE id = $1', [id]);
    return rows[0];
}

// A stand-in for Codeforces: `solveTimes` maps a handle to when that player solved.
// Handles in `failing` make the lookup throw, like when Codeforces is down.
function fakeCodeforces(solveTimes, failing = []) {
    return async (handle) => {
        if (failing.includes(handle)) {
            throw new Error('Codeforces API error: Call limit exceeded');
        }
        return solveTimes[handle]
            ? { time: new Date(solveTimes[handle]), status: 'accepted' }
            : null;
    };
}

const at = (iso) => () => new Date(iso);

describe('pollActiveDuels', () => {
    test('finishes a duel once a player solves, saving the winner and solve time', async () => {
        const id = await insertActiveDuel('anna', 'boris');

        const summary = await pollActiveDuels({
            now: at('2026-11-20T18:40:30Z'),
            getSubmission: fakeCodeforces({ anna_cf: '2026-11-20T18:40:00Z' }),
        });

        assert.deepEqual(summary, { checked: 1, finished: 1, failed: 0 });
        const duel = await getDuel(id);
        assert.equal(duel.status, 'finished');
        assert.equal(duel.result, 'player1');
        assert.deepEqual(duel.ended_at, new Date('2026-11-20T18:40:30Z'));
        assert.deepEqual(duel.player1_submission_at, new Date('2026-11-20T18:40:00Z'));
        assert.equal(duel.player2_submission_at, null);
    });

    test('finishes a duel as a draw when time runs out with no solves', async () => {
        const id = await insertActiveDuel('anna', 'boris');

        await pollActiveDuels({
            now: at('2026-11-20T20:00:05Z'),
            getSubmission: fakeCodeforces({}),
        });

        const duel = await getDuel(id);
        assert.equal(duel.status, 'finished');
        assert.equal(duel.result, 'draw');
    });

    test('leaves a duel active while nobody has solved and there is time left', async () => {
        const id = await insertActiveDuel('anna', 'boris');

        const summary = await pollActiveDuels({
            now: at('2026-11-20T18:30:00Z'),
            getSubmission: fakeCodeforces({}),
        });

        assert.deepEqual(summary, { checked: 1, finished: 0, failed: 0 });
        const duel = await getDuel(id);
        assert.equal(duel.status, 'active');
        assert.equal(duel.result, null);
    });

    test('a Codeforces failure on one duel leaves it active and still checks the others', async () => {
        const failingId = await insertActiveDuel('anna', 'boris');
        const solvedId = await insertActiveDuel('carol', 'dima');

        const summary = await pollActiveDuels({
            now: at('2026-11-20T20:00:05Z'),
            getSubmission: fakeCodeforces({ dima_cf: '2026-11-20T19:00:00Z' }, ['anna_cf']),
        });

        assert.deepEqual(summary, { checked: 2, finished: 1, failed: 1 });
        assert.equal((await getDuel(failingId)).status, 'active');
        const solved = await getDuel(solvedId);
        assert.equal(solved.status, 'finished');
        assert.equal(solved.result, 'player2');
    });

    test('ignores duels that are not active', async () => {
        await pool.query(
            `INSERT INTO duels (player1_username, player2_username, status, problem_rating, expires_at)
             VALUES ('anna', 'boris', 'pending', 800, NOW() + INTERVAL '10 minutes')`
        );
        let lookups = 0;

        const summary = await pollActiveDuels({
            now: at('2026-11-20T20:00:05Z'),
            getSubmission: async () => { lookups += 1; return null; },
        });

        assert.deepEqual(summary, { checked: 0, finished: 0, failed: 0 });
        assert.equal(lookups, 0);
    });
});

describe('finishDuel', () => {
    test('does not overwrite a duel that was already finished', async () => {
        const id = await insertActiveDuel('anna', 'boris');
        const first = {
            result: 'player1',
            ended_at: new Date('2026-11-20T18:40:30Z'),
            player1_submission_at: new Date('2026-11-20T18:40:00Z'),
            player2_submission_at: null,
        };

        assert.equal(await finishDuel(id, first), true);
        assert.equal(await finishDuel(id, { ...first, result: 'player2' }), false);

        assert.equal((await getDuel(id)).result, 'player1');
    });
});
