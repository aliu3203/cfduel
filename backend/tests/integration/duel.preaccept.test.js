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
// Create tests to ensure that duel ready, decline, challenge creation works properly. 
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
    accepted = false,
    expired = false,
    status = 'pending'
} = {}) {
    const { rows } = await pool.query(
        `INSERT INTO duels (
            player1_username, player2_username,
            status, problem_rating, expires_at,
            accepted_at, started_at
         )
         VALUES (
            'anna', 'boris',
            $1, 1400,
            NOW() + ($2 * INTERVAL '1 minute'),
            CASE WHEN $3 THEN NOW() ELSE NULL END,
            CASE WHEN $1 = 'active' THEN NOW() ELSE NULL END
         )
         RETURNING id::text AS id`,
        [status, expired ? -5 : 10, accepted]
    );

    return rows[0].id;
}

function action(client, id, name) {
    return client.post(`/api/duel/${id}/${name}`)
        .set('Origin', ORIGIN)
        .send({});
}

async function getDuel(id) {
    const { rows } = await pool.query(
        'SELECT * FROM duels WHERE id = $1',
        [id]
    );
    return rows[0];
}

describe('POST /duel/:id/accept', () => {
    test('opponent accepts a pending duel', async () => {
        const id = await makeDuel();
        const boris = await login('boris');

        const res = await action(boris, id, 'accept');

        assert.equal(res.status, 200);
        assert.equal(res.body.id, id);
        assert.equal(res.body.status, 'pending');
        assert.ok(res.body.acceptedAt);

        const duel = await getDuel(id);
        assert.ok(duel.accepted_at instanceof Date);
        assert.equal(duel.status, 'pending');
    });

    test('challenger cannot accept their own request', async () => {
        const id = await makeDuel();
        const anna = await login('anna');

        const res = await action(anna, id, 'accept');

        assert.equal(res.status, 403);
        assert.equal((await getDuel(id)).accepted_at, null);
    });

    test('cannot accept an expired request', async () => {
        const id = await makeDuel({ expired: true });
        const boris = await login('boris');

        const res = await action(boris, id, 'accept');

        assert.equal(res.status, 409);
        assert.equal((await getDuel(id)).accepted_at, null);
    });

    test('cannot accept twice', async () => {
        const id = await makeDuel({ accepted: true });
        const boris = await login('boris');

        const res = await action(boris, id, 'accept');

        assert.equal(res.status, 409);
    });

    test('cannot accept a nonexistent duel', async () => {
        const boris = await login('boris');
        const res = await action(boris, 99999, 'accept');

        assert.equal(res.status, 404);
    });

    test('concurrent accept requests cannot both succeed', async () => {
        const id = await makeDuel();
        const boris = await login('boris');

        const responses = await Promise.all([
            action(boris, id, 'accept'),
            action(boris, id, 'accept')
        ]);

        assert.deepEqual(
            responses.map(r => r.status).sort(),
            [200, 409]
        );
    });
});

describe('POST /duel/:id/cancel', () => {
    test('opponent can cancel a pending request', async () => {
        const id = await makeDuel();
        const boris = await login('boris');

        const res = await action(boris, id, 'cancel');

        assert.equal(res.status, 200);
        assert.equal(res.body.status, 'cancelled');
        assert.equal((await getDuel(id)).status, 'cancelled');
    });

    test('challenger can cancel their outgoing request', async () => {
        const id = await makeDuel();
        const anna = await login('anna');

        const res = await action(anna, id, 'cancel');

        assert.equal(res.status, 200);
        assert.equal(res.body.status, 'cancelled');
        assert.equal((await getDuel(id)).status, 'cancelled');
    });

    test('nonparticipant cannot cancel a request', async () => {
        const id = await makeDuel();
        const carol = await login('carol');

        const res = await action(carol, id, 'cancel');

        assert.equal(res.status, 403);
        assert.equal((await getDuel(id)).status, 'pending');
    });

    test('cannot cancel after acceptance', async () => {
        const id = await makeDuel({ accepted: true });
        const boris = await login('boris');

        const res = await action(boris, id, 'cancel');

        assert.equal(res.status, 409);
        assert.equal((await getDuel(id)).status, 'pending');
    });

    test('cannot cancel an expired request', async () => {
        const id = await makeDuel({ expired: true });
        const boris = await login('boris');

        const res = await action(boris, id, 'cancel');

        assert.equal(res.status, 409);
        assert.equal((await getDuel(id)).status, 'pending');
    });

    test('cannot cancel an already cancelled request', async () => {
        const id = await makeDuel();
        const anna = await login('anna');

        const first = await action(anna, id, 'cancel');
        const second = await action(anna, id, 'cancel');

        assert.equal(first.status, 200);
        assert.equal(second.status, 409);
        assert.equal((await getDuel(id)).status, 'cancelled');
    });

    test('accept and cancel cannot both succeed', async () => {
        const id = await makeDuel();
        const boris = await login('boris');

        const responses = await Promise.all([
            action(boris, id, 'accept'),
            action(boris, id, 'cancel')
        ]);

        assert.deepEqual(
            responses.map(r => r.status).sort(),
            [200, 409]
        );

        const duel = await getDuel(id);

        if (duel.status === 'cancelled') {
            assert.equal(duel.accepted_at, null);
        } else {
            assert.equal(duel.status, 'pending');
            assert.ok(duel.accepted_at instanceof Date);
        }
    });
});

describe('POST /duel/:id/ready', () => {
    test('both participants can mark themselves ready', async () => {
        const id = await makeDuel({ accepted: true });
        const anna = await login('anna');
        const boris = await login('boris');

        const first = await action(anna, id, 'ready');
        assert.equal(first.status, 200);
        assert.equal(first.body.player1Ready, true);
        assert.equal(first.body.player2Ready, false);
        assert.equal(first.body.bothReady, false);

        const second = await action(boris, id, 'ready');
        assert.equal(second.status, 200);
        assert.equal(second.body.player1Ready, true);
        assert.equal(second.body.player2Ready, true);
        assert.equal(second.body.bothReady, true);

        const duel = await getDuel(id);
        assert.equal(duel.player1_ready, true);
        assert.equal(duel.player2_ready, true);

        // Duel activation is implemented in the next step.
        assert.equal(duel.status, 'pending');
    });

    test('cannot ready before acceptance', async () => {
        const id = await makeDuel();
        const anna = await login('anna');

        const res = await action(anna, id, 'ready');

        assert.equal(res.status, 409);
        assert.equal((await getDuel(id)).player1_ready, false);
    });

    test('nonparticipants cannot ready', async () => {
        const id = await makeDuel({ accepted: true });
        const carol = await login('carol');

        const res = await action(carol, id, 'ready');

        assert.equal(res.status, 403);
    });

    test('ready is idempotent', async () => {
        const id = await makeDuel({ accepted: true });
        const anna = await login('anna');

        const first = await action(anna, id, 'ready');
        const second = await action(anna, id, 'ready');

        assert.equal(first.status, 200);
        assert.equal(second.status, 200);
        assert.equal(second.body.player1Ready, true);
        assert.equal(second.body.player2Ready, false);
    });

    test('cannot ready after expiration', async () => {
        const id = await makeDuel({
            accepted: true,
            expired: true
        });
        const anna = await login('anna');

        const res = await action(anna, id, 'ready');

        assert.equal(res.status, 409);
    });

    test('simultaneous ready requests preserve both flags', async () => {
        const id = await makeDuel({ accepted: true });
        const anna = await login('anna');
        const boris = await login('boris');

        const responses = await Promise.all([
            action(anna, id, 'ready'),
            action(boris, id, 'ready')
        ]);

        assert.ok(responses.every(r => r.status === 200));

        const duel = await getDuel(id);
        assert.equal(duel.player1_ready, true);
        assert.equal(duel.player2_ready, true);
    });
});

describe('Duel actions authentication', () => {
    test('all three endpoints require login', async () => {
        const id = await makeDuel({ accepted: true });

        for (const name of ['accept', 'cancel', 'ready']) {
            const res = await request(app)
                .post(`/api/duel/${id}/${name}`)
                .set('Origin', ORIGIN)
                .send({});

            assert.equal(res.status, 401, name);
        }
    });
});

// AI Use end
// Archecturically, when creating UML for US3, I created state machine diagrams to make sure that 
// acceptance does not mean duel automatically starts, there must also be an additional ready step.
// This was properly added within the models context. Another key condition added is that 
// two readys at once is checked and required before the duel fully starts.