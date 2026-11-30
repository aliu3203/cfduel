import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    addMockSubmission,
    getMockSubmission,
    listMockSubmissions,
    clearMockSubmissions,
} from '../../../src/services/codeforcesMock.js';

const START = new Date('2026-11-20T18:00:00Z');

beforeEach(() => clearMockSubmissions());

describe('codeforces mock', () => {
    test('returns an accepted submission made after the duel started', async () => {
        addMockSubmission('alice', '1850A', 'OK', new Date('2026-11-20T18:40:00Z'));

        assert.deepEqual(await getMockSubmission('alice', '1850A', START), {
            time: new Date('2026-11-20T18:40:00Z'),
            status: 'accepted',
        });
    });

    test('returns null for a handle with no submissions', async () => {
        assert.equal(await getMockSubmission('nobody', '1850A', START), null);
    });

    test('matches handles case-insensitively, like Codeforces', async () => {
        addMockSubmission('Alice', '1850A', 'OK', new Date('2026-11-20T18:40:00Z'));

        assert.notEqual(await getMockSubmission('alice', '1850A', START), null);
    });

    test('applies the real rules: ignores rejected, other problems, and submissions before the start', async () => {
        addMockSubmission('alice', '1850A', 'OK', new Date('2026-11-20T17:59:00Z'));
        addMockSubmission('alice', '1850B', 'OK', new Date('2026-11-20T18:10:00Z'));
        addMockSubmission('alice', '1850A', 'WRONG_ANSWER', new Date('2026-11-20T18:20:00Z'));

        assert.equal(await getMockSubmission('alice', '1850A', START), null);
    });

    test('a TESTING submission keeps its time when its verdict comes in', async () => {
        addMockSubmission('alice', '1850A', 'TESTING', new Date('2026-11-20T18:40:00Z'));
        assert.equal((await getMockSubmission('alice', '1850A', START)).status, 'judging');

        addMockSubmission('alice', '1850A', 'OK', new Date('2026-11-20T18:45:00Z'));

        assert.deepEqual(await getMockSubmission('alice', '1850A', START), {
            time: new Date('2026-11-20T18:40:00Z'),
            status: 'accepted',
        });
        assert.equal(listMockSubmissions().alice.length, 1);
    });

    test('rejects an invalid problem ID', () => {
        assert.throws(() => addMockSubmission('alice', 'abc'), /invalid Codeforces problem ID/);
    });
});
