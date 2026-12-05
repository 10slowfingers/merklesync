import { useState, useSyncExternalStore } from 'react';
import {
  AlertCircle,
  Check,
  RefreshCw,
  Warehouse,
  Wifi,
  WifiOff,
  Wrench,
} from 'lucide-react';
import type { Mutation } from '@merklesync/core';
import type { ReplicaStore } from '../replica/store.js';
import type { SyncClient } from '../transport/syncClient.js';
import { InventoryList } from './InventoryList.js';
import { QuickFieldInput } from './QuickFieldInput.js';
import { WorkOrderCard } from './WorkOrderCard.js';

interface ReplicaPanelProps {
  store: ReplicaStore;
  client: SyncClient;
  icon: 'tech' | 'depot';
  hideInventory?: boolean;
  hideWorkOrders?: boolean;
}

export function ReplicaPanel({
  store,
  client,
  icon,
  hideInventory = false,
  hideWorkOrders = false,
}: ReplicaPanelProps) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [selectedWoId, setSelectedWoId] = useState('wo:1042');
  const catalog = store.getCatalog();

  async function applyMutations(actions: Mutation[]) {
    for (const action of actions) {
      await store.applyMutation(action);
    }
  }

  const topLineClass =
    snap.connectionState === 'synced'
      ? 'bg-synced'
      : snap.connectionState === 'syncing' || snap.connectionState === 'connecting'
        ? 'bg-primary animate-pulse'
        : 'bg-offline';

  const Icon = icon === 'tech' ? Wrench : Warehouse;

  const liveAnnouncement =
    snap.connectionState === 'offline'
      ? `${snap.label} çevrimdışı`
      : snap.lastSyncToast
        ? `${snap.label} senkronize edildi`
        : '';

  return (
    <section
      data-testid={`panel-${snap.nodeId}`}
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface"
    >
      <div className={`h-[3px] w-full shrink-0 transition-colors duration-200 ${topLineClass}`} />

      <div aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {/* Panel Header */}
      <div
        className={`shrink-0 border-b border-border px-5 py-3.5 transition-colors duration-200 ${
          !snap.online ? 'offline-stripes bg-offline/[0.03]' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex min-w-0 items-center gap-2 text-[17px] font-semibold tracking-tight text-text">
            <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{snap.label}</span>
          </h2>
          <span
            translate="no"
            className="font-mono-num shrink-0 rounded-md border border-border/70 bg-bg/50 px-1.5 py-0.5 text-[11px] text-text-muted"
          >
            {snap.nodeId}
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            {snap.connectionState === 'synced' && (
              <span className="inline-flex items-center gap-1.5 text-synced">
                <Wifi className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="font-mono-num">
                  {snap.lastSyncToast
                    ? `✓ Senkronize · ${(snap.lastSyncToast.deltaBytes / 1024).toFixed(1)} KB · ${snap.lastSyncToast.durationMs} ms`
                    : 'Çevrimiçi'}
                </span>
              </span>
            )}

            {(snap.connectionState === 'syncing' || snap.connectionState === 'connecting') && (
              <span className="inline-flex items-center gap-1.5 text-primary">
                <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                <span className="font-mono-num">
                  Senkronize ediliyor… {snap.syncProgress ?? ''}
                </span>
              </span>
            )}

            {snap.connectionState === 'offline' && (
              <span className="inline-flex items-center gap-1.5 text-offline">
                <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Çevrimdışı</span>
                {snap.pendingIds.length > 0 && (
                  <span className="font-mono-num">· {snap.pendingIds.length} bekleyen değişiklik</span>
                )}
              </span>
            )}

            {snap.connectionState === 'unreachable' && (
              <span className="inline-flex items-center gap-1.5 text-offline">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Sunucuya ulaşılamıyor — yerel çalışılıyor</span>
              </span>
            )}
          </div>

          {snap.online ? (
            <button
              type="button"
              onClick={() => client.setOnline(false)}
              disabled={snap.connectionState === 'syncing'}
              className="btn-press focus-ring rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-xs font-medium text-text hover:border-offline/60 disabled:opacity-40"
            >
              Çevrimdışı Ol
            </button>
          ) : (
            <button
              type="button"
              onClick={() => client.setOnline(true)}
              className="btn-press focus-ring inline-flex items-center gap-1.5 rounded-lg bg-offline px-3.5 py-1.5 text-xs font-semibold text-bg hover:brightness-110"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" /> Yeniden Bağlan
            </button>
          )}
        </div>

        {snap.error && (
          <div className="surface-enter mt-2 rounded-lg border border-diverged/50 bg-diverged/10 px-3 py-1.5 text-xs text-diverged">
            {snap.error}
          </div>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="overscroll-contain min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
        {!hideWorkOrders && (
          <QuickFieldInput
            workOrderId={selectedWoId}
            catalog={catalog}
            online={snap.online}
            onApply={applyMutations}
          />
        )}

        {!hideWorkOrders && (
          <WorkOrderCard
            workOrders={snap.workOrders}
            selectedId={selectedWoId}
            onSelectId={setSelectedWoId}
            pendingIds={snap.pendingIds}
            peers={snap.peers}
            selfNodeId={snap.nodeId}
            onSetStatus={async (id, status) => {
              await store.applyMutation({ type: 'workOrder.setStatus', id, status });
            }}
            onWriteNote={async (id, text, resolvedManual) => {
              await store.applyMutation({
                type: 'workOrder.writeNote',
                id,
                text,
                ...(resolvedManual ? { mergedBy: 'manual' as const } : {}),
              });
            }}
          />
        )}

        {!hideInventory && (
          <InventoryList
            items={snap.inventory}
            pendingIds={snap.pendingIds}
            recentDeltas={snap.recentDeltas}
            peers={snap.peers}
            selfNodeId={snap.nodeId}
            onAdjust={async (sku, delta) => {
              await store.applyMutation({ type: 'inventory.adjust', sku, delta });
            }}
          />
        )}
      </div>
    </section>
  );
}
