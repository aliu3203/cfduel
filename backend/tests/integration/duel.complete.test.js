import { describe, test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../../src/db.js';
import { setActiveDuels } from '../../src/services/duelComplete.js';
import fs from 'node:fs';

before(async () => {
    const { rows } = await pool.query('SELECT current_database() AS db');

    if (!rows[0].db.endsWith('_test')) {throw new Error('use a database ending with _test');}
    //drop dependencies
    await pool.query('DROP TABLE IF EXISTS messages, cf_verifications, duels, users CASCADE');

    // apply user before duel
    const usersMigration = new URL('../../migrations/001_users.sql',import.meta.url);
    await pool.query(fs.readFileSync(usersMigration, 'utf8'));
    const duelsMigration = new URL('../../migrations/002_duels.sql',import.meta.url);
    await pool.query(fs.readFileSync(duelsMigration, 'utf8'));
});

beforeEach(async () => {
    await pool.query('TRUNCATE duels, users RESTART IDENTITY CASCADE');

    await pool.query(`
        INSERT INTO users (username, email, password_hash, cf_handle)
        VALUES
            ('anna', 'anna@gmail.com', 'blah', 'ann_cf'),
            ('boris', 'boris@gmail.com', 'blah', 'boris_cf'),
            ('nathan', 'nathan@gmail.com', 'blah', 'nat_cf'),
            ('wilson', 'wilson@gmail.com', 'blah', 'wilson_cf'),
            ('sheldon', 'sheldon@gmail.com', 'blah', 'sheldon_cf')
    `);

    const startedAt = new Date(Date.now() - 60000);
/* ai-assisted implementation, test duels generated*/
    await pool.query(`
        INSERT INTO duels (
            player1_username,
            player2_username,
            status,
            problem_id,
            result,
            started_at,
            ended_at,
            duration_seconds
        )
        VALUES
            ('anna', 'boris', 'active', '1843C',
             NULL, $1, NULL, 7200),

            ('nathan', 'wilson', 'active', '1844A',
             NULL, $1, NULL, 7200),

            ('anna', 'sheldon', 'pending', '1845B',
             NULL, NULL, NULL, 7200),

            ('boris', 'nathan', 'finished', '1843D',
             'player1',
             '2026-11-01T18:00:00Z',
             '2026-11-01T19:00:00Z',
             7200)
    `, [startedAt]);
});

after(async () => {
    await pool.end();
});

describe('Duel Completion', () => {
    /* ai-assisted implementation, just this test function below*/
    test('player 1 wins', async () => {
        const mock = async (handle,problemId,startTime) =>{
            if(handle === 'ann_cf'){
                return{
                    status: 'accepted',
                    time: new Date(startTime.getTime() + 40000)
                };
            }
            return null;
        };
        await setActiveDuels(mock);

        const { rows } = await pool.query(`
            SELECT * FROM duels
            WHERE player1_username = 'anna' AND player2_username = 'boris'
        `);

        assert.equal(rows[0].status, 'finished');
        assert.equal(rows[0].result, 'player1');
        assert.ok(rows[0].ended_at);
        assert.ok(rows[0].player1_submission_at);
        assert.equal(rows[0].player2_submission_at, null);
    });

    test('player 2 wins', async () => {
        const mock = async (handle,problemId,startTime) =>{
            if(handle === 'wilson_cf'){
                return{
                    status: 'accepted',
                    time: new Date(startTime.getTime() + 30000)
                };
            }
            return null;
        };
        await setActiveDuels(mock);

        const { rows } = await pool.query(`
            SELECT * FROM duels
            WHERE player1_username = 'nathan' AND player2_username = 'wilson'
        `);

        assert.equal(rows[0].status, 'finished');
        assert.equal(rows[0].result, 'player2');
        assert.ok(rows[0].ended_at);
        assert.ok(rows[0].player2_submission_at);
        assert.equal(rows[0].player1_submission_at, null);
    });

    test('neither player solves before timeout', async () => {
        await pool.query(`
            UPDATE duels
            SET started_at = NOW() - INTERVAL '3 hours'
            WHERE player1_username = 'anna' AND player2_username = 'boris'
        `);

        const mock = async () => null;
        await setActiveDuels(mock);
        const { rows } = await pool.query(`
            SELECT * FROM duels
            WHERE player1_username = 'anna' AND player2_username = 'boris'
        `);

        assert.equal(rows[0].status, 'finished');
        assert.equal(rows[0].result, 'draw');
        assert.ok(rows[0].ended_at);
        assert.equal(rows[0].player1_submission_at, null);
        assert.equal(rows[0].player2_submission_at, null);
    });

    test('duel remains active when time has not expired', async () => {
        const mock = async () => null;
        await setActiveDuels(mock);
        const { rows } = await pool.query(`
            SELECT * FROM duels
            WHERE player1_username = 'anna' AND player2_username = 'boris'
        `);

        assert.equal(rows[0].status, 'active');
        assert.equal(rows[0].result, null);
        assert.equal(rows[0].ended_at, null);
        assert.equal(rows[0].player1_submission_at, null);
        assert.equal(rows[0].player2_submission_at, null);
    });

    test('submission still being judged', async () => {
        const mock = async (handle,problemId,startTime) =>{
            if(handle === 'ann_cf'){
                return{
                    status: 'judging',
                    time: new Date(startTime.getTime() + 40000)
                };
            }
            return null;
        };

        await setActiveDuels(mock);
        const { rows } = await pool.query(`
            SELECT * FROM duels
            WHERE player1_username = 'anna' AND player2_username = 'boris'
        `);
        assert.equal(rows[0].status, 'active');
        assert.equal(rows[0].result, null);
        assert.equal(rows[0].ended_at, null);
        assert.equal(rows[0].player1_submission_at, null);
        assert.equal(rows[0].player2_submission_at, null);
    });

    test('multiple active duels are processed', async () => {
        const mock = async (handle,problemId,startTime) =>{
            if(handle === 'ann_cf'){
                return{
                    status: 'accepted',
                    time: new Date(startTime.getTime() + 40000)
                };
            }
            if(handle === 'wilson_cf'){
                return{
                    status: 'accepted',
                    time: new Date(startTime.getTime() + 30000)
                };
            }
            return null;
        };
        await setActiveDuels(mock);
        const { rows } = await pool.query(`
            SELECT * FROM duels
            WHERE (player1_username = 'anna' AND player2_username = 'boris') OR (player1_username = 'nathan' AND player2_username = 'wilson')
            ORDER BY id
        `);
        assert.equal(rows.length, 2);
        assert.equal(rows[0].status, 'finished');
        assert.equal(rows[1].status, 'finished');
        assert.equal(rows[0].result, 'player1');
        assert.equal(rows[1].result, 'player2');
        assert.ok(rows[0].ended_at);
        assert.ok(rows[1].ended_at);
        assert.ok(rows[0].player1_submission_at);
        assert.equal(rows[0].player2_submission_at, null);
        assert.equal(rows[1].player1_submission_at, null);
        assert.ok(rows[1].player2_submission_at);
    });

    test('pending and finished duels are not modified', async () => {
        const mock = async () => null;
        const inactive =
            `SELECT * FROM duels
            WHERE (player1_username = 'anna' AND player2_username = 'sheldon') OR (player1_username = 'boris' AND player2_username = 'nathan')
            ORDER BY id`;
        const { rows: before } = await pool.query(inactive);
        await setActiveDuels(mock);
        const { rows: after } = await pool.query(inactive);
        assert.equal(before[0].status, 'pending');
        assert.equal(before[1].status, 'finished');
        assert.equal(after[0].status, 'pending');
        assert.equal(after[1].status, 'finished');
        assert.equal(before.length, 2);
        assert.equal(after.length, 2);
        assert.deepEqual(before,after);
    });

    test('CF API failure does not finish the duel', async () => {
        const mock = async (handle,problemId,startTime) =>{
            if(handle === 'ann_cf'){
                throw new Error('api failed');
            }
            if(handle === 'wilson_cf'){
                return{
                    status: 'accepted',
                    time: new Date(startTime.getTime() + 30000)
                };
            }
            return null;
        };
        await setActiveDuels(mock);
        const { rows } = await pool.query(`
            SELECT * FROM duels
            WHERE (player1_username = 'anna' AND player2_username = 'boris')
            OR (player1_username = 'nathan' AND player2_username = 'wilson')
            ORDER BY id
        `);
        assert.equal(rows[0].status, 'active');
        assert.equal(rows[0].result, null);
        assert.equal(rows[0].ended_at, null);

        assert.equal(rows[1].status, 'finished');
        assert.equal(rows[1].result, 'player2');
        assert.ok(rows[1].ended_at);
    });

});