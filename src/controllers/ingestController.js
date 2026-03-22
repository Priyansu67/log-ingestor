import { validateAndBuildLog } from '../validation/logDocument.js';
import { addLog } from '../services/logService.js';
import { MAX_BATCH_SIZE } from '../constants/logConstants.js';


function batch(req, res) {
  const raw = req.body;
  let items = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (raw && Array.isArray(raw.logs)) {
    items = raw.logs;
  } else {
    return res.status(400).json({
      error: 'Send a JSON array of logs or { "logs": [ ... ] }',
      code: 'BAD_BATCH_SHAPE'
    });
  }

  if (items.length === 0) {
    return res.status(400).json({ error: 'No logs provided', code: 'EMPTY_BATCH' });
  }
  if (items.length > MAX_BATCH_SIZE) {
    return res.status(400).json({
      error: `Maximum ${MAX_BATCH_SIZE} logs per request`,
      code: 'BATCH_TOO_LARGE'
    });
  }

  const io = req.app.get('io');
  const errors = [];
  const ids = [];

  items.forEach((log, index) => {
    const result = validateAndBuildLog(log);
    if (result.error) {
      errors.push({ index, error: result.error });
      return;
    }
    addLog(result.doc);
    if (io) io.emit('new-log', result.doc);
    ids.push(result.doc.id);
  });

  return res.status(202).json({
    status: 'accepted',
    accepted: ids.length,
    failed: errors.length,
    ids,
    errors: errors.length ? errors : undefined
  });
}


function ingest(req, res) {
  const result = validateAndBuildLog(req.body || {});
  if (result.error) {
    return res.status(400).json({ error: result.error, code: 'VALIDATION_ERROR' });
  }

  addLog(result.doc);

  const io = req.app.get('io');
  if (io) io.emit('new-log', result.doc);

  return res.status(202).json({ status: 'accepted', id: result.doc.id });
}

export { batch, ingest };
