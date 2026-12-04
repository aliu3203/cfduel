// [GenAI Use] Andrew Prompt: refactor from commonjs to esm standards
// [GenAI Use] LLM Start:
import pool from '../db.js';
import { validateHistorySearch, validateCreate } from '../validation/duel.js';
import {
    createDuel,
    DuelError,
    acceptDuel,
    cancelDuel,
    readyDuel,
    startDuel,
    getDuelState,
    getDuelRequests
} from '../services/duel.js';

export async function history(req, res) {
    const {oppUsername, problemNum, startDate, endDate} = req.query;
    const error = validateHistorySearch({oppUsername,problemNum,startDate,endDate});

    if (error) {
        return res.status(400).json({ error });
    }

    try {
        //the searcher is always the logged-in user (set by requireAuth), never a query param
        const { rows: UserInfo } = await pool.query(
            `SELECT username
            FROM users
            WHERE id = $1`,
            [req.user.id]
        ); //the token is valid but the account was deleted
        if (UserInfo.length === 0) {
            return res.status(401).json({ error: "User does not exist" });
        }
        const username = UserInfo[0].username;

        const { rows: totals } = await pool.query(
            `SELECT EXISTS (
            SELECT 1
            FROM duels
            WHERE (player1_username = $1 OR player2_username = $1)
            AND status = 'finished'
            ) AS has_played`,
            [username]
        );
        const playedBefore = totals[0].has_played;

        if(!playedBefore){
            return res.status(200).json({duels:[], playedBefore:false});
        }

        //optional filters: opponent username, problem number, start/end date
        /* ai-assisted implementation, this query below by Shau-Heng Hsu
        Prompt: write me a query using sql that finds all the finished duel with the user as one of the players,
        filter based on username,start/end time, and the duel status, null inputs are allowed. Time use la time
        Reflection: I wasn’t familiar with sql in the beginning. I could only perform limited querying operations,
        and AI is of significant help. Now, the user is able to search past duels based on the opponent username,
        problemID and date, while null inputs are allowed.
        */
        const { rows: DuelInfo } = await pool.query(
            `SELECT duels.*, opp.username AS opp_username FROM duels
            JOIN users as opp
                ON opp.username = CASE
                    WHEN duels.player1_username = $1::citext
                    THEN duels.player2_username
                    ELSE duels.player1_username
                END
            WHERE (duels.player1_username = $1 OR duels.player2_username = $1) AND duels.status = 'finished'
            AND ($2::text IS NULL OR opp.username = $2::citext)
            AND ($3::text IS NULL OR LOWER(duels.problem_id) = LOWER($3::text))
            AND ($4::text IS NULL OR duels.ended_at >= ($4::date::timestamp AT TIME ZONE 'America/Los_Angeles'))
            AND ($5::text IS NULL OR duels.ended_at < (($5::date + 1)::timestamp AT TIME ZONE 'America/Los_Angeles'))
            ORDER BY ended_at DESC, duels.id DESC`,
            [username,
            oppUsername||null,
            problemNum||null,
            startDate||null,
            endDate||null]
        );
        return res.status(200).json({ duels: DuelInfo, playedBefore:true});

    } catch (error) {
        console.error(error);
        return res.status(500).json({ error: "server error" });
    }
}

export async function create(req, res) {
    const error = validateCreate(req.body ?? {});

    if (error) {
        return res.status(400).json({ error });
    }

    try {
        const { oppUsername, problemRating } = req.body;

        const duel = await createDuel(
            req.user.id,
            oppUsername,
            problemRating
        );

        return res.status(201).json(duel);
    } catch (err) {
        if (err instanceof DuelError) {
            return res.status(err.status).json({
                error: err.message
            });
        }

        console.error(err);
        return res.status(500).json({
            error: 'Server error'
        });
    }
}

// [GenAI Use] Sanjay
// Refactor code [previous code] to move all separate duel action helpers under a unified function handleDuel Action
async function handleDuelAction(req, res, action) {
    try {
        const result = await action(req.params.id, req.user.id);
        return res.status(200).json(result);
    } catch (err) {
        if (err instanceof DuelError) {
            return res.status(err.status).json({
                error: err.message
            });
        }

        console.error(err);
        return res.status(500).json({
            error: 'Server error'
        });
    }
}

export async function accept(req, res) {
    return handleDuelAction(req, res, acceptDuel);
}

export async function cancel(req, res) {
    return handleDuelAction(req, res, cancelDuel);
}

export async function ready(req, res) {
    return handleDuelAction(req, res, readyDuel);
}

export async function start(req, res) {
    return handleDuelAction(req, res, startDuel);
}

export async function detail(req, res) {
    return handleDuelAction(req, res, getDuelState);
}
// LLM response end
// This code is much easier to read than my old code, will likely go with this instead. Tests passed on this code

export async function requests(req, res) {
    try {
        const result = await getDuelRequests(req.user.id);
        return res.status(200).json(result);
    } catch (err) {
    if (err instanceof DuelError) {
        return res.status(err.status).json({ error: err.message });
    }

    console.error('DUEL ERROR:', err.stack || err);

    return res.status(500).json({
        error: 'Server error'
    });
}
}
