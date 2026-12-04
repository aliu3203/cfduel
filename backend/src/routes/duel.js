// [GenAI Use] Andrew Prompt: refactor from commonjs to esm standards
// [GenAI Use] LLM Start:

import { Router } from 'express';
import * as duel from '../controllers/duel.js';

const router = Router();

router.get('/history', duel.history);
// [Gen AI Use] Sanjay: Add routes for the previous created duel endpoints.
router.post('/:id/accept', duel.accept);
router.post('/:id/cancel', duel.cancel);
router.post('/:id/ready', duel.ready);
// LLM response end. This adds the core needed functionality, not much here
router.get('/requests', duel.requests);
router.get('/:id', duel.detail);
router.post('/:id/start', duel.start);
router.post('/', duel.create);

export default router;
