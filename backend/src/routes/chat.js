import { Router } from 'express';
import * as chat from '../controllers/chat.js';
import requireAuth from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', chat.list);
router.post('/', chat.send);

export default router;