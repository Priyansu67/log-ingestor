import { client, INDEX } from '../config/elasticsearch.js';
import {
  ALLOWED_SORT_FIELDS,
  DEFAULT_SORT_FIELD,
  DEFAULT_SORT_ORDER
} from '../constants/logConstants.js';

class SearchValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SearchValidationError';
    this.statusCode = 400;
  }
}

async function searchLogs(params) {
  const {
    q,
    level,
    message,
    resourceId,
    traceId,
    spanId,
    commit,
    parentResourceId,
    timestampFrom,
    timestampTo,
    regex,
    page = 1,
    pageSize = 50,
    sortField = DEFAULT_SORT_FIELD,
    sortOrder = DEFAULT_SORT_ORDER
  } = params;

  const must = [];
  const filter = [];

  // Full-text search (fuzzy) — good for "Failed to connect" style queries
  if (q && String(q).trim()) {
    must.push({
      match: {
        message: { query: String(q).trim(), fuzziness: 'AUTO' }
      }
    });
  }

  // Message filter: all analyzed tokens must appear (AND) — aligns with "containing" multiple terms
  if (message && String(message).trim()) {
    must.push({
      match: {
        message: {
          query: String(message).trim(),
          operator: 'and'
        }
      }
    });
  }

  if (level) filter.push({ term: { level: String(level).toLowerCase() } });
  if (resourceId) filter.push({ term: { resourceId } });
  if (traceId) filter.push({ term: { traceId } });
  if (spanId) filter.push({ term: { spanId } });
  if (commit) filter.push({ term: { commit } });
  if (parentResourceId) {
    filter.push({ term: { 'metadata.parentResourceId': parentResourceId } });
  }

  if (regex && String(regex).trim()) {
    const pattern = String(regex).trim();
    try {
      new RegExp(pattern);
    } catch (e) {
      throw new SearchValidationError(`Invalid regex: ${e.message}`);
    }
    must.push({
      regexp: {
        message: { value: pattern, flags: 'ALL', case_insensitive: true }
      }
    });
  }

  if (timestampFrom || timestampTo) {
    const range = { timestamp: {} };
    if (timestampFrom) range.timestamp.gte = timestampFrom;
    if (timestampTo) range.timestamp.lte = timestampTo;
    filter.push({ range });
  }

  const safePage = Math.max(parseInt(page, 10) || 1, 1);
  const safePageSize = Math.min(Math.max(parseInt(pageSize, 10) || 50, 1), 200);
  const from = (safePage - 1) * safePageSize;

  const sortKey = ALLOWED_SORT_FIELDS.includes(String(sortField))
    ? sortField
    : DEFAULT_SORT_FIELD;
  const order = String(sortOrder).toLowerCase() === 'asc' ? 'asc' : 'desc';

  const esQuery = {
    bool: {
      must: must.length ? must : [{ match_all: {} }],
      filter: filter.length ? filter : []
    }
  };

  let result;
  try {
    result = await client.search({
      index: INDEX,
      body: {
        query: esQuery,
        sort: [{ [sortKey]: { order } }],
        from,
        size: safePageSize,
        track_total_hits: true
      }
    });
  } catch (err) {
    if (err.meta && err.meta.body && err.meta.body.error) {
      const msg = err.meta.body.error.reason || err.message;
      if (/regexp|regex/i.test(msg)) {
        throw new SearchValidationError(`Elasticsearch regexp error: ${msg}`);
      }
    }
    throw err;
  }

  const hits = result.hits.hits.map((h) => ({ id: h._id, ...h._source }));
  const total = result.hits.total.value;

  return {
    total,
    page: safePage,
    pageSize: safePageSize,
    totalPages: Math.ceil(total / safePageSize),
    logs: hits,
    sortField: sortKey,
    sortOrder: order
  };
}

export { searchLogs, SearchValidationError };
