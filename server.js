import 'dotenv/config';
import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { initIndex, pingCluster } from './src/config/elasticsearch.js';
import { initSocket } from './src/socket/realtime.js';
import ingestRoute from './src/routes/ingest.js';
import queryRoute from './src/routes/query.js';
import authRoute from './src/routes/authRoutes.js';
import { ingestLimiter, queryLimiter } from './src/middleware/rateLimiter.js';
import { flushBuffer } from './src/services/logService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.set('io', io);

app.use(cors());
app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/logs', ingestLimiter, ingestRoute);
app.use('/logs', queryLimiter, queryRoute);
app.use('/auth', authRoute);

app.get('/health', async (req, res) => {
  const esOk = await pingCluster();
  const payload = {
    status: esOk ? 'ok' : 'degraded',
    timestamp: new Date().toISOString(),
    elasticsearch: esOk ? 'reachable' : 'unreachable'
  };
  if (!esOk) return res.status(503).json(payload);
  return res.json(payload);
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.statusCode || 500;
  console.error('[Error]', err.message);
  res.status(status).json({
    error: err.message || 'Internal server error',
    code: err.code || 'INTERNAL_ERROR'
  });
});

initSocket(io);

const PORT = process.env.PORT || 3000;

async function gracefulShutdown(signal) {
  console.log(`\n${signal} received, flushing log buffer…`);
  try {
    await flushBuffer();
  } catch (e) {
    console.error('Flush on shutdown failed:', e.message);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

async function start() {
  await initIndex();
  server.listen(PORT, () => {
    console.log(`\nLog Ingestor running at http://localhost:${PORT}`);
    console.log(`Dashboard:         http://localhost:${PORT}`);
    console.log(`Ingest (open):     POST http://localhost:${PORT}/logs`);
    console.log(`Search (JWT):      GET  http://localhost:${PORT}/logs/search`);
    console.log(`Stats (JWT):       GET  http://localhost:${PORT}/logs/stats`);
    console.log(`Batch (admin JWT): POST http://localhost:${PORT}/logs/batch\n`);
  });
}

start().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
