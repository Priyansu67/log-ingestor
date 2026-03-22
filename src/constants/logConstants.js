const REQUIRED_FIELDS = [
  'level',
  'message',
  'resourceId',
  'timestamp',
  'traceId',
  'spanId',
  'commit'
];

const VALID_LEVELS = ['error', 'warn', 'info', 'debug', 'trace', 'fatal'];

const QUERY_ROLES = ['admin', 'viewer'];

const MAX_BATCH_SIZE = 5000;

const ALLOWED_SORT_FIELDS = [
  'timestamp',
  'ingestedAt',
  'level',
  'resourceId',
  'traceId',
  'spanId',
  'commit',
  'message'
];

const DEFAULT_SORT_FIELD = 'timestamp';
const DEFAULT_SORT_ORDER = 'desc';

export {
  REQUIRED_FIELDS,
  VALID_LEVELS,
  QUERY_ROLES,
  MAX_BATCH_SIZE,
  ALLOWED_SORT_FIELDS,
  DEFAULT_SORT_FIELD,
  DEFAULT_SORT_ORDER
};
