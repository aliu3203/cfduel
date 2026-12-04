// AI USAGE (Sanjay): 
/*
Prompt: Help me set up an environment variable to easily change origins so that my teammates can use a different 
frontend origin on their device
Response: Line below
Reflection: The AI suggests adding an environment variable for the frontend port and origin across the files. 
This change can be done across the other files as well, easy fix for extra functionality.
*/
const ALLOWED_ORIGIN = process.env.FRONTEND_ORIGIN;

// make sure that backend requests originate exactly from the frontend
function requireTrustedOrigin(req, res, next) {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        return next();
    }

    if (req.get('Origin') !== ALLOWED_ORIGIN) {
        return res.status(403).json({
            error: 'Untrusted request origin'
        });
    }

    next();
}

export default requireTrustedOrigin;