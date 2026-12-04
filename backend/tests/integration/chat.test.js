// Joshua Ye

// [GenAI Usage] Prompt: Write tests for the chat GET and POST requests. 
// Check that POST adds a message to the database, and that GET retrieves the 10 last messages
// sorted from oldest to newest. Test that both requests fail if user is not first authenticated.
// [GenAI Usage] LLM Output: The agent wrote this entire file.
// [GenAI Usage] Reflection: After reading generated cases, I confirmed that the file properly tests the chat as I intended. 
// Some things to note: with earlier discussion context, the model also created tests for message length of 500 chars, 
// which I forgot about in my prompt. As expected, the tables are first dropped, so local testing database does 
// not interfere between tests. The LLM also wrote more boundary cases, which strengthens the tests.


import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { describe, test, before, beforeEach, afterEach, after, mock } from 'node:test';
import bcrypt from 'bcrypt';
import request from 'supertest';

import app from '../../src/app.js';
import pool from '../../src/db.js';

const ORIGIN = process.env.FRONTEND_ORIGIN;
const PASSWORD = 'test-pass';
let passwordHash;

// Fake clock for Date.now(), used by the rate limiter.
// It only moves when a test calls mock.timers.tick(ms).
let fakeNow = Date.now();

// ---------- setup ----------

before(async () => {
    // Safety check: these tests wipe tables, so never run them against a real database.
    const { rows } = await pool.query('SELECT current_database() AS db');
    if (!rows[0].db.endsWith('_test')) {
        throw new Error('use a database ending with _test');
    }

    // messages references users, so it must be dropped too (CASCADE covers it either way).
    await pool.query('DROP TABLE IF EXISTS messages, cf_verifications, duels, users CASCADE');

    // users before messages, because of the foreign key
    for (const file of ['001_users.sql', '005_messages.sql']) {
        const path = new URL(`../../migrations/${file}`, import.meta.url);
        await pool.query(await fs.readFile(path, 'utf8'));
    }

    // 4 rounds keeps hashing fast in tests
    passwordHash = await bcrypt.hash(PASSWORD, 4);
});

beforeEach(async () => {
    // The rate limiter remembers each user's last send for the whole file, and user ids
    // restart at 1 in every test. Starting each test a minute after the previous one
    // means no test is rate-limited by sends from an earlier test.
    fakeNow += 60_000;
    mock.timers.enable({ apis: ['Date'], now: fakeNow });

    // every test starts with the same two users and no messages
    await pool.query('TRUNCATE messages, users RESTART IDENTITY CASCADE');
    await pool.query(
        `INSERT INTO users (username, email, password_hash)
         VALUES ('alice', 'alice@test.com', $1),
                ('bob',   'bob@test.com',   $1)`,
        [passwordHash]
    );
});

afterEach(() => mock.timers.reset());

after(() => pool.end());

// ---------- helpers ----------

// Logs in and returns an agent that sends the login cookie on every later request.
async function login(username) {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/login')
        .set('Origin', ORIGIN)
        .send({ username, password: PASSWORD });
    assert.equal(res.status, 200);
    return agent;
}

// POST /api/chat as the given (logged-in) agent. Origin is required by the CSRF check.
function send(agent, body) {
    return agent.post('/api/chat')
        .set('Origin', ORIGIN)
        .send(body);
}

// Seeds messages directly in the database, so GET tests don't depend on POST working.
// Inserted one at a time so their ids are in this order.
async function seedMessages(messages) {
    for (const [username, content] of messages) {
        await pool.query(
            'INSERT INTO messages (username, content) VALUES ($1, $2)',
            [username, content]
        );
    }
}

// Reads the messages table directly, so POST tests don't depend on GET working.
async function storedMessages() {
    const { rows } = await pool.query('SELECT username, content FROM messages ORDER BY id');
    return rows;
}

// ---------- GET /api/chat ----------

describe('GET /api/chat', () => {

    test('requires login', async () => {
        const res = await request(app).get('/api/chat');
        assert.equal(res.status, 401);
    });

    test('returns an empty list when there are no messages', async () => {
        const alice = await login('alice');
        const res = await alice.get('/api/chat');

        assert.equal(res.status, 200);
        assert.deepEqual(res.body.messages, []);
    });

    test('returns all messages when there are fewer than 10', async () => {
        await seedMessages([
            ['alice', 'one'],
            ['bob', 'two'],
            ['alice', 'three'],
        ]);
        const alice = await login('alice');
        const res = await alice.get('/api/chat');

        assert.equal(res.status, 200);
        assert.deepEqual(res.body.messages.map(m => m.content), ['one', 'two', 'three']);
    });

    test('returns only the latest 10 messages, oldest first', async () => {
        const seed = [];
        for (let i = 1; i <= 12; i++) {
            seed.push([i % 2 ? 'alice' : 'bob', `msg ${i}`]);
        }
        await seedMessages(seed);

        const alice = await login('alice');
        const res = await alice.get('/api/chat');
        const contents = res.body.messages.map(m => m.content);

        assert.equal(res.status, 200);
        // LIMIT: exactly 10
        assert.equal(contents.length, 10);
        // DESC + reverse: the newest 10 (3..12), not the oldest 10 (1..10), oldest at the top
        assert.deepEqual(contents, [
            'msg 3', 'msg 4', 'msg 5', 'msg 6', 'msg 7',
            'msg 8', 'msg 9', 'msg 10', 'msg 11', 'msg 12',
        ]);
    });

    test('each message has id, username, content and createdAt', async () => {
        await seedMessages([['bob', 'hello']]);
        const alice = await login('alice');
        const res = await alice.get('/api/chat');
        const [message] = res.body.messages;

        assert.equal(typeof message.id, 'string');
        assert.equal(message.username, 'bob');
        assert.equal(message.content, 'hello');
        // an ISO date string that parses to a real date
        assert.equal(typeof message.createdAt, 'string');
        assert.ok(!Number.isNaN(new Date(message.createdAt).getTime()));
    });
});

// ---------- POST /api/chat ----------

describe('POST /api/chat', () => {

    test('requires login, and stores nothing', async () => {
        const res = await send(request(app), { content: 'hello' });

        assert.equal(res.status, 401);
        assert.deepEqual(await storedMessages(), []);
    });

    test('stores the message under the logged-in user', async () => {
        const alice = await login('alice');
        const res = await send(alice, { content: 'hello' });

        assert.equal(res.status, 201);
        assert.deepEqual(await storedMessages(), [
            { username: 'alice', content: 'hello' },
        ]);
    });

    test('stores the content trimmed', async () => {
        const alice = await login('alice');
        const res = await send(alice, { content: '   hi there   ' });

        assert.equal(res.status, 201);
        assert.equal((await storedMessages())[0].content, 'hi there');
    });

    test('ignores a username in the request body', async () => {
        const alice = await login('alice');
        // alice tries to post as bob
        const res = await send(alice, { content: 'hi', username: 'bob' });

        assert.equal(res.status, 201);
        assert.equal((await storedMessages())[0].username, 'alice');
    });

    test('accepts a message of exactly 500 characters', async () => {
        const alice = await login('alice');
        const res = await send(alice, { content: 'a'.repeat(500) });

        assert.equal(res.status, 201);
        assert.equal((await storedMessages())[0].content.length, 500);
    });

    // Every invalid body should get a 400 and leave the table empty.
    const invalidBodies = [
        ['missing content', {}],
        ['empty content', { content: '' }],
        ['whitespace-only content', { content: '    ' }],
        ['content over 500 characters', { content: 'a'.repeat(501) }],
        ['content that is a number', { content: 123 }],
        ['content that is null', { content: null }],
        ['content that is an array', { content: ['hi'] }],
    ];

    for (const [name, body] of invalidBodies) {
        test(`rejects ${name}, and stores nothing`, async () => {
            const alice = await login('alice');
            const res = await send(alice, body);

            assert.equal(res.status, 400);
            assert.equal(typeof res.body.error, 'string');
            assert.deepEqual(await storedMessages(), []);
        });
    }

    test('rejects a request from an untrusted origin', async () => {
        const alice = await login('alice');
        const res = await alice.post('/api/chat')
            .set('Origin', 'https://evil.example.com')
            .send({ content: 'hi' });

        assert.equal(res.status, 403);
        assert.deepEqual(await storedMessages(), []);
    });
});

// Joshua Ye
// [GenAI Usage] Prompt: Add tests to chat.test.js for message rate limiting. In particular, check the 499/500 ms acceptance boundary, 
// and that rejected attempts don't initiate a wait period. Propose and implement any further tests that I may have missed.

// [GenAI Usage] LLM Response Start
// [GenAI Usage] I added 5 rate-limit tests to chat.test.js, in a new POST /api/chat rate limit block at the end. 
// [GenAI Usage] The tests:
// [GenAI Usage] A second message within 500ms gets 429 with an error string, and only the first message is stored.
// [GenAI Usage] After 499ms a message is still rejected; at exactly 500ms it's accepted.
// [GenAI Usage] A rejected attempt doesn't restart the wait. The next allowed time is counted from the last accepted message.
// [GenAI Usage] Each user has their own limit: alice sending doesn't block bob.
// [GenAI Usage] GETs aren't limited.
// [GenAI Usage] LLM Response End

// [GenAI Usage] The agent generated all the code below with this prompt, and modified the imports and boilerplate as necessary.
// [GenAI Usage] Reflection: After reading through the generated tests, everything was as I requested. 
// The agent also created some extra tests, which upon reflection were good to have and made my tests more thorough. 
// One thing I also noted was that the LLM implemented the tests using a fake timer, which is as expected. We don't want timer-based tests 
// to unnecessarily stall.

// ---------- rate limit ----------
// Date.now() is frozen by the fake clock, so requests within a test happen at the
// same instant unless the test calls mock.timers.tick(ms).

describe('POST /api/chat rate limit', () => {

    test('rejects a second message sent within 500ms, and stores only the first', async () => {
        const alice = await login('alice');

        const first = await send(alice, { content: 'one' });
        const second = await send(alice, { content: 'two' });

        assert.equal(first.status, 201);
        assert.equal(second.status, 429);
        assert.equal(typeof second.body.error, 'string');
        assert.deepEqual(await storedMessages(), [
            { username: 'alice', content: 'one' },
        ]);
    });

    test('allows a message again once 500ms have passed', async () => {
        const alice = await login('alice');

        assert.equal((await send(alice, { content: 'one' })).status, 201);

        mock.timers.tick(499);
        assert.equal((await send(alice, { content: 'too soon' })).status, 429);

        mock.timers.tick(1);   // exactly 500ms after the first message
        assert.equal((await send(alice, { content: 'two' })).status, 201);

        assert.deepEqual((await storedMessages()).map(m => m.content), ['one', 'two']);
    });

    test('rejected messages do not restart the wait', async () => {
        const alice = await login('alice');

        assert.equal((await send(alice, { content: 'one' })).status, 201);

        mock.timers.tick(300);
        assert.equal((await send(alice, { content: 'spam' })).status, 429);

        // 500ms after the last *accepted* message, even though a rejected one came 200ms ago
        mock.timers.tick(200);
        assert.equal((await send(alice, { content: 'two' })).status, 201);
    });

    test('limits each user separately', async () => {
        const alice = await login('alice');
        const bob = await login('bob');

        assert.equal((await send(alice, { content: 'from alice' })).status, 201);
        assert.equal((await send(bob, { content: 'from bob' })).status, 201);
    });

    test('does not limit reading messages', async () => {
        const alice = await login('alice');

        for (let i = 0; i < 3; i++) {
            assert.equal((await alice.get('/api/chat')).status, 200);
        }
    });
});
