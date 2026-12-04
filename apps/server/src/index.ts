import { resolve } from 'node:path';
import { buildApp } from './app.js';
import { loadSnapshot, saveSnapshot } from './persistence.js';

const PORT = Number(process.env.PORT ?? 3001);
const DATA_PATH = resolve(process.env.DATA_PATH ?? 'data/server-state.json');

const snapshot = loadSnapshot(DATA_PATH);
const { app, replica } = await buildApp({
  initialScenario: 'saha',
  initialSnapshot: snapshot,
});

const persistTimer = setInterval(() => {
  try {
    saveSnapshot(DATA_PATH, replica);
  } catch {
    // non-fatal periodic snapshot error
  }
}, 5_000);

async function shutdown(): Promise<void> {
  clearInterval(persistTimer);
  try {
    saveSnapshot(DATA_PATH, replica);
  } catch {
    // ignore shutdown snapshot write failure
  }
  await app.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

await app.listen({ port: PORT, host: '0.0.0.0' });
console.log(`MerkleSync server listening on http://0.0.0.0:${PORT}`);
