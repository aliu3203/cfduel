
import { describe, test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import request from 'supertest';
import bcrypt from 'bcrypt';
import app from '../../src/app.js';
import pool from '../../src/db.js';

const ORIGIN = process.env.FRONTEND_ORIGIN;
const PASSWORD = 'test-pass';
let passwordHash;

// Sanjay Gen AI Use:
// Use the previous test file [previous test] as a reference. Use the 
// previously used database setup to start your tests, do not make a new table if one already exists. 
// Create tests to ensure that the Codeforces duel creation works properly. 

// Andrew Gen AI Use:
// Please write tests for the create duel endpoint which is based off /api/duel/create, please ensure
// tests initially fail.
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
    passwordHash = await bcrypt.hash(PASSWORD, 4);
});

beforeEach(async () => {
    await pool.query('TRUNCATE duels, users RESTART IDENTITY CASCADE');

    // dave has an account but never linked a Codeforces handle
    await pool.query(`
        INSERT INTO users (username, email, password_hash, cf_handle)
        VALUES
            ('anna',  'anna@example.com',  $1, 'anna_cf'),
            ('boris', 'boris@example.com', $1, 'boris_cf'),
            ('carol', 'carol@example.com', $1, 'carol_cf'),
            ('dave',  'dave@example.com',  $1, NULL)
    `, [passwordHash]);

    // Closed duels between anna and boris; these must not stop a new challenge.
    await pool.query(`
        INSERT INTO duels (player1_username, player2_username, status, problem_id,
                           result, started_at, ended_at)
        VALUES
            ('anna', 'boris', 'finished', '1843C', 'player1',
             '2026-11-01T18:00:00Z', '2026-11-01T19:00:00Z'),
            ('boris', 'anna', 'cancelled', NULL, NULL, NULL, NULL)
    `);
});

after(() => pool.end());

async function login(username) {
    const client = request.agent(app);
    const res = await client.post('/api/auth/login')
        .set('Origin', ORIGIN)
        .send({ username, password: PASSWORD });
    assert.equal(res.status, 200);
    return client;
}

function challenge(client, body) {
    return client.post('/api/duel').set('Origin', ORIGIN).send({
        problemRating: 1400,
        ...body
    });
}

async function duelCount() {
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM duels');
    return rows[0].n;
}

describe('POST /duel', () => {

    // Story 3, acceptance criterion 1

    test('creates a pending duel with the challenger as player1', async () => {
        const client = await login('anna');
        const res = await challenge(client, { oppUsername: 'boris' });

        assert.equal(res.status, 201);
        assert.match(res.body.id, /^[1-9]\d*$/);

        const { rows } = await pool.query('SELECT * FROM duels WHERE id = $1', [res.body.id]);
        assert.equal(rows.length, 1);
        const duel = rows[0];
        assert.equal(duel.player1_username, 'anna');
        assert.equal(duel.player2_username, 'boris');
        assert.equal(duel.status, 'pending');
        assert.equal(duel.player1_ready, false);
        assert.equal(duel.player2_ready, false);
        assert.equal(duel.started_at, null);
        assert.equal(duel.result, null);
        assert.equal(duel.problem_rating, 1400);
        assert.equal(duel.accepted_at, null);
        assert.equal(duel.problem_id, null);
        assert.ok(duel.expires_at instanceof Date);
        assert.equal(res.body.expiresAt, duel.expires_at.toISOString());
    });

    test('stores the opponent username as registered, not as typed', async () => {
        const client = await login('anna');
        const res = await challenge(client, { oppUsername: 'BoRiS' });

        assert.equal(res.status, 201);
        const { rows } = await pool.query(
            'SELECT player2_username FROM duels WHERE id = $1', [res.body.id]
        );
        assert.equal(rows[0].player2_username, 'boris');
    });

    // Story 3, acceptance criterion 2

    test('unknown username is an invalid user', async () => {
        const client = await login('anna');
        const countBefore = await duelCount();
        const res = await challenge(client, { oppUsername: 'nobody' });

        assert.equal(res.status, 404);
        assert.equal(res.body.error, 'This is an invalid user');
        assert.equal(await duelCount(), countBefore);
    });

    // Input and precondition errors

    test('cannot challenge yourself, in any letter case', async () => {
        const client = await login('anna');
        const countBefore = await duelCount();
        const res = await challenge(client, { oppUsername: 'Anna' });

        assert.equal(res.status, 400);
        assert.equal(typeof res.body.error, 'string');
        assert.equal(await duelCount(), countBefore);
    });

    test('rejects a missing, empty, or non-string oppUsername', async () => {
        const client = await login('anna');
        const countBefore = await duelCount();

        for (const body of [{}, { oppUsername: '' }, { oppUsername: 42 }, { oppUsername: ['boris'] }]) {
            const res = await challenge(client, body);
            assert.equal(res.status, 400, `body ${JSON.stringify(body)}`);
            assert.equal(typeof res.body.error, 'string');
        }
        assert.equal(await duelCount(), countBefore);
    });

    test('rejects invalid problem ratings', async () => {
        const client = await login('anna');
        const countBefore = await duelCount();

        for (const problemRating of [
            undefined, null, '1400', 1450, 700, 3600, 1400.5
        ]) {
            const res = await challenge(client, {
                oppUsername: 'boris',
                problemRating
            });

            assert.equal(
                res.status,
                400,
                `rating ${problemRating}: ${JSON.stringify(res.body)}`
            );
            assert.equal(typeof res.body.error, 'string');
        }

        assert.equal(await duelCount(), countBefore);
    });

    test('challenger without a linked Codeforces handle is forbidden', async () => {
        const client = await login('dave');
        const countBefore = await duelCount();
        const res = await challenge(client, { oppUsername: 'boris' });

        assert.equal(res.status, 403);
        assert.equal(typeof res.body.error, 'string');
        assert.equal(await duelCount(), countBefore);
    });

    test('opponent without a linked Codeforces handle cannot be challenged', async () => {
        const client = await login('anna');
        const countBefore = await duelCount();
        const res = await challenge(client, { oppUsername: 'dave' });

        assert.equal(res.status, 409);
        assert.equal(typeof res.body.error, 'string');
        assert.equal(await duelCount(), countBefore);
    });

    test('rejects conflicting pending and active duels', async () => {
        await pool.query(`
            INSERT INTO duels (
                player1_username, player2_username, status,
                started_at, expires_at
            )
            VALUES
                ('carol', 'anna', 'pending', NULL,
                 NOW() + INTERVAL '10 minutes'),
                ('boris', 'carol', 'active',
                 NOW() - INTERVAL '5 minutes', NULL)
        `);

        const countBefore = await duelCount();

        const anna = await login('anna');
        const carol = await login('carol');
        const boris = await login('boris');

        const cases = [
            [anna, 'carol'],  // Reverse direction of a pending duel
            [carol, 'anna'],  // Same direction as a pending duel
            [boris, 'carol'], // Challenger already in an active duel
            [carol, 'boris']  // Challenger already in an active duel
        ];

        for (const [client, oppUsername] of cases) {
            const res = await challenge(client, { oppUsername });
            assert.equal(
                res.status,
                409,
                `challenge to ${oppUsername}: ${JSON.stringify(res.body)}`
            );
            assert.equal(typeof res.body.error, 'string');
        }
        assert.equal(await duelCount(), countBefore);
    });

    test('requires login', async () => {
        const countBefore = await duelCount();
        const res = await request(app)
            .post('/api/duel')
            .set('Origin', ORIGIN)
            .send({ oppUsername: 'boris', problemRating: 1400 });

        assert.equal(res.status, 401);
        assert.equal(await duelCount(), countBefore);
    });
});

// Gen AI Use end.
// Sanjay Reflection: spent quite a bit reviewing the code as theres a lot of syntax i didn't get.
// The smart thing done here is to add fake users in the database to run tests with, instead of using existing users/frontend creation. 
// It also makes sure that pending/active duels make sure that new challenges can't be created, which is important since
// a user can only be in one duel at a time.

// Andrew Reflection: The tests created were a basic suite of tests that tested edge cases like if a user
// didn't have a linked cf handle or any unknown flags.
