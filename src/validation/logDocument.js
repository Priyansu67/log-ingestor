import { v4 as uuidv4 } from 'uuid';
import { REQUIRED_FIELDS, VALID_LEVELS } from '../constants/logConstants.js';

function validateAndBuildLog(log) {
  if (!log || typeof log !== 'object' || Array.isArray(log)) {
    return { error: 'Each log must be a non-array object' };
  }

  for (const field of REQUIRED_FIELDS) {
    if (log[field] === undefined || log[field] === null || log[field] === '') {
      return { error: `Missing required field: ${field}` };
    }
  }

  if (!VALID_LEVELS.includes(String(log.level).toLowerCase())) {
    return {
      error: `Invalid level. Must be one of: ${VALID_LEVELS.join(', ')}`
    };
  }

  const level = String(log.level).toLowerCase();

  return {
    doc: {
      id: uuidv4(),
      level,
      message: String(log.message),
      resourceId: String(log.resourceId),
      timestamp: log.timestamp,
      traceId: String(log.traceId),
      spanId: String(log.spanId),
      commit: String(log.commit),
      metadata: {
        parentResourceId:
          log.metadata && log.metadata.parentResourceId != null && log.metadata.parentResourceId !== ''
            ? String(log.metadata.parentResourceId)
            : null
      }
    }
  };
}

export { validateAndBuildLog };
