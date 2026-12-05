import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IdbAdapter } from '../src/replica/idbAdapter.js';
import { ReplicaStore } from '../src/replica/store.js';
import { SyncClient } from '../src/transport/syncClient.js';

class MockWebSocket {
  static readonly OPEN = 1;
  static readonly CONNECTING = 0;
  static readonly CLOSED = 3;

  readyState = MockWebSocket.OPEN;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((evt: { data: string }) => void) | null = null;
  sent: Array<Record<string, unknown>> = [];

  constructor(private readonly onSend?: (msg: Record<string, unknown>, ws: MockWebSocket) => void) {}

  send(raw: string): void {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    this.sent.push(parsed);
    this.onSend?.(parsed, this);
  }

  emitMessage(msg: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }

  close(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }
}

describe('SyncClient anti-entropy scheduling & quiet heartbeat', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not spam syncLogs or flash syncing state on quiet matching heartbeats', async () => {
    const store = new ReplicaStore('q-1', 'Teknisyen', new IdbAdapter('q-1'));
    await store.init();
    await store.applyMutation({
      type: 'inventory.create',
      sku: 'conta',
      name: 'Conta',
      unit: 'adet',
      initialQty: 10,
    });

    let socket!: MockWebSocket;
    const client = new SyncClient(store, 'ws://mock/ws', () => {
      socket = new MockWebSocket((msg, ws) => {
        if (msg.t === 'sync.root') {
          queueMicrotask(() => {
            ws.emitMessage({ t: 'sync.root.res', rid: msg.rid, root: msg.root, match: true });
          });
        }
      });
      return socket as unknown as WebSocket;
    });

    client.start();
    socket.onopen?.();
    await client.syncNow({ quiet: false });

    const logsAfterReconnect = store.getSnapshot().syncLogs.length;
    expect(store.getSnapshot().connectionState).toBe('synced');

    // Quiet background check when already matched adds zero logs and keeps synced
    await client.syncNow({ quiet: true });
    expect(store.getSnapshot().syncLogs.length).toBe(logsAfterReconnect);
    expect(store.getSnapshot().connectionState).toBe('synced');

    client.dispose();
  });

  it('switches to active logging & convergence when quiet heartbeat detects divergence', async () => {
    const store = new ReplicaStore('q-2', 'Teknisyen', new IdbAdapter('q-2'));
    await store.init();
    await store.applyMutation({
      type: 'inventory.create',
      sku: 'conta',
      name: 'Conta',
      unit: 'adet',
      initialQty: 10,
    });

    let socket!: MockWebSocket;
    const client = new SyncClient(store, 'ws://mock/ws', () => {
      socket = new MockWebSocket((msg, ws) => {
        queueMicrotask(() => {
          if (msg.t === 'sync.root') {
            ws.emitMessage({ t: 'sync.root.res', rid: msg.rid, root: 'remote', match: false });
          } else if (msg.t === 'sync.nodes') {
            const nodes: Record<string, Array<string | null>> = {};
            for (const p of msg.paths as string[]) {
              nodes[p] = Array(16).fill(null);
            }
            ws.emitMessage({ t: 'sync.nodes.res', rid: msg.rid, nodes });
          } else if (msg.t === 'sync.leaves') {
            ws.emitMessage({ t: 'sync.leaves.res', rid: msg.rid, leaves: {} });
          } else if (msg.t === 'sync.records') {
            ws.emitMessage({ t: 'sync.records.res', rid: msg.rid, records: [] });
          }
        });
      });
      return socket as unknown as WebSocket;
    });

    client.start();
    socket.onopen?.();
    await client.syncNow({ quiet: true });

    const msgs = store.getSnapshot().syncLogs.map((l) => l.msg);
    expect(msgs).toContain('sync.root.res');
    expect(msgs).toContain('Yakınsadı');
    client.dispose();
  });

  it('waits 5s after slow sync finishes instead of firing overlapping interval checks', async () => {
    const store = new ReplicaStore('q-3', 'Teknisyen', new IdbAdapter('q-3'));
    await store.init();
    await store.applyMutation({
      type: 'inventory.create',
      sku: 'conta',
      name: 'Conta',
      unit: 'adet',
      initialQty: 10,
    });

    vi.useFakeTimers();

    let rootRequests = 0;
    let socket!: MockWebSocket;
    const client = new SyncClient(store, 'ws://mock/ws', () => {
      socket = new MockWebSocket((msg, ws) => {
        if (msg.t === 'sync.root') {
          rootRequests++;
          // Simulate slow 7s response (e.g. Kırsal 2G + retry)
          setTimeout(() => {
            ws.emitMessage({ t: 'sync.root.res', rid: msg.rid, root: msg.root, match: true });
          }, 7_000);
        }
      });
      return socket as unknown as WebSocket;
    });

    client.setChaos({ latencyMs: 3_000, dropRate: 0 });
    client.start();
    socket.onopen?.();
    expect(rootRequests).toBe(1);

    // At t = 5,500ms (past old 5s interval!), first sync is still running -> NO second request
    await vi.advanceTimersByTimeAsync(5_500);
    expect(rootRequests).toBe(1);

    // Finish the slow sync at t = 7,000ms
    await vi.advanceTimersByTimeAsync(1_600);
    expect(rootRequests).toBe(1);

    // Next check shouldn't happen until 5,000ms after completion (~t = 12,000ms)
    await vi.advanceTimersByTimeAsync(4_000);
    expect(rootRequests).toBe(1);

    await vi.advanceTimersByTimeAsync(1_500);
    expect(rootRequests).toBe(2);

    client.dispose();
  });
});
