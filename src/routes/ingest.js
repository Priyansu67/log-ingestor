import express from 'express';
import { verifyToken, requireRole } from '../middleware/auth.js';
import { batch, ingest } from '../controllers/ingestController.js';

const router = express.Router();


router.post('/batch', verifyToken, requireRole('admin'), batch);

router.post('/', ingest);

export default router;
