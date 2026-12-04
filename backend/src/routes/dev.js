// Joshua Ye
// [GenAI Use] This file was generated. See ../services/codeforcesMock.js for prompt and reflection.

// Dev-only routes for faking Codeforces submissions. Only mounted when CF_MOCK=1 (see routes/index.js).
//
//   POST   /api/dev/mock-submission   { username, verdict?, at? }
//          Fakes a submission by `username` to the problem of their active duel.
//          verdict: 'OK' (default), 'TESTING' or 'WRONG_ANSWER'. at: ISO time, defaults to now.
//   GET    /api/dev/mock-submissions  lists every fake submission
//   DELETE /api/dev/mock-submissions  clears them

import { Router } from 'express';
import pool from '../db.js';
import {
    addMockSubmission,
    clearMockSubmissions,
    listMockSubmissions,
    MOCK_VERDICTS,
} from '../services/codeforcesMock.js';

const router = Router();

router.post('/mock-submission', async (req, res) => {
    const { username, verdict = 'OK', at } = req.body ?? {};

    if (typeof username !== 'string' || username === '') {
        return res.status(400).json({ error: 'username is required' });
    }
    if (!MOCK_VERDICTS.includes(verdict)) {
        return res.status(400).json({ error: `verdict must be one of ${MOCK_VERDICTS.join(', ')}` });
    }
    const time = at === undefined ? new Date() : new Date(at);
    if (Number.isNaN(time.getTime())) {
        return res.status(400).json({ error: 'at must be an ISO date-time' });
    }

    try {
        const { rows } = await pool.query(
            `SELECT d.id, d.problem_id, u.cf_handle
             FROM users u
             JOIN duels d
               ON d.status = 'active'
              AND u.username IN (d.player1_username, d.player2_username)
             WHERE u.username = $1`,
            [username]
        );
        if (rows.length === 0) {
            return res.status(404).json({ error: `${username} is not in an active duel` });
        }

        const { id, problem_id: problemId, cf_handle: handle } = rows[0];
        const submission = addMockSubmission(handle, problemId, verdict, time);
        return res.status(201).json({ duelId: String(id), handle, problemId, submission });
    } catch (err) {
        console.error(err);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/mock-submissions', (req, res) => {
    res.json(listMockSubmissions());
});

router.delete('/mock-submissions', (req, res) => {
    clearMockSubmissions();
    res.status(204).end();
});

export default router;
