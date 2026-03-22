import { searchLogs, SearchValidationError } from '../services/searchService.js';
import { client, INDEX } from '../config/elasticsearch.js';

async function search(req, res) {
  try {
    const results = await searchLogs(req.query);
    return res.json(results);
  } catch (err) {
    if (err instanceof SearchValidationError) {
      return res.status(err.statusCode).json({ error: err.message, code: 'SEARCH_VALIDATION' });
    }
    console.error('[Query] Search error:', err.message);
    return res.status(500).json({
      error: 'Search failed',
      code: 'SEARCH_FAILED',
      detail: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
}

async function getStats(req, res, next) {
  try {
    const result = await client.search({
      index: INDEX,
      body: {
        size: 0,
        aggs: {
          by_level: { terms: { field: 'level', size: 10 } },
          over_time: {
            date_histogram: {
              field: 'timestamp',
              calendar_interval: 'hour',
              min_doc_count: 0
            }
          }
        }
      }
    });

    return res.json({
      byLevel: result.aggregations.by_level.buckets,
      overTime: result.aggregations.over_time.buckets
    });
  } catch (err) {
    next(err);
  }
}

export { search, getStats };
