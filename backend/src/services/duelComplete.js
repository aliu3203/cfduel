import pool from '../db.js';
import { checkDuel } from './duelPoller.js';
import { calcElo } from './calcElo.js';

export async function setActiveDuels(sub){
    //get all the active duels and their players' hamdles
    const {rows} = await pool.query(`
        SELECT
        duels.*,
        p1.cf_handle AS player1_handle,
        p2.cf_handle AS player2_handle
        FROM duels
        JOIN users AS p1 ON duels.player1_username = p1.username
        JOIN users AS p2 ON duels.player2_username = p2.username
        WHERE duels.status = 'active'
    `);

    //check to see if the active duels are finished

    for(const duel of rows){
        try{
            const done = await checkDuel(duel, new Date(), sub);

            if(done === null){
                continue;
            }
            else{
                /* ai-assisted implementation by Shau-Heng Hsu
                Prompt: how to update elo of both players in a single query as a single transaction,
                so that when one fails all changes are reverted
                Reflection: I did not previously know about the client.query function. I only knew how to use the pool.query function.
                AI’s response let me learn about a new feature and helps ensure that the code is implemented in accordance with the atomicity principle.
                */
                const client = await pool.connect();

                try{
                    //prevent duplicae elo update
                    await client.query('BEGIN');
                    const { rows: locked } = await client.query(`
                        SELECT status FROM duels
                        WHERE id = $1
                        FOR UPDATE
                    `, [duel.id]);

                    //discard operation if elo is already updated
                    if (locked.length === 0 || locked[0].status !== 'active') {
                        await client.query('ROLLBACK');
                        continue;
                    }
                    //get current ratings of player
                    const { rows: players } = await client.query(`
                        SELECT username, rating FROM users
                        WHERE username IN ($1, $2)
                        ORDER BY username
                        FOR UPDATE
                    `, [duel.player1_username, duel.player2_username]);

                    if (players.length !== 2) {
                        throw new Error('cannot find both players');
                    }

                    const p1Rating = players.find(p => p.username === duel.player1_username).rating;
                    const p2Rating = players.find(p => p.username === duel.player2_username).rating;

                    const { delta1, delta2 } = calcElo(p1Rating,p2Rating,done.result);

                    //update the userdatabase
                    await client.query(`
                        UPDATE users
                        SET rating = rating + $1
                        WHERE username = $2
                    `, [delta1, duel.player1_username]);

                    await client.query(`
                        UPDATE users
                        SET rating = rating + $1
                        WHERE username = $2
                    `, [delta2, duel.player2_username]);


                    //when the match has ended, set the status in the duel dataset to finished
                    await client.query(`
                        UPDATE duels
                        SET
                            status = 'finished',
                            result = $1,
                            ended_at = $2,
                            player1_submission_at = $3,
                            player2_submission_at = $4,
                            player1_old_elo = $5,
                            player2_old_elo = $6,
                            player1_rating_delta = $7,
                            player2_rating_delta = $8
                        WHERE id = $9 AND status = 'active'
                    `,[done.result, done.ended_at, done.player1_submission_at, done.player2_submission_at,p1Rating, p2Rating,delta1,delta2,duel.id]);

                    await client.query('COMMIT');
                }catch(err){
                    //if error is detected, discard the changes
                    await client.query('ROLLBACK');
                    throw err;
                }finally{
                    client.release();
                }
            }
        }catch(err){
            console.error(`duel ${duel.id} can't be processed: `, err);
        }
    }
}