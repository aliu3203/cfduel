// [GenAI Use] Andrew Prompt: refactor from commonjs to esm standards
// [GenAI Use] LLM Start:

import { Router } from 'express';
import * as duel from '../controllers/duel.js';
import requireAuth from '../middleware/auth.js';


const router = Router();

router.get('/history', requireAuth, duel.history);
// [Gen AI Use] Sanjay: Add routes for the previous created duel endpoints.
router.post('/:id/accept', requireAuth, duel.accept);
router.post('/:id/cancel', requireAuth, duel.cancel);
router.post('/:id/ready', requireAuth, duel.ready);
// LLM response end. This adds the core needed functionality, not much here
router.get('/requests', requireAuth, duel.requests);
router.get('/:id', requireAuth, duel.detail);
router.post('/:id/start', requireAuth, duel.start);
router.post('/', requireAuth, duel.create);

export default router;
