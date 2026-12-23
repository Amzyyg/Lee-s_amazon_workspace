import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const SNAPSHOT_PATH = fileURLToPath(new URL('./uk-snapshot.json', import.meta.url));
const SCHEMA_VERSION = 1;

const REQUIRED_EVIDENCE = {
  category: ['marketTotals', 'priceBands', 'demand', 'rankedRows', 'variants', 'keywords', 'reviews'],
  product: ['marketTotals', 'rankedRows', 'details', 'variants', 'families', 'childOrders', 'keywords', 'reviews'],
};

export async function loadSnapshot() {
  const raw = await readFile(SNAPSHOT_PATH, 'utf8');
  const snapshot = JSON.parse(raw);
  if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new Error('Invalid snapshot: top level must be an object');
  }
  if (snapshot.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`Unsupported snapshot schemaVersion: ${JSON.stringify(snapshot.schemaVersion)}`);
  }
  for (const [scope, names] of Object.entries(REQUIRED_EVIDENCE)) {
    const group = snapshot[scope];
    if (group === null || typeof group !== 'object' || Array.isArray(group)) {
      throw new Error(`Missing scope: ${scope}`);
    }
    for (const name of names) {
      const set = group[name];
      if (set === null || typeof set !== 'object' || Array.isArray(set)) {
        throw new Error(`Missing evidence set: ${scope}.${name}`);
      }
      if (!Array.isArray(set.rows)) {
        throw new Error(`Evidence set has no rows array: ${scope}.${name}`);
      }
      if (!Array.isArray(set.sources) || !('windowStart' in set) || !('windowEnd' in set) || !('observedAt' in set)) {
        throw new Error(`Evidence set is incomplete: ${scope}.${name}`);
      }
      for (const row of set.rows) {
        if (!Number.isInteger(row.sourceIndex) || row.sourceIndex < 0 || row.sourceIndex >= set.sources.length) {
          throw new Error(`Invalid sourceIndex in ${scope}.${name}`);
        }
        if (!Number.isInteger(row.sourceRow) || row.sourceRow < 0) {
          throw new Error(`Invalid sourceRow in ${scope}.${name}`);
        }
        row.sourceFile = set.sources[row.sourceIndex];
      }
    }
  }
  return snapshot;
}
