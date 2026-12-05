import {
  HEX_DIGITS,
  parseServerMessage,
  type ClientMessage,
  type ServerMessage,
  type SyncRecord,
} from '@merklesync/core';
import {
  computeBandwidthStats,
  utf8ByteLength,
  type ChaosSettings,
  type ReplicaStore,
} from '../replica/store.js';

const WS_OPEN = 1;
const WS_CONNECTING = 0;

export class SyncClient {
  private ws: WebSocket | null = null;
  private online = true;
  private disposed = false;
  private reqSeq = 0;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicTimer: ReturnType<typeof setTimeout> | null = null;
  private syncInFlight: Promise<void> | null = null;
  private hasInitialSync = false;

  private readonly pendingResponses = new Map<
    string,
    {
      resolve: (payload: { msg: ServerMessage; bytes: number }) => void;
      reject: (err: Error) => void;
    }
  >();

  constructor(
    private readonly store: ReplicaStore,
    private readonly wsUrl: string = defaultWsUrl('/ws'),
    private readonly createSocket: (url: string) => WebSocket = (url) => new WebSocket(url),
  ) {
    this.store.setPushHandler((records) => {
      if (this.online && this.ws?.readyState === WS_OPEN) {
        const bytes = this.send({ t: 'push', records });
        this.store.addLog({
          dir: '→',
          msg: 'push',
          detail: `${records.length} kayıt`,
          bytes,
        });
      }
    });
  }

  start(): void {
    this.disposed = false;
    if (this.store.getSnapshot().records.length > 0) {
      this.hasInitialSync = true;
    }
    if (this.online) {
      this.connect();
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.periodicTimer) {
      clearTimeout(this.periodicTimer);
      this.periodicTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.closeSocket();
  }

  setOnline(nextOnline: boolean): void {
    this.online = nextOnline;
    if (!nextOnline) {
      if (this.periodicTimer) {
        clearTimeout(this.periodicTimer);
        this.periodicTimer = null;
      }
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      this.rejectAllPending(new Error('Çevrimdışı'));
      this.closeSocket();
      this.store.setActiveNodes([]);
      this.store.setConnection(false, 'offline', null);
      return;
    }

    this.reconnectAttempts = 0;
    this.store.setConnection(true, 'connecting', null);
    this.connect();
  }

  private schedulePeriodic(): void {
    if (this.periodicTimer) {
      clearTimeout(this.periodicTimer);
      this.periodicTimer = null;
    }
    if (this.disposed || !this.online) return;
    this.periodicTimer = setTimeout(() => {
      this.periodicTimer = null;
      if (!this.online || this.disposed || this.ws?.readyState !== WS_OPEN) return;
      const snap = this.store.getSnapshot();
      const quiet = snap.pendingIds.length === 0 && snap.connectionState === 'synced';
      void this.syncNow({ quiet });
    }, 5_000);
  }

  setChaos(chaos: ChaosSettings): void {
    this.store.setChaos(chaos);
    if (this.online && this.ws?.readyState === WS_OPEN) {
      this.send({ t: 'chaos.set', latencyMs: chaos.latencyMs, dropRate: chaos.dropRate });
    }
  }

  private closeSocket(): void {
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.onmessage = null;
      if (this.ws.readyState === WS_OPEN || this.ws.readyState === WS_CONNECTING) {
        this.ws.close();
      }
      this.ws = null;
    }
  }

  private connect(): void {
    if (this.disposed || !this.online) return;
    this.closeSocket();

    const ws = this.createSocket(this.wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      if (!this.online || this.disposed) {
        ws.close();
        return;
      }
      this.reconnectAttempts = 0;
      const snap = this.store.getSnapshot();
      this.send({ t: 'hello', nodeId: this.store.nodeId, label: this.store.label });
      this.send({ t: 'chaos.set', ...snap.chaos });
      void this.syncNow();
    };

    ws.onmessage = (evt) => {
      const rawText = typeof evt.data === 'string' ? evt.data : '';
      let json: unknown;
      try {
        json = JSON.parse(rawText);
      } catch {
        return;
      }
      const msg = parseServerMessage(json);
      if (!msg) return;
      const bytes = utf8ByteLength(rawText);

      if (msg.t === 'peers') {
        this.store.setPeers(msg.peers);
        return;
      }

      if (msg.t === 'demo.reset') {
        this.hasInitialSync = false;
        void this.store.resetLocal().then(() => this.syncNow());
        return;
      }

      if (msg.t === 'push') {
        void this.store.mergeRemote(msg.records);
        const hasAi = msg.records.some(
          (r) => r.type === 'workOrder' && r.notes.values.some((v) => v.mergedBy === 'ai'),
        );
        this.store.addLog({
          dir: '←',
          msg: 'push',
          detail: hasAi ? `${msg.records.length} kayıt (✦ AI)` : `${msg.records.length} kayıt`,
          bytes,
          tone: hasAi ? 'ok' : 'normal',
        });
        return;
      }

      if ('rid' in msg) {
        const waiter = this.pendingResponses.get(msg.rid);
        if (waiter) {
          this.pendingResponses.delete(msg.rid);
          waiter.resolve({ msg, bytes });
        }
      }
    };

    ws.onclose = () => {
      this.rejectAllPending(new Error('Bağlantı kapandı'));
      if (!this.online || this.disposed) return;
      this.store.setActiveNodes([]);
      this.store.setConnection(true, 'unreachable', null);
      const delay = Math.min(10_000, 400 * 2 ** this.reconnectAttempts);
      this.reconnectAttempts++;
      this.reconnectTimer = setTimeout(() => this.connect(), delay);
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  }

  private rejectAllPending(err: Error): void {
    for (const waiter of this.pendingResponses.values()) {
      waiter.reject(err);
    }
    this.pendingResponses.clear();
  }

  private send(msg: ClientMessage): number {
    if (!this.ws || this.ws.readyState !== WS_OPEN) {
      throw new Error('Socket not open');
    }
    const serialized = JSON.stringify(msg);
    this.ws.send(serialized);
    return utf8ByteLength(serialized);
  }

  private async requestWithRetry<T extends ServerMessage['t']>(
    buildMsg: (rid: string) => ClientMessage,
    expectedType: T,
    timeoutMs: number,
    quiet = false,
  ): Promise<{ msg: Extract<ServerMessage, { t: T }>; sentBytes: number; recvBytes: number }> {
    const maxAttempts = 6;
    let lastErr: Error = new Error(`Timeout waiting for ${expectedType}`);
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (!this.online || this.disposed || this.ws?.readyState !== WS_OPEN) {
        throw lastErr;
      }
      try {
        return await this.request(buildMsg, expectedType, timeoutMs);
      } catch (err) {
        lastErr = err instanceof Error ? err : lastErr;
        if (!this.online || this.disposed) throw lastErr;
        if (!quiet) {
          this.store.addLog({
            dir: '⟳',
            msg: 'yeniden deneme',
            detail: `${expectedType} (${attempt + 1}/${maxAttempts})`,
            tone: 'warn',
          });
        }
        if (attempt + 1 < maxAttempts) {
          await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
        }
      }
    }
    throw lastErr;
  }

  private request<T extends ServerMessage['t']>(
    buildMsg: (rid: string) => ClientMessage,
    expectedType: T,
    timeoutMs: number,
  ): Promise<{ msg: Extract<ServerMessage, { t: T }>; sentBytes: number; recvBytes: number }> {
    const rid = `${this.store.nodeId}-${++this.reqSeq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingResponses.delete(rid);
        reject(new Error(`Timeout waiting for ${expectedType}`));
      }, timeoutMs);

      this.pendingResponses.set(rid, {
        resolve: ({ msg, bytes }) => {
          clearTimeout(timer);
          if (msg.t !== expectedType) {
            reject(new Error(`Unexpected response ${msg.t}`));
            return;
          }
          resolve({
            msg: msg as Extract<ServerMessage, { t: T }>,
            sentBytes,
            recvBytes: bytes,
          });
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });

      let sentBytes = 0;
      try {
        sentBytes = this.send(buildMsg(rid));
      } catch (err) {
        clearTimeout(timer);
        this.pendingResponses.delete(rid);
        reject(err instanceof Error ? err : new Error('Send failed'));
      }
    });
  }

  syncNow(opts?: { quiet?: boolean }): Promise<void> {
    if (this.syncInFlight) return this.syncInFlight;
    if (!this.online || this.ws?.readyState !== WS_OPEN) return Promise.resolve();

    const quiet = opts?.quiet ?? false;
    const task = this.runAntiEntropyWithRetry(quiet).finally(() => {
      if (this.syncInFlight === task) {
        this.syncInFlight = null;
      }
      this.schedulePeriodic();
    });
    this.syncInFlight = task;
    return task;
  }

  private async runAntiEntropyWithRetry(quiet: boolean): Promise<void> {
    try {
      await this.runAntiEntropyOnce(quiet);
    } catch {
      if (!this.online || this.disposed) return;
      this.store.setActiveNodes([]);
      if (!quiet) {
        this.store.setConnection(true, 'unreachable', null);
      }
    }
  }

  private async runAntiEntropyOnce(quiet: boolean): Promise<void> {
    const start = performance.now();
    const replica = this.store.getReplica();
    const latency = this.store.getSnapshot().chaos.latencyMs;
    const timeoutMs = 2_000 + 2 * latency;

    let hashBytes = 0;
    let recordBytes = 0;
    let rounds = 0;

    if (!quiet) {
      this.store.setConnection(true, 'syncing', '1/5');
    }
    const localRoot = replica.tree.root();
    rounds++;
    const rootCall = await this.requestWithRetry(
      (rid) => ({ t: 'sync.root', rid, root: localRoot }),
      'sync.root.res',
      timeoutMs,
      quiet,
    );
    hashBytes += rootCall.sentBytes + rootCall.recvBytes;

    if (rootCall.msg.match) {
      if (!quiet) {
        this.store.addLog({
          dir: '→',
          msg: 'sync.root',
          detail: `${localRoot.slice(0, 4)}…`,
          bytes: rootCall.sentBytes,
        });
        this.store.addLog({
          dir: '←',
          msg: 'sync.root.res',
          detail: '=',
          bytes: rootCall.recvBytes,
          tone: 'ok',
        });
        await this.store.markSynced();
        this.store.setConnection(true, 'synced', null);
      }
      this.store.setActiveNodes([]);
      return;
    }

    this.store.addLog({
      dir: '→',
      msg: 'sync.root',
      detail: `${localRoot.slice(0, 4)}…`,
      bytes: rootCall.sentBytes,
    });
    this.store.addLog({
      dir: '←',
      msg: 'sync.root.res',
      detail: '≠',
      bytes: rootCall.recvBytes,
      tone: 'warn',
    });

    // Round 2: level-1
    this.store.setConnection(true, 'syncing', '2/5');
    rounds++;
    const l1Call = await this.requestWithRetry(
      (rid) => ({ t: 'sync.nodes', rid, paths: [''] }),
      'sync.nodes.res',
      timeoutMs,
    );
    hashBytes += l1Call.sentBytes + l1Call.recvBytes;
    this.store.addLog({
      dir: '←',
      msg: 'sync.nodes.res',
      detail: '16 seviye-1 hash',
      bytes: l1Call.recvBytes,
    });

    const localL1 = replica.tree.children('');
    const remoteL1 = l1Call.msg.nodes[''] ?? [];
    const diffL1: string[] = [];
    for (let i = 0; i < 16; i++) {
      if (localL1[i] !== remoteL1[i]) diffL1.push(HEX_DIGITS[i]!);
    }
    this.store.setActiveNodes(diffL1);

    // Round 3: level-2 buckets
    const diffBuckets: string[] = [];
    if (diffL1.length > 0) {
      this.store.setConnection(true, 'syncing', '3/5');
      rounds++;
      const l2Call = await this.requestWithRetry(
        (rid) => ({ t: 'sync.nodes', rid, paths: diffL1 }),
        'sync.nodes.res',
        timeoutMs,
      );
      hashBytes += l2Call.sentBytes + l2Call.recvBytes;
      this.store.addLog({
        dir: '→',
        msg: 'sync.nodes',
        detail: `[${diffL1.join(',')}]`,
        bytes: l2Call.sentBytes,
      });

      for (const p of diffL1) {
        const localB = replica.tree.children(p);
        const remoteB = l2Call.msg.nodes[p] ?? [];
        for (let j = 0; j < 16; j++) {
          if (localB[j] !== remoteB[j]) diffBuckets.push(`${p}${HEX_DIGITS[j]!}`);
        }
      }
    }

    // Round 4: leaves
    const pushIds: string[] = [];
    const wantIds: string[] = [];
    if (diffBuckets.length > 0) {
      this.store.setConnection(true, 'syncing', '4/5');
      rounds++;
      const leavesCall = await this.requestWithRetry(
        (rid) => ({ t: 'sync.leaves', rid, buckets: diffBuckets }),
        'sync.leaves.res',
        timeoutMs,
      );
      hashBytes += leavesCall.sentBytes + leavesCall.recvBytes;
      this.store.addLog({
        dir: '←',
        msg: 'sync.leaves.res',
        detail: `${diffBuckets.length} bucket`,
        bytes: leavesCall.recvBytes,
      });

      for (const b of diffBuckets) {
        const localLeaves = new Map(replica.tree.leaves(b).map((l) => [l.id, l.hash]));
        const remoteLeaves = new Map((leavesCall.msg.leaves[b] ?? []).map((l) => [l.id, l.hash]));
        for (const [id, hash] of localLeaves) {
          if (remoteLeaves.get(id) !== hash) {
            pushIds.push(id);
            if (remoteLeaves.has(id)) wantIds.push(id);
          }
        }
        for (const id of remoteLeaves.keys()) {
          if (!localLeaves.has(id)) wantIds.push(id);
        }
      }
    }

    // Round 5: exchange differing records
    this.store.setConnection(true, 'syncing', '5/5');
    rounds++;
    const recordsToSend: SyncRecord[] = pushIds
      .map((id) => replica.get(id))
      .filter((r): r is SyncRecord => Boolean(r));

    const recCall = await this.requestWithRetry(
      (rid) => ({ t: 'sync.records', rid, records: recordsToSend, want: wantIds }),
      'sync.records.res',
      timeoutMs,
    );
    recordBytes += recCall.sentBytes + recCall.recvBytes;
    const mergedChanged = await this.store.mergeRemote(recCall.msg.records);
    await this.store.markSynced();

    const durationMs = Math.max(1, Math.round(performance.now() - start));
    const totalDeltaBytes = hashBytes + recordBytes;
    const isInitialPull = !this.hasInitialSync;
    this.hasInitialSync = true;

    const fullBytes = this.store.fullSyncByteSize();
    const metrics = isInitialPull
      ? null
      : computeBandwidthStats(fullBytes, hashBytes, recordBytes, rounds, durationMs, this.store.label);

    this.store.addLog({
      dir: '✓',
      msg: 'Yakınsadı',
      detail: `${recordsToSend.length} gönderildi · ${mergedChanged.length} birleşti`,
      bytes: totalDeltaBytes,
      tone: 'ok',
    });

    this.store.setActiveNodes([]);
    this.store.setConnection(true, 'synced', null);
    this.store.recordSyncSuccess(metrics, durationMs, totalDeltaBytes);
  }
}

export function defaultWsUrl(path: string): string {
  if (typeof window === 'undefined') return `ws://localhost:3001${path}`;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${path}`;
}
