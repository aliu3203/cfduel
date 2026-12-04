// [GenAI Use] Andrew Prompt: refactor from commonjs to esm standards
// [GenAI Use] LLM Start:

import { Router } from 'express';
import authRoutes from './auth.js';
import cfRoutes from './cf.js';
import duelRoutes from './duel.js';
import devRoutes from './dev.js';
import chatRoutes from './chat.js';
import { cfMockEnabled } from '../services/codeforcesMock.js';

const router = Router();

// implement api routes here, callbacks should go into
// separate folder src/controllers

router.use('/auth', authRoutes);
router.use('/cf', cfRoutes);
router.use('/duel', duelRoutes);
router.use('/chat', chatRoutes);

// Fake Codeforces submissions for local testing; never mounted in production.
if (cfMockEnabled) {
    router.use('/dev', devRoutes);
}

router.get('/', (req, res) => {
    res.send("Hello World!");
});

export default router;
