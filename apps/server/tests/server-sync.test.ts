import {
  HEX_DIGITS,
  Replica,
  parseServerMessage,
  pnValue,
  type ClientMessage,
  type InventoryItem,
  type ServerMessage,
  type WorkOrder,
} from '@merklesync/core';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { buildApp } from '../src/app.js';

interface TestClient {
  ws: WebSocket;
  replica: Replica;
  send: (msg: ClientMessage) => void;
  close: () => Promise<void>;
  waitFor: <T extends ServerMessage['t']>(
    type: T,
    predicate?: (m: Extract<ServerMessage, { t: T }>) => boolean,
    timeoutMs?: number,
  ) => Promise<Extract<ServerMessage, { t: T }>>;
}

async function connectClient(
  baseUrl: string,
  nodeId: string,
  label: string,
  existingReplica?: Replica,
): Promise<TestClient> {
  const wsUrl = baseUrl.replace(/^http/, 'ws') + '/ws';
  const ws = new WebSocket(wsUrl);
  const replica = existingReplica ?? new Replica(nodeId, () => Date.now());
  const queue: ServerMessage[] = [];
  const waiters: Array<(m: ServerMessage) => boolean> = [];

  ws.on('message', (data) => {
    const parsed = parseServerMessage(JSON.parse(data.toString()));
    if (!parsed) return;
    if (parsed.t === 'push') {
      replica.mergeRemote(parsed.records);
    }
    for (let i = 0; i < waiters.length; i++) {
      if (waiters[i]!(parsed)) {
        waiters.splice(i, 1);
        return;
      }
    }
    queue.push(parsed);
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });

  const send = (msg: ClientMessage) => {
    ws.send(JSON.stringify(msg));
  };

  const waitFor: TestClient['waitFor'] = (type, predicate, timeoutMs = 4000) => {
    const idx = queue.findIndex(
      (m) => m.t === type && (!predicate || predicate(m as Extract<ServerMessage, { t: typeof type }>)),
    );
    if (idx !== -1) {
      return Promise.resolve(queue.splice(idx, 1)[0] as Extract<ServerMessage, { t: typeof type }>);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const wIdx = waiters.indexOf(check);
        if (wIdx !== -1) waiters.splice(wIdx, 1);
        reject(new Error(`Timeout waiting for ${type}`));
      }, timeoutMs);

      const check = (m: ServerMessage) => {
        if (m.t === type && (!predicate || predicate(m as Extract<ServerMessage, { t: typeof type }>))) {
          clearTimeout(timer);
          resolve(m as Extract<ServerMessage, { t: typeof type }>);
          return true;
        }
        return false;
      };
      waiters.push(check);
    });
  };

  send({ t: 'hello', nodeId, label });
  await waitFor('peers');

  return {
    ws,
    replica,
    send,
    waitFor,
    close: () =>
      new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) return resolve();
        ws.once('close', () => resolve());
        ws.close();
      }),
  };
}

let reqSeq = 0;
async function rpcWithRetry<T extends Extract<ServerMessage, { rid: string }>['t']>(
  client: TestClient,
  build: (rid: string) => ClientMessage,
  resType: T,
  timeoutMs: number,
  maxRetries = 10,
): Promise<Extract<ServerMessage, { t: T }>> {
  let lastErr: unknown;
  for (let i = 0; i < maxRetries; i++) {
    const rid = `r-${++reqSeq}`;
    client.send(build(rid));
    try {
      return await client.waitFor(resType, (m) => 'rid' in m && m.rid === rid, timeoutMs);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function runAntiEntropy(
  client: TestClient,
  timeoutMs = 2500,
): Promise<{ transferredRecords: number; rounds: number }> {
  let rounds = 0;

  rounds++;
  const rootRes = await rpcWithRetry(
    client,
    (rid) => ({ t: 'sync.root', rid, root: client.replica.tree.root() }),
    'sync.root.res',
    timeoutMs,
  );
  if (rootRes.match) {
    return { transferredRecords: 0, rounds };
  }

  rounds++;
  const l1Res = await rpcWithRetry(
    client,
    (rid) => ({ t: 'sync.nodes', rid, paths: [''] }),
    'sync.nodes.res',
    timeoutMs,
  );
  const localL1 = client.replica.tree.children('');
  const remoteL1 = l1Res.nodes[''] ?? [];
  const diffL1Paths: string[] = [];
  for (let i = 0; i < 16; i++) {
    if (localL1[i] !== remoteL1[i]) diffL1Paths.push(HEX_DIGITS[i]!);
  }

  const diffBuckets: string[] = [];
  if (diffL1Paths.length > 0) {
    rounds++;
    const l2Res = await rpcWithRetry(
      client,
      (rid) => ({ t: 'sync.nodes', rid, paths: diffL1Paths }),
      'sync.nodes.res',
      timeoutMs,
    );
    for (const p of diffL1Paths) {
      const localB = client.replica.tree.children(p);
      const remoteB = l2Res.nodes[p] ?? [];
      for (let j = 0; j < 16; j++) {
        if (localB[j] !== remoteB[j]) diffBuckets.push(`${p}${HEX_DIGITS[j]!}`);
      }
    }
  }

  const pushIds: string[] = [];
  const wantIds: string[] = [];
  if (diffBuckets.length > 0) {
    rounds++;
    const leafRes = await rpcWithRetry(
      client,
      (rid) => ({ t: 'sync.leaves', rid, buckets: diffBuckets }),
      'sync.leaves.res',
      timeoutMs,
    );
    for (const b of diffBuckets) {
      const localLeaves = new Map(client.replica.tree.leaves(b).map((l) => [l.id, l.hash]));
      const remoteLeaves = new Map((leafRes.leaves[b] ?? []).map((l) => [l.id, l.hash]));
      for (const [id, hash] of localLeaves) {
        if (remoteLeaves.get(id) !== hash) pushIds.push(id);
        if (remoteLeaves.has(id) && remoteLeaves.get(id) !== hash) wantIds.push(id);
      }
      for (const id of remoteLeaves.keys()) {
        if (!localLeaves.has(id)) wantIds.push(id);
      }
    }
  }

  const recordsToSend = pushIds
    .map((id) => client.replica.get(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r));
  rounds++;
  const recRes = await rpcWithRetry(
    client,
    (rid) => ({ t: 'sync.records', rid, records: recordsToSend, want: wantIds }),
    'sync.records.res',
    timeoutMs,
  );
  client.replica.mergeRemote(recRes.records);

  return {
    transferredRecords: recordsToSend.length + recRes.records.length,
    rounds,
  };
}

describe('Fastify Sync Server + HTTP API', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('serves /health, /api/demo/reset, and /api/ai/* endpoints with validation', async () => {
    const server = await buildApp({ initialScenario: 'saha' });
    cleanups.push(() => server.app.close());
    const baseUrl = await server.app.listen({ port: 0, host: '127.0.0.1' });

    const health = await fetch(`${baseUrl}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, records: 1_000, clients: 0 });

    const badReset = await fetch(`${baseUrl}/api/demo/reset`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: 'unknown' }),
    });
    expect(badReset.status).toBe(400);

    const reset = await fetch(`${baseUrl}/api/demo/reset`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: 'enerji' }),
    });
    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual({ ok: true, scenario: 'enerji', recordCount: 1_000 });

    const badMerge = await fetch(`${baseUrl}/api/ai/semantic-merge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ versions: [] }),
    });
    expect(badMerge.status).toBe(400);

    const merge = await fetch(`${baseUrl}/api/ai/semantic-merge`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workOrder: { title: 'Trafo bakımı', location: 'T-12' },
        versions: [
          { text: 'Ana vanada sızıntı var.', author: 'Teknisyen', wallTime: 1_765_000_100_000 },
          { text: 'Tedarikçi değişti.', author: 'Depo', wallTime: 1_765_000_200_000 },
        ],
      }),
    });
    expect(merge.status).toBe(200);
    const mergeBody = (await merge.json()) as { merged: string; mergedBy: string };
    expect(mergeBody.merged).toContain('Ana vanada sızıntı var.');
    expect(mergeBody.mergedBy).toBe('rule');

    const parse = await fetch(`${baseUrl}/api/ai/parse-voice-note`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        text: '3 nolu vanayı değiştirdim, 2 adet conta kullandım',
        workOrderId: 'wo:1042',
      }),
    });
    expect(parse.status).toBe(200);
    const parseBody = (await parse.json()) as { actions: Array<{ type: string; delta?: number }> };
    expect(parseBody.actions).toContainEqual({ type: 'inventory.adjust', sku: 'conta', delta: -2 });
  });

  it('converges split-screen demo flow via Merkle anti-entropy and single-writer AI merge', async () => {
    const server = await buildApp({ initialScenario: 'saha' });
    cleanups.push(() => server.app.close());
    const baseUrl = await server.app.listen({ port: 0, host: '127.0.0.1' });

    // Connect inspector channel
    const inspectorWs = new WebSocket(baseUrl.replace(/^http/, 'ws') + '/ws/inspector');
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          if (inspectorWs.readyState === WebSocket.CLOSED) return resolve();
          inspectorWs.once('close', () => resolve());
          inspectorWs.close();
        }),
    );
    const inspectorFirst = await new Promise<ServerMessage>((resolve, reject) => {
      inspectorWs.once('message', (d) => {
        const msg = parseServerMessage(JSON.parse(d.toString()));
        if (msg) resolve(msg);
      });
      inspectorWs.once('error', reject);
    });
    expect(inspectorFirst.t).toBe('inspector.tree');
    if (inspectorFirst.t === 'inspector.tree') {
      expect(inspectorFirst.recordCount).toBe(1_000);
    }

    // Connect Tech and Depot and pull initial 1,000 records
    let tech = await connectClient(baseUrl, 'tech-1', 'Saha Teknisyeni');
    const depot = await connectClient(baseUrl, 'depot-1', 'Merkez Depo');
    cleanups.push(() => depot.close());

    await runAntiEntropy(tech);
    await runAntiEntropy(depot);
    expect(tech.replica.all()).toHaveLength(1_000);
    expect(depot.replica.all()).toHaveLength(1_000);

    // Tech goes offline, edits inv:conta (-2) and wo:1042 note
    await tech.close();
    tech.replica.apply({ type: 'inventory.adjust', sku: 'conta', delta: -2 });
    tech.replica.apply({
      type: 'workOrder.writeNote',
      id: 'wo:1042',
      text: 'Ana vanada sızıntı var, basınç düşüyor.',
    });

    // Depot stays online, edits inv:conta (+5) and wo:1042 note, pushes to server
    const invDepot = depot.replica.apply({ type: 'inventory.adjust', sku: 'conta', delta: 5 });
    const woDepot = depot.replica.apply({
      type: 'workOrder.writeNote',
      id: 'wo:1042',
      text: 'Conta tedarikçisi değişti, yarın sabah kontrol edilmeli.',
    });
    depot.send({ t: 'push', records: [invDepot, woDepot] });

    // Wait briefly for server merge
    await new Promise((r) => setTimeout(r, 50));

    // Tech reconnects and runs Merkle anti-entropy
    tech = await connectClient(baseUrl, 'tech-1', 'Saha Teknisyeni', tech.replica);
    cleanups.push(() => tech.close());

    const stats = await runAntiEntropy(tech);
    // Only the 2 changed records are exchanged in each direction (<= 4 total, out of 1,000!)
    expect(stats.transferredRecords).toBeLessThanOrEqual(4);

    // Both clients receive the server's AI/rule merged note broadcast
    await new Promise((r) => setTimeout(r, 150));

    // Depot runs quick anti-entropy / has push from server
    expect(pnValue((tech.replica.get('inv:conta') as InventoryItem).qty)).toBe(13);
    expect(pnValue((depot.replica.get('inv:conta') as InventoryItem).qty)).toBe(13);

    const woTech = tech.replica.get('wo:1042') as WorkOrder;
    const woDepotAfter = depot.replica.get('wo:1042') as WorkOrder;
    expect(woTech.notes.values).toHaveLength(1);
    expect(woDepotAfter.notes.values).toHaveLength(1);
    expect(woTech.notes.values[0]!.text).toBe(woDepotAfter.notes.values[0]!.text);
    expect(woTech.notes.values[0]!.mergedFrom).toHaveLength(2);
    expect(tech.replica.tree.root()).toBe(server.replica.tree.root());
    expect(depot.replica.tree.root()).toBe(server.replica.tree.root());
  });

  it('converges under 30% message drop rate and latency using anti-entropy retries', async () => {
    const server = await buildApp({ initialScenario: 'saha' });
    cleanups.push(() => server.app.close());
    const baseUrl = await server.app.listen({ port: 0, host: '127.0.0.1' });

    const client = await connectClient(baseUrl, 'chaos-1', 'Kırsal Ekip');
    cleanups.push(() => client.close());
    await runAntiEntropy(client);

    // Enable 30% drop + 15ms latency
    client.send({ t: 'chaos.set', latencyMs: 15, dropRate: 0.3 });
    client.replica.apply({ type: 'inventory.adjust', sku: 'conta', delta: -3 });

    let converged = false;
    for (let attempt = 0; attempt < 8 && !converged; attempt++) {
      try {
        await runAntiEntropy(client, 300);
        converged = client.replica.tree.root() === server.replica.tree.root();
      } catch {
        // dropped message timeout -> retry safely
      }
    }
    expect(converged).toBe(true);
    expect(pnValue((server.replica.get('inv:conta') as InventoryItem).qty)).toBe(7);
  });
});
