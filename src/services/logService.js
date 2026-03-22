import { client, INDEX } from '../config/elasticsearch.js';

let buffer = [];
let flushTimer = null;

const FLUSH_INTERVAL = parseInt(process.env.BULK_FLUSH_INTERVAL_MS, 10) || 500;
const FLUSH_SIZE = parseInt(process.env.BULK_FLUSH_SIZE, 10) || 100;

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushBuffer().catch((err) => {
      console.error('[Bulk] Scheduled flush failed:', err.message);
    });
  }, FLUSH_INTERVAL);
}

async function flushBuffer() {
  flushTimer = null;
  if (buffer.length === 0) return;

  const toFlush = buffer.splice(0, buffer.length);
  const body = toFlush.flatMap((doc) => [{ index: { _index: INDEX } }, doc]);

  try {
    const { errors, items } = await client.bulk({ refresh: false, body });
    if (errors) {
      const failed = items.filter((i) => i.index && i.index.error);
      console.error(`[Bulk] ${failed.length} docs failed`);
    } else {
      console.log(`[Bulk] Flushed ${toFlush.length} logs`);
    }
  } catch (err) {
    console.error('[Bulk] Flush error:', err.message);
    buffer.unshift(...toFlush);
  }
}

function addLog(logDoc) {
  buffer.push({ ...logDoc, ingestedAt: new Date().toISOString() });
  if (buffer.length >= FLUSH_SIZE) {
    clearTimeout(flushTimer);
    flushTimer = null;
    flushBuffer().catch((err) => {
      console.error('[Bulk] Immediate flush failed:', err.message);
    });
    return;
  }
  scheduleFlush();
}

export { addLog, flushBuffer };
