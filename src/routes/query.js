import express from 'express';
import { verifyToken, requireAnyRole } from '../middleware/auth.js';
import { search, getStats } from '../controllers/queryController.js';

const router = express.Router();

router.get('/search', verifyToken, requireAnyRole(), search);

router.get('/stats', verifyToken, requireAnyRole(), getStats);

export default router;
