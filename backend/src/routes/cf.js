import { Router } from 'express';
import * as cf from '../controllers/cf.js';
const router = Router();

// CAVEATS: 
// There is exactly one user for exactly one handle (1:1)
router.post('/verify/start', cf.start);
router.post('/verify/confirm', cf.confirm);

export default router;
