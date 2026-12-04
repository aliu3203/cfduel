import pool from '../db.js';

const MAX_MSG_LEN = 500;
const NUM_DISPLAYED_MSGS = 10;

export async function send(req, res){
    const userId = req.user.id;
    const { content } = req.body ?? {};
    if(typeof content !== 'string'){
        return res.status(400).json({ error: 'content is either not included in the payload, or is not a string'});
    }

    const trimmed = content.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_MSG_LEN)
        return res.status(400).json({ error: `message must be between 1 and ${MAX_MSG_LEN} chars` });

    //TODO: if time permits, implement censoring: use regex to replace banned words with asterisks
    
    try {
        //retrieve username
        const { rows:users } = await pool.query(
            `SELECT username FROM users
            WHERE id = $1`,
            [userId]
        );

        if (users.length === 0)
            return res.status(401).json({error: `database does not contain specified user`})

        const username = users[0].username;

        //insert message into database
        await pool.query(
            `INSERT INTO messages (username, content)
            VALUES ($1, $2)`,
            [username, trimmed]
        );

        return res.status(201).end();
    }
    catch(err){
        console.error(err);
        return res.status(500).json({error: 'Server error'});
    }
}

export async function list(req, res){
    try {
        //get last NUM_DISPLAYED_MSGS messages in oldest to newest order
        const { rows } = await pool.query(
            `SELECT * FROM messages
            ORDER BY id DESC
            LIMIT $1`,
            [NUM_DISPLAYED_MSGS]
        );

        const messages = rows.reverse().map((m) => {
            return {
                id: m.id,
                username: m.username,
                content: m.content,
                createdAt: m.created_at
            }
        });
       
       return res.status(200).json({messages});
    }
    catch(err){
        console.error(err);
        return res.status(500).json({error: 'Server error'});
    }
}
