import {
  getConflicts,
  parseClientMessage,
  type Replica,
  type ServerMessage,
  type SyncRecord,
  type WorkOrder,
} from '@merklesync/core';
import type { WebSocket } from 'ws';
import type { AIMergeQueue } from './ai/service.js';
import { ChaosGate } from './chaos.js';

interface ClientSession {
  socket: WebSocket;
  nodeId: string;
  label: string;
  chaos: ChaosGate;
}

export class SyncHub {
  private readonly clients = new Map<WebSocket, ClientSession>();
  private readonly inspectors = new Set<WebSocket>();
  private aiQueue: AIMergeQueue | null = null;

  constructor(private readonly replica: Replica) {}

  setAIQueue(queue: AIMergeQueue): void {
    this.aiQueue = queue;
  }

  clientCount(): number {
    return this.clients.size;
  }

  getPeerLabels(): Record<string, string> {
    const out: Record<string, string> = { server: 'Sunucu' };
    for (const s of this.clients.values()) {
      if (s.nodeId) out[s.nodeId] = s.label;
    }
    return out;
  }

  attachClient(socket: WebSocket): void {
    const session: ClientSession = {
      socket,
      nodeId: '',
      label: '',
      chaos: new ChaosGate(),
    };
    this.clients.set(socket, session);

    socket.on('message', (raw) => {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(raw.toString());
      } catch {
        return;
      }
      const msg = parseClientMessage(parsedJson);
      if (!msg) return;

      session.chaos.dispatch(msg.t, () => {
        if (socket.readyState !== 1) return;
        this.handleMessage(session, msg);
      });
    });

    socket.on('close', () => {
      session.chaos.dispose();
      this.clients.delete(socket);
      this.broadcastPeers();
    });
  }

  attachInspector(socket: WebSocket): void {
    this.inspectors.add(socket);
    this.sendRaw(socket, this.buildInspectorMessage());

    socket.on('close', () => {
      this.inspectors.delete(socket);
    });
  }

  broadcastPush(records: SyncRecord[], exclude?: WebSocket): void {
    if (records.length === 0) return;
    const msg: ServerMessage = { t: 'push', records };
    for (const session of this.clients.values()) {
      if (session.socket === exclude) continue;
      this.sendThroughChaos(session, msg);
    }
  }

  broadcastReset(scenario: 'depo' | 'saha' | 'enerji'): void {
    const msg: ServerMessage = { t: 'demo.reset', scenario };
    for (const session of this.clients.values()) {
      this.sendRaw(session.socket, msg);
    }
    this.broadcastInspector();
  }

  broadcastInspector(): void {
    if (this.inspectors.size === 0) return;
    const msg = this.buildInspectorMessage();
    for (const ws of this.inspectors) {
      this.sendRaw(ws, msg);
    }
  }

  dispose(): void {
    for (const s of this.clients.values()) {
      s.chaos.dispose();
    }
    this.clients.clear();
    this.inspectors.clear();
  }

  private buildInspectorMessage(): ServerMessage {
    const all = this.replica.all();
    let conflicts = 0;
    for (const r of all) {
      if (getConflicts(r).length > 0) conflicts++;
    }
    return {
      t: 'inspector.tree',
      summary: this.replica.tree.summary(),
      recordCount: all.length,
      conflicts,
    };
  }

  private broadcastPeers(): void {
    const msg: ServerMessage = { t: 'peers', peers: this.getPeerLabels() };
    for (const session of this.clients.values()) {
      this.sendRaw(session.socket, msg);
    }
  }

  private sendThroughChaos(session: ClientSession, msg: ServerMessage): void {
    session.chaos.dispatch(msg.t, () => {
      this.sendRaw(session.socket, msg);
    });
  }

  private sendRaw(socket: WebSocket, msg: ServerMessage): void {
    if (socket.readyState === 1) {
      socket.send(JSON.stringify(msg));
    }
  }

  private processIncomingRecords(records: SyncRecord[], sender: WebSocket): SyncRecord[] {
    const changed = this.replica.mergeRemote(records);
    if (changed.length > 0) {
      this.broadcastPush(changed, sender);
      this.broadcastInspector();
      for (const rec of changed) {
        if (rec.type === 'workOrder' && getConflicts(rec).length > 0) {
          void this.aiQueue?.enqueue(rec as WorkOrder);
        }
      }
    }
    return changed;
  }

  private handleMessage(session: ClientSession, msg: ReturnType<typeof parseClientMessage>): void {
    if (!msg) return;

    switch (msg.t) {
      case 'hello':
        session.nodeId = msg.nodeId;
        session.label = msg.label;
        this.broadcastPeers();
        break;

      case 'chaos.set':
        session.chaos.set({ latencyMs: msg.latencyMs, dropRate: msg.dropRate });
        break;

      case 'push':
        this.processIncomingRecords(msg.records, session.socket);
        break;

      case 'sync.root': {
        const root = this.replica.tree.root();
        this.sendThroughChaos(session, {
          t: 'sync.root.res',
          rid: msg.rid,
          root,
          match: root === msg.root,
        });
        break;
      }

      case 'sync.nodes': {
        const nodes: Record<string, Array<string | null>> = {};
        for (const path of msg.paths) {
          try {
            nodes[path] = this.replica.tree.children(path);
          } catch {
            // ignore invalid path
          }
        }
        this.sendThroughChaos(session, { t: 'sync.nodes.res', rid: msg.rid, nodes });
        break;
      }

      case 'sync.leaves': {
        const leaves: Record<string, ReturnType<Replica['tree']['leaves']>> = {};
        for (const bucket of msg.buckets) {
          leaves[bucket] = this.replica.tree.leaves(bucket);
        }
        this.sendThroughChaos(session, { t: 'sync.leaves.res', rid: msg.rid, leaves });
        break;
      }

      case 'sync.records': {
        this.processIncomingRecords(msg.records, session.socket);
        const ids = new Set<string>(msg.want);
        for (const r of msg.records) {
          ids.add(r.id);
        }
        const responseRecords: SyncRecord[] = [];
        for (const id of ids) {
          const rec = this.replica.get(id);
          if (rec) responseRecords.push(rec);
        }
        this.sendThroughChaos(session, {
          t: 'sync.records.res',
          rid: msg.rid,
          records: responseRecords,
        });
        break;
      }
    }
  }
}
