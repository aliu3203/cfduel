// [GenAI Use] Joshua Ye: see ../../src/services/codeforcesMock.js for prompts and reflection
// [GenAI Use] This file was outputted by LLM.


import { describe, test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import request from 'supertest';

// The dev routes are only mounted when CF_MOCK=1 at import time, so set it before loading the app.
process.env.CF_MOCK = '1';
const { default: app } = await import('../../src/app.js');
const { default: pool } = await import('../../src/db.js');
const { setActiveDuels } = await import('../../src/services/duelComplete.js');
const { getMockSubmission, clearMockSubmissions } = await import('../../src/services/codeforcesMock.js');

const ORIGIN = process.env.FRONTEND_ORIGIN;

before(async () => {
    const { rows } = await pool.query('SELECT current_database() AS db');
    if (!rows[0].db.endsWith('_test')) {
        throw new Error('use a database ending with _test');
    }

    await pool.query('DROP TABLE IF EXISTS messages, cf_verifications, duels, users CASCADE');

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
    clearMockSubmissions();
    await pool.query('TRUNCATE duels, users RESTART IDENTITY CASCADE');
    await pool.query(`
        INSERT INTO users (username, email, password_hash, cf_handle)
        VALUES
            ('anna', 'anna@example.com', 'x', 'anna_cf'),
            ('boris', 'boris@example.com', 'x', 'boris_cf')
    `);
});

after(() => {
    delete process.env.CF_MOCK;
    return pool.end();
});

async function insertActiveDuel() {
    const { rows } = await pool.query(
        `INSERT INTO duels (player1_username, player2_username, status, problem_id,
                            problem_rating, started_at)
         VALUES ('anna', 'boris', 'active', '1850A', 800, NOW() - INTERVAL '5 minutes')
         RETURNING id`
    );
    return String(rows[0].id);
}

function mockSubmit(body) {
    return request(app).post('/api/dev/mock-submission').set('Origin', ORIGIN).send(body);
}

describe('POST /api/dev/mock-submission', () => {
    test("records a submission to the player's active duel problem, and the poller finishes the duel", async () => {
        const duelId = await insertActiveDuel();

        const res = await mockSubmit({ username: 'boris' });

        assert.equal(res.status, 201);
        assert.equal(res.body.duelId, duelId);
        assert.equal(res.body.handle, 'boris_cf');
        assert.equal(res.body.problemId, '1850A');

        await setActiveDuels(getMockSubmission);

        const { rows } = await pool.query('SELECT status, result FROM duels WHERE id = $1', [duelId]);
        assert.deepEqual(rows[0], { status: 'finished', result: 'player2' });
    });

    test('404 when the user is not in an active duel', async () => {
        const res = await mockSubmit({ username: 'anna' });

        assert.equal(res.status, 404);
    });

    test('400 for an unknown verdict or a bad time', async () => {
        await insertActiveDuel();

        assert.equal((await mockSubmit({ username: 'anna', verdict: 'MAYBE' })).status, 400);
        assert.equal((await mockSubmit({ username: 'anna', at: 'yesterday-ish' })).status, 400);
        assert.equal((await mockSubmit({})).status, 400);
    });

    test('GET lists and DELETE clears the fake submissions', async () => {
        await insertActiveDuel();
        await mockSubmit({ username: 'anna', verdict: 'WRONG_ANSWER' });

        const listed = await request(app).get('/api/dev/mock-submissions');
        assert.equal(listed.body.anna_cf.length, 1);

        const cleared = await request(app).delete('/api/dev/mock-submissions').set('Origin', ORIGIN);
        assert.equal(cleared.status, 204);
        assert.deepEqual((await request(app).get('/api/dev/mock-submissions')).body, {});
    });
});
