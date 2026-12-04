
import { describe, test, before, beforeEach, after, mock } from 'node:test';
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
// Create tests to verify state AFTER both states are ready, as detailed in my state diagram.
// Make sure to swap Codeforces API with a test double 
before(async () => {
    const { rows } = await pool.query('SELECT current_database() AS db');
    if (!rows[0].db.endsWith('_test')) {
        throw new Error('use a database ending with _test');
    }

    await pool.query(
        'DROP TABLE IF EXISTS messages, cf_verifications, duels, users CASCADE'
    );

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

    await pool.query(`
        INSERT INTO users (username, email, password_hash, cf_handle)
        VALUES
            ('anna', 'anna@example.com', $1, 'anna_cf'),
            ('boris', 'boris@example.com', $1, 'boris_cf'),
            ('carol', 'carol@example.com', $1, 'carol_cf')
    `, [passwordHash]);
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

async function makeDuel({
    player1 = 'anna',
    player2 = 'boris',
    accepted = true,
    ready1 = true,
    ready2 = true,
    expired = false,
    status = 'pending'
} = {}) {
    const { rows } = await pool.query(
        `INSERT INTO duels (
            player1_username, player2_username,
            status, problem_rating, expires_at,
            accepted_at, player1_ready, player2_ready,
            started_at, problem_id
         )
         VALUES (
            $1, $2, $3, 1400,
            NOW() + ($4 * INTERVAL '1 minute'),
            CASE WHEN $5 THEN NOW() ELSE NULL END,
            $6, $7,
            CASE WHEN $3 = 'active' THEN NOW() ELSE NULL END,
            CASE WHEN $3 = 'active' THEN '1801B' ELSE NULL END
         )
         RETURNING id::text AS id`,
        [
            player1, player2, status,
            expired ? -5 : 10,
            accepted, ready1, ready2
        ]
    );

    return rows[0].id;
}

function post(client, id, action) {
    return client.post(`/api/duel/${id}/${action}`)
        .set('Origin', ORIGIN)
        .send({});
}

async function getDBDuel(id) {
    const { rows } = await pool.query(
        'SELECT * FROM duels WHERE id = $1',
        [id]
    );
    return rows[0];
}

// Simulate Codeforces. Anna already solved 1800A,
// so the only available 1400-rated problem is 1801B.
function mockCodeforces() {
    return mock.method(globalThis, 'fetch', async url => {
        const path = String(url);
        let result;

        if (path.includes('problemset.problems')) {
            result = {
                problems: [
                    { contestId: 1800, index: 'A', rating: 1400 },
                    { contestId: 1801, index: 'B', rating: 1400 },
                    { contestId: 1802, index: 'C', rating: 1500 }
                ]
            };
        } else if (path.includes('user.status')) {
            result = path.includes('anna_cf') ? [
                {
                    verdict: 'OK',
                    problem: { contestId: 1800, index: 'A' }
                }
            ] : [];
        } else {
            throw new Error(`Unexpected Codeforces URL: ${path}`);
        }

        return {
            ok: true,
            json: async () => ({ status: 'OK', result })
        };
    });
}

describe('POST /duel/:id/start', () => {
    test('starts a ready duel and chooses an unsolved problem', async () => {
        mockCodeforces();

        try {
            const id = await makeDuel();
            const anna = await login('anna');

            const res = await post(anna, id, 'start');

            assert.equal(res.status, 200, JSON.stringify(res.body));
            assert.equal(res.body.id, id);
            assert.equal(res.body.status, 'active');
            assert.equal(res.body.problemId, '1801B');
            assert.ok(res.body.startedAt);

            const duel = await getDBDuel(id);
            assert.equal(duel.status, 'active');
            assert.equal(duel.problem_id, '1801B');
            assert.ok(duel.started_at instanceof Date);
        } finally {
            mock.restoreAll();
        }
    });

    test('cannot start before both players are ready', async () => {
        const id = await makeDuel({ ready2: false });
        const anna = await login('anna');

        const res = await post(anna, id, 'start');

        assert.equal(res.status, 409);
        assert.equal((await getDBDuel(id)).status, 'pending');
    });

    test('cannot start before acceptance', async () => {
        const id = await makeDuel({ accepted: false });
        const anna = await login('anna');

        const res = await post(anna, id, 'start');

        assert.equal(res.status, 409);
    });

    test('cannot start an expired duel', async () => {
        const id = await makeDuel({ expired: true });
        const anna = await login('anna');

        const res = await post(anna, id, 'start');

        assert.equal(res.status, 409);
    });

    test('nonparticipant cannot start a duel', async () => {
        const id = await makeDuel();
        const carol = await login('carol');

        const res = await post(carol, id, 'start');

        assert.equal(res.status, 403);
    });

    test('concurrent starts assign only one problem', async () => {
        mockCodeforces();

        try {
            const id = await makeDuel();
            const anna = await login('anna');
            const boris = await login('boris');

            const responses = await Promise.all([
                post(anna, id, 'start'),
                post(boris, id, 'start')
            ]);

            assert.ok(
                responses.every(r => r.status === 200),
                JSON.stringify(responses.map(r => r.body))
            );

            assert.ok(responses.every(
                r => r.body.problemId === '1801B'
            ));

            const duel = await getDBDuel(id);
            assert.equal(duel.status, 'active');
            assert.equal(duel.problem_id, '1801B');
        } finally {
            mock.restoreAll();
        }
    });

    test('Codeforces failure leaves the duel pending', async () => {
        mock.method(globalThis, 'fetch', async () => ({
            ok: false,
            status: 503
        }));

        try {
            const id = await makeDuel();
            const anna = await login('anna');

            const res = await post(anna, id, 'start');

            assert.equal(res.status, 502);
            const duel = await getDBDuel(id);
            assert.equal(duel.status, 'pending');
            assert.equal(duel.problem_id, null);
            assert.equal(duel.started_at, null);
        } finally {
            mock.restoreAll();
        }
    });

    test('cannot start a different duel while already active', async () => {
        mockCodeforces();

        try {
            const activeId = await makeDuel({
                player1: 'anna',
                player2: 'carol',
                status: 'active'
            });

            const pendingId = await makeDuel();
            const anna = await login('anna');

            const res = await post(anna, pendingId, 'start');

            assert.equal(res.status, 409);
            assert.equal((await getDBDuel(pendingId)).status, 'pending');
            assert.equal((await getDBDuel(activeId)).status, 'active');
        } finally {
            mock.restoreAll();
        }
    });
});

describe('GET /duel/:id', () => {
    test('participants can retrieve duel state', async () => {
        const id = await makeDuel({
            accepted: true,
            ready1: true,
            ready2: false
        });

        const anna = await login('anna');
        const boris = await login('boris');

        for (const client of [anna, boris]) {
            const res = await client.get(`/api/duel/${id}`);

            assert.equal(res.status, 200);
            assert.equal(res.body.id, id);
            assert.equal(res.body.status, 'pending');
            assert.equal(res.body.player1Username, 'anna');
            assert.equal(res.body.player2Username, 'boris');
            assert.equal(res.body.problemRating, 1400);
            assert.equal(res.body.player1Ready, true);
            assert.equal(res.body.player2Ready, false);
            assert.equal(res.body.problemId, null);
        }
    });

    test('nonparticipant cannot retrieve duel state', async () => {
        const id = await makeDuel();
        const carol = await login('carol');

        const res = await carol.get(`/api/duel/${id}`);

        assert.equal(res.status, 403);
    });

    test('nonexistent duel returns 404', async () => {
        const anna = await login('anna');

        const res = await anna.get('/api/duel/99999');

        assert.equal(res.status, 404);
    });
});

describe('GET /duel/requests', () => {
    test('returns incoming, outgoing and active duels', async () => {
        const outgoingId = await makeDuel({
            player1: 'anna',
            player2: 'boris'
        });

        const incomingId = await makeDuel({
            player1: 'carol',
            player2: 'anna'
        });

        const activeId = await makeDuel({
            player1: 'anna',
            player2: 'carol',
            status: 'active'
        });

        await makeDuel({
            player1: 'boris',
            player2: 'anna',
            expired: true
        });

        const anna = await login('anna');
        const res = await anna.get('/api/duel/requests');

        assert.equal(res.status, 200);
        assert.deepEqual(res.body.outgoing.map(d => d.id), [outgoingId]);
        assert.deepEqual(res.body.incoming.map(d => d.id), [incomingId]);
        assert.deepEqual(res.body.active.map(d => d.id), [activeId]);
    });

    test('does not expose other users duels', async () => {
        await makeDuel({
            player1: 'anna',
            player2: 'boris'
        });

        const carol = await login('carol');
        const res = await carol.get('/api/duel/requests');

        assert.equal(res.status, 200);
        assert.deepEqual(res.body, {
            incoming: [],
            outgoing: [],
            active: []
        });
    });
});

describe('Duel state authentication', () => {
    test('read and start endpoints require login', async () => {
        const id = await makeDuel();

        const paths = [
            `/api/duel/${id}`,
            '/api/duel/requests'
        ];

        for (const path of paths) {
            const res = await request(app).get(path);
            assert.equal(res.status, 401);
        }

        const res = await request(app)
            .post(`/api/duel/${id}/start`)
            .set('Origin', ORIGIN)
            .send({});

        assert.equal(res.status, 401);
    });
});

// End AI use
// Reflection: 
// The AI added a test double, a stub in this case, to ensure that requests weren't going straight to Codeforces.
// This 