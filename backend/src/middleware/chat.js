
const lastSent = {};

const MIN_INTERVAL_MS = 500;

function chatRateLimit(req, res, next){
    const userId = req.user.id;
    const now = Date.now()

    if (lastSent[userId] && now - lastSent[userId] < MIN_INTERVAL_MS){
        return res.status(429).json({error : 'Sending messages too quickly'});
    }

    lastSent[userId] = now;
    next();
}

export default chatRateLimit;