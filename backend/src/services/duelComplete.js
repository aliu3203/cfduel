import pool from '../db.js';
import { checkDuel } from './duelPoller.js';

export async function setActiveDuels(sub){
    //get all the active duels and their players' hamdles
    const {rows} = await pool.query(`
        SELECT
        duels.*,
        p1.cf_handle AS player1_handle,
        p2.cf_handle AS player2_handle
        FROM duels
        JOIN users as p1 ON duels.player1_username = p1.username
        JOIN users as p2 ON duels.player2_username = p2.username
        WHERE duels.status = 'active'
    `);

    //check to see if the active duels are finished

    for(const duel of rows){
        try{
            const done = await checkDuel(duel, new Date(), sub);

            if(done == null){
                continue;
            }
            else{
                //when the match has ended, set the status in the duel dataset to finished
                await pool.query(`
                    UPDATE duels
                    SET
                        status = 'finished',
                        result = $1,
                        ended_at = $2,
                        player1_submission_at = $3,
                        player2_submission_at = $4
                    WHERE id = $5 AND status = 'active'
                `,[done.result, done.ended_at, done.player1_submission_at, done.player2_submission_at,duel.id]);
            }

        }catch(err){
            console.error(`duel ${duel.id} can't be processed: `, err);
        }
    }
}