import pool from '../db.js';

export class DuelError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

export async function createDuel(userId, oppUsername, problemRating) {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Lock both users in a consistent order.
        // This prevents simultaneous requests from bypassing
        // the pending-duel restrictions.
        const { rows: users } = await client.query(
            `SELECT id, username, cf_handle
             FROM users
             WHERE id = $1 OR username = $2
             ORDER BY id
             FOR UPDATE`,
            [userId, oppUsername]
        );

        const challenger = users.find(
            user => user.id === userId
        );

        const opponent = users.find(
            user => user.username.toLowerCase() === oppUsername.toLowerCase()
        );

        // Check that the users exist.
        if (!challenger) {
            throw new DuelError(404, 'Challenger not found');
        }

        if (!opponent) {
            throw new DuelError(404, 'This is an invalid user');
        }

        // Prevent self-challenges.
        if (challenger.id === opponent.id) {
            throw new DuelError(400, 'You cannot challenge yourself');
        }

        // Both players need linked Codeforces handles.
        if (!challenger.cf_handle) {
            throw new DuelError(
                403,
                'You must link your Codeforces handle first'
            );
        }

        if (!opponent.cf_handle) {
            throw new DuelError(
                409,
                'This user has not linked a Codeforces handle'
            );
        }

        // Challenger cannot already be in an active duel.
        const { rows: activeDuels } = await client.query(
            `SELECT id
             FROM duels
             WHERE status = 'active'
               AND (
                   player1_username = $1
                   OR player2_username = $1
               )
             LIMIT 1`,
            [challenger.username]
        );

        if (activeDuels.length > 0) {
            throw new DuelError(409, 'You are already in a duel');
        }

        // Challenger cannot have an unexpired outgoing request.
        const { rows: pendingDuels } = await client.query(
            `SELECT id
             FROM duels
             WHERE player1_username = $1
               AND status = 'pending'
               AND expires_at > NOW()
             LIMIT 1`,
            [challenger.username]
        );

        if (pendingDuels.length > 0) {
            throw new DuelError(
                409,
                'You already have a pending duel request'
            );
        }

        // Prevent reverse challenges.
        // If the opponent already challenged the current user,
        // the current user must respond to that challenge.
        const { rows: reverseDuels } = await client.query(
            `SELECT id
             FROM duels
             WHERE player1_username = $1
               AND player2_username = $2
               AND status = 'pending'
               AND expires_at > NOW()
             LIMIT 1`,
            [opponent.username, challenger.username]
        );

        if (reverseDuels.length > 0) {
            throw new DuelError(
                409,
                'This user has already challenged you'
            );
        }

        // Create a pending duel.
        // The specific Codeforces problem is not chosen yet.
        const { rows: created } = await client.query(
            `INSERT INTO duels (
                player1_username,
                player2_username,
                status,
                problem_rating,
                expires_at
             )
             VALUES (
                $1,
                $2,
                'pending',
                $3,
                NOW() + INTERVAL '10 minutes'
             )
             RETURNING id::text AS id, expires_at`,
            [
                challenger.username,
                opponent.username,
                problemRating
            ]
        );

        await client.query('COMMIT');

        // Return the exact fields required by the API contract.
        return {
            id: created[0].id,
            expiresAt: created[0].expires_at.toISOString()
        };

    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

// Rules for deciding how a duel stands at a given moment.
// Returns the winner ('player1' or 'player2'), 'draw', or null while the duel is still going.
// These match the values stored in the duels table's result column.
// Each player's submission is their earliest one that wasn't rejected, as { time, status }, or null.
// A submission still being judged might be accepted, so it makes the duel wait for its verdict.
export function duelDecide({ startTime, durationSeconds, now, player1Submission, player2Submission }) {
    const endTime = new Date(startTime.getTime() + durationSeconds * 1000);
    const player1SubmitTime = player1Submission?.time;
    const player2SubmitTime = player2Submission?.time;

    // A submission counts if it was made by the time the timer hit 0, even if we only see it later.
    const player1SubmittedInTime = player1SubmitTime && player1SubmitTime <= endTime;
    const player2SubmittedInTime = player2SubmitTime && player2SubmitTime <= endTime;

    if (player1SubmittedInTime && player2SubmittedInTime) {
        if (player1SubmitTime < player2SubmitTime) {
            return winsIfAccepted('player1', player1Submission);
        }
        if (player2SubmitTime < player1SubmitTime) {
            return winsIfAccepted('player2', player2Submission);
        }
        // Same second: a draw once both are accepted.
        const bothAccepted = player1Submission.status === 'accepted' && player2Submission.status === 'accepted';
        return bothAccepted ? 'draw' : null;
    }
    if (player1SubmittedInTime) {
        return winsIfAccepted('player1', player1Submission);
    }
    if (player2SubmittedInTime) {
        return winsIfAccepted('player2', player2Submission);
    }
    if (now >= endTime) {
        return 'draw';
    }
    return null; // still going
}

// The player wins if their submission is accepted; if it is still being judged, wait (null).
function winsIfAccepted(player, submission) {
    return submission.status === 'accepted' ? player : null;
}
