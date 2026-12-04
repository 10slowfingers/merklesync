import { parseServerMessage, type MerkleSummary } from '@merklesync/core';
import { defaultWsUrl } from './syncClient.js';

export interface InspectorSnapshot {
  connected: boolean;
  summary: MerkleSummary | null;
  recordCount: number;
  conflicts: number;
}

export class InspectorClient {
  private ws: WebSocket | null = null;
  private disposed = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<() => void>();
  private snapshot: InspectorSnapshot = {
    connected: false,
    summary: null,
    recordCount: 0,
    conflicts: 0,
  };

  constructor(private readonly wsUrl: string = defaultWsUrl('/ws/inspector')) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): InspectorSnapshot => this.snapshot;

  start(): void {
    this.disposed = false;
    this.connect();
  }

  dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }

  private connect(): void {
    if (this.disposed) return;
    const ws = new WebSocket(this.wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      this.snapshot = { ...this.snapshot, connected: true };
      this.emit();
    };

    ws.onmessage = (evt) => {
      if (typeof evt.data !== 'string') return;
      try {
        const msg = parseServerMessage(JSON.parse(evt.data));
        if (msg?.t === 'inspector.tree') {
          this.snapshot = {
            connected: true,
            summary: msg.summary,
            recordCount: msg.recordCount,
            conflicts: msg.conflicts,
          };
          this.emit();
        }
      } catch {
        // ignore malformed message
      }
    };

    ws.onclose = () => {
      this.snapshot = { ...this.snapshot, connected: false };
      this.emit();
      if (!this.disposed) {
        this.reconnectTimer = setTimeout(() => this.connect(), 2_000);
      }
    };
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }
}
