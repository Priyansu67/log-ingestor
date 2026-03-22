import { Client } from '@elastic/elasticsearch';

const client = new Client({ node: process.env.ELASTICSEARCH_URL });
const INDEX = process.env.ELASTICSEARCH_INDEX || 'logs';

const INDEX_MAPPING = {
  mappings: {
    properties: {
      level: { type: 'keyword' },
      message: { type: 'text', analyzer: 'standard' },
      resourceId: { type: 'keyword' },
      timestamp: { type: 'date' },
      traceId: { type: 'keyword' },
      spanId: { type: 'keyword' },
      commit: { type: 'keyword' },
      metadata: {
        properties: {
          parentResourceId: { type: 'keyword' }
        }
      },
      ingestedAt: { type: 'date' }
    }
  },
  settings: {
    number_of_shards: 1,
    number_of_replicas: 0,
    refresh_interval: '1s'
  }
};

async function initIndex() {
  const exists = await client.indices.exists({ index: INDEX });
  if (exists) {
    console.log(`[ES] Index already exists: ${INDEX}`);
    return;
  }
  await client.indices.create({ index: INDEX, body: INDEX_MAPPING });
  console.log(`[ES] Created index: ${INDEX}`);
}

async function pingCluster() {
  try {
    await client.ping();
    return true;
  } catch (err) {
    return false;
  }
}

export { client, INDEX, initIndex, pingCluster };
