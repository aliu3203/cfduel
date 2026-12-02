import { Router } from 'express';
import * as chat from '../controllers/chat.js';

const router = Router();

router.get('/chat', chat.list);
router.post('/chat', chat.send);



export default router;