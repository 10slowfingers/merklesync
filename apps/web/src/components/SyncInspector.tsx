import { useState, useSyncExternalStore } from 'react';
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react';
import { HEX_DIGITS, type MerkleSummary } from '@merklesync/core';
import type { ReplicaStore } from '../replica/store.js';
import type { InspectorClient } from '../transport/inspectorClient.js';
import type { SyncClient } from '../transport/syncClient.js';

const LOG_TIME_FORMATTER = new Intl.DateTimeFormat('tr-TR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

interface SyncInspectorProps {
  stores: Array<{ store: ReplicaStore; client: SyncClient }>;
  inspector: InspectorClient;
  collapsed: boolean;
  onToggleCollapse: () => void;
  showLogs: boolean;
  onToggleLogs: () => void;
}

function MerkleTreeMini({
  title,
  summary,
  reference,
  activeNodes,
  isServer = false,
  selectedCell,
  onSelectCell,
}: {
  title: string;
  summary: MerkleSummary | null;
  reference: MerkleSummary | null;
  activeNodes: string[];
  isServer?: boolean;
  selectedCell: string | null;
  onSelectCell: (digit: string) => void;
}) {
  const rootShort = summary ? summary.root.slice(0, 4) : '----';
  const rootDiverged = !isServer && summary && reference && summary.root !== reference.root;

  return (
    <div
      className={`min-w-[130px] flex-1 rounded-lg border px-2.5 py-2 transition-colors ${
        rootDiverged
          ? 'border-diverged/40 bg-diverged/[0.05]'
          : isServer
            ? 'border-border/80 bg-surface/80'
            : 'border-border/50 bg-surface/40'
      }`}
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="truncate font-medium text-text">{title}</span>
        <span
          translate="no"
          className={`font-mono-num inline-flex shrink-0 items-center gap-1 ${
            rootDiverged ? 'text-diverged' : isServer ? 'text-text-muted' : 'text-synced'
          }`}
        >
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
          {rootShort}
        </span>
      </div>

      <div className="mt-1.5 grid grid-cols-8 gap-1">
        {HEX_DIGITS.map((digit, idx) => {
          const h = summary?.level1[idx] ?? null;
          const refH = reference?.level1[idx] ?? null;
          const isActive = activeNodes.includes(digit);
          const isDiverged = !isServer && reference !== null && h !== refH;
          const isEmpty = h === null && !isDiverged;
          const isSelected = selectedCell === digit;

          let cellClass = 'border border-dashed border-border/70 bg-transparent';
          if (isActive) {
            cellClass = 'bg-primary ring-1 ring-primary';
          } else if (isDiverged) {
            cellClass = 'bg-diverged animate-merkle-pulse';
          } else if (!isEmpty) {
            cellClass = isServer ? 'bg-slate-500/50' : 'bg-synced/45';
          }

          return (
            <button
              key={digit}
              type="button"
              onClick={() => onSelectCell(digit)}
              aria-label={`${title} düğüm ${digit}, ${
                isDiverged ? 'sunucuyla farklı' : isEmpty ? 'boş' : 'eşleşiyor'
              }`}
              title={`Düğüm ${digit}: ${h ? h.slice(0, 8) : 'boş'}`}
              className={`btn-press focus-ring h-3.5 w-full rounded-[3px] transition-colors ${cellClass} ${
                isSelected ? 'ring-2 ring-text' : ''
              }`}
            />
          );
        })}
      </div>
    </div>
  );
}

export function SyncInspector({
  stores,
  inspector,
  collapsed,
  onToggleCollapse,
  showLogs,
  onToggleLogs,
}: SyncInspectorProps) {
  const inspectorSnap = useSyncExternalStore(inspector.subscribe, inspector.getSnapshot);
  const firstEntry = stores[0];
  const secondEntry = stores[1];
  const snap0 = useSyncExternalStore(
    firstEntry ? firstEntry.store.subscribe : () => () => {},
    firstEntry ? firstEntry.store.getSnapshot : () => null,
  );
  const snap1 = useSyncExternalStore(
    secondEntry ? secondEntry.store.subscribe : () => () => {},
    secondEntry ? secondEntry.store.getSnapshot : () => null,
  );
  const snaps = [snap0, snap1].filter((s): s is NonNullable<typeof s> => s !== null);
  const [selectedDigit, setSelectedDigit] = useState<string | null>(null);
  const [selectedBucket, setSelectedBucket] = useState<string | null>(null);

  const latestMetrics = snaps
    .map((s) => s.lastSyncStats)
    .filter((m): m is NonNullable<typeof m> => m !== null)
    .sort((a, b) => b.timestamp - a.timestamp)[0];

  const primaryStore = stores[0]?.store;
  const primarySnap = snaps[0];
  const allLogs = snaps
    .flatMap((s) => s.syncLogs.map((l) => ({ ...l, node: s.label })))
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-40);

  const deltaRatio = latestMetrics
    ? Math.max(
        0.015,
        Math.min(1, latestMetrics.deltaBytes / Math.max(1, latestMetrics.fullSyncBytes)),
      )
    : 0;

  return (
    <section className="shrink-0 border-t border-border bg-chrome">
      {/* Header / Collapsed summary */}
      <div className="flex h-10 items-center justify-between px-4 text-xs">
        <div className="flex min-w-0 items-center gap-4">
          <span className="shrink-0 font-semibold uppercase tracking-wide text-text-muted">
            Sync Inspector
          </span>
          {collapsed && (
            <div className="font-mono-num hidden items-center gap-3 text-text-muted sm:flex">
              {snaps.map((s) => (
                <span key={s.nodeId}>
                  {s.label}:{' '}
                  <span translate="no" className="text-text">
                    {s.rootHash.slice(0, 4)}
                  </span>
                </span>
              ))}
              {inspectorSnap.summary && (
                <span>
                  Sunucu:{' '}
                  <span translate="no" className="text-text">
                    {inspectorSnap.summary.root.slice(0, 4)}
                  </span>
                </span>
              )}
              {latestMetrics && (
                <span className="text-synced">
                  %{latestMetrics.savingsPct.toFixed(1)} daha az veri
                </span>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleCollapse}
          className="btn-press focus-ring inline-flex items-center gap-1 rounded-md px-2 py-1 text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
        >
          {collapsed ? (
            <>
              Genişlet <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            </>
          ) : (
            <>
              Daralt <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </>
          )}
        </button>
      </div>

      {!collapsed && (
        <div className="overscroll-contain grid max-h-[300px] grid-cols-1 gap-4 overflow-y-auto border-t border-border p-4 lg:grid-cols-12">
          {/* Merkle Trees (5 cols) */}
          <div className="rounded-xl border border-border bg-bg/55 p-3 lg:col-span-5">
            <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-wide text-text-muted">
              <span>Merkle Ağaçları</span>
              <span className="font-mono-num">{inspectorSnap.recordCount} kayıt</span>
            </div>

            <div className="flex flex-wrap items-stretch gap-2.5">
              {snaps[0] && (
                <MerkleTreeMini
                  title={snaps[0].label}
                  summary={snaps[0].merkleSummary}
                  reference={inspectorSnap.summary}
                  activeNodes={snaps[0].activeNodes}
                  selectedCell={selectedDigit}
                  onSelectCell={(d) => {
                    setSelectedDigit(selectedDigit === d ? null : d);
                    setSelectedBucket(null);
                  }}
                />
              )}

              <MerkleTreeMini
                title="Sunucu"
                summary={inspectorSnap.summary}
                reference={inspectorSnap.summary}
                activeNodes={[]}
                isServer
                selectedCell={selectedDigit}
                onSelectCell={(d) => {
                  setSelectedDigit(selectedDigit === d ? null : d);
                  setSelectedBucket(null);
                }}
              />

              {snaps[1] && (
                <MerkleTreeMini
                  title={snaps[1].label}
                  summary={snaps[1].merkleSummary}
                  reference={inspectorSnap.summary}
                  activeNodes={snaps[1].activeNodes}
                  selectedCell={selectedDigit}
                  onSelectCell={(d) => {
                    setSelectedDigit(selectedDigit === d ? null : d);
                    setSelectedBucket(null);
                  }}
                />
              )}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[10px] text-text-muted">
              <span className="inline-flex items-center gap-1">
                <span aria-hidden="true" className="h-2 w-2 rounded-[2px] bg-synced/55" />
                Eşleşiyor
              </span>
              <span className="inline-flex items-center gap-1">
                <span aria-hidden="true" className="h-2 w-2 rounded-[2px] bg-diverged" />
                Farklı
              </span>
              <span className="inline-flex items-center gap-1">
                <span aria-hidden="true" className="h-2 w-2 rounded-[2px] bg-primary" />
                Aktif
              </span>
              <span className="inline-flex items-center gap-1">
                <span aria-hidden="true" className="h-2 w-2 rounded-[2px] border border-dashed border-border" />
                Boş
              </span>
            </div>

            {selectedDigit && primarySnap && (
              <div className="surface-enter mt-3 border-t border-border pt-2">
                <div className="mb-1 text-[11px] text-text-muted">
                  Düğüm{' '}
                  <span translate="no" className="font-mono-num text-text">
                    {selectedDigit}
                  </span>{' '}
                  bucket detayı:
                </div>
                <div className="grid grid-cols-8 gap-1">
                  {HEX_DIGITS.map((sub, j) => {
                    const bucket = `${selectedDigit}${sub}`;
                    const localH = primarySnap.merkleSummary.buckets[selectedDigit]?.[j] ?? null;
                    const srvH = inspectorSnap.summary?.buckets[selectedDigit]?.[j] ?? null;
                    const diff = inspectorSnap.summary !== null && localH !== srvH;
                    return (
                      <button
                        key={bucket}
                        type="button"
                        translate="no"
                        onClick={() => setSelectedBucket(bucket)}
                        className={`btn-press focus-ring font-mono-num rounded px-1 py-0.5 text-[10px] ${
                          diff
                            ? 'bg-diverged/30 text-diverged'
                            : localH
                              ? 'bg-synced/20 text-synced'
                              : 'bg-surface-2 text-text-muted'
                        } ${selectedBucket === bucket ? 'ring-1 ring-text' : ''}`}
                      >
                        {bucket}
                      </button>
                    );
                  })}
                </div>
                {selectedBucket && primaryStore && (
                  <div className="overscroll-contain font-mono-num mt-2 max-h-20 space-y-0.5 overflow-y-auto text-[11px] text-text-muted">
                    {primaryStore
                      .getReplica()
                      .tree.leaves(selectedBucket)
                      .map((leaf) => (
                        <div key={leaf.id} className="flex justify-between gap-2">
                          <span translate="no" className="truncate text-text">
                            {leaf.id}
                          </span>
                          <span translate="no" className="shrink-0">
                            {leaf.hash.slice(0, 8)}…
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bandwidth Savings (3 cols) */}
          <div className="rounded-xl border border-border bg-bg/55 p-3 lg:col-span-3">
            <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-text-muted">
              <span>Bant Genişliği</span>
              {latestMetrics && <span>{latestMetrics.nodeLabel}</span>}
            </div>

            {latestMetrics ? (
              <div className="mt-1">
                <div className="flex items-baseline gap-2">
                  <span
                    data-testid="bandwidth-savings-pct"
                    className="font-mono-num text-4xl font-extrabold text-synced"
                  >
                    %{latestMetrics.savingsPct.toFixed(1)}
                  </span>
                  <span className="text-xs text-text-muted">daha az veri</span>
                </div>

                <div className="mt-2.5 space-y-1.5 text-xs">
                  <div>
                    <div className="flex justify-between text-[11px] text-text-muted">
                      <span>Tam senkronizasyon</span>
                      <span className="font-mono-num text-text">
                        {(latestMetrics.fullSyncBytes / 1024).toFixed(1)} KB
                      </span>
                    </div>
                    <div className="mt-0.5 h-2 w-full overflow-hidden rounded bg-surface-2">
                      <div className="h-2 w-full rounded bg-slate-500" />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-text-muted">
                      <span>Merkle delta</span>
                      <span className="font-mono-num text-synced">
                        {(latestMetrics.deltaBytes / 1024).toFixed(1)} KB
                      </span>
                    </div>
                    <div className="mt-0.5 h-2 w-full overflow-hidden rounded bg-surface-2">
                      <div
                        className="h-2 w-full origin-left rounded bg-synced transition-transform duration-300"
                        style={{
                          transform: `scaleX(${deltaRatio})`,
                          transitionTimingFunction: 'var(--ease-out)',
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="font-mono-num mt-2 text-[11px] text-text-muted">
                  hash {(latestMetrics.hashBytes / 1024).toFixed(1)} KB · kayıt{' '}
                  {(latestMetrics.recordBytes / 1024).toFixed(1)} KB · {latestMetrics.rounds} tur ·{' '}
                  {latestMetrics.durationMs} ms
                </div>
              </div>
            ) : (
              <div className="mt-4 text-xs leading-relaxed text-text-muted">
                Offline değişiklik yapıp yeniden bağlandığınızda tasarruf burada ölçülür.
              </div>
            )}

            <button
              type="button"
              onClick={onToggleLogs}
              className="btn-press focus-ring mt-2.5 inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-primary hover:underline"
            >
              <span>Sync günlüğü</span>
              {showLogs ? (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Chaos Controls (4 cols) */}
          <div className="rounded-xl border border-border bg-bg/55 p-3 lg:col-span-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-text-muted">
                Ağ Koşulları
              </span>
              <div className="flex gap-1">
                {[
                  { name: 'İdeal', latencyMs: 0, dropRate: 0 },
                  { name: 'Kırsal 2G', latencyMs: 1500, dropRate: 0.3 },
                  { name: 'Kesintili', latencyMs: 300, dropRate: 0.1 },
                ].map((preset) => {
                  const isActivePreset =
                    snaps.length > 0 &&
                    snaps.every(
                      (s) =>
                        s.chaos.latencyMs === preset.latencyMs &&
                        Math.round(s.chaos.dropRate * 100) === Math.round(preset.dropRate * 100),
                    );
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => {
                        for (const { client } of stores) {
                          client.setChaos({ latencyMs: preset.latencyMs, dropRate: preset.dropRate });
                        }
                      }}
                      className={`btn-press focus-ring rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
                        isActivePreset
                          ? 'border-primary/60 bg-primary/15 text-primary'
                          : 'border-border bg-surface-2 text-text-muted hover:border-primary/50 hover:text-text'
                      }`}
                    >
                      {preset.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5">
              {stores.map(({ store: _store, client }, idx) => {
                const s = snaps[idx]!;
                return (
                  <div key={s.nodeId} className="space-y-1 rounded-lg border border-border/60 bg-surface/35 p-2">
                    <div className="text-xs font-medium text-text">{s.label}</div>
                    <div className="flex items-center gap-2 text-[11px] text-text-muted">
                      <span className="w-14">Gecikme</span>
                      <input
                        type="range"
                        min={0}
                        max={3000}
                        step={50}
                        aria-label={`${s.label} gecikme`}
                        value={s.chaos.latencyMs}
                        onChange={(e) =>
                          client.setChaos({
                            ...s.chaos,
                            latencyMs: Number(e.target.value),
                          })
                        }
                        className="focus-ring flex-1 accent-primary"
                      />
                      <span className="font-mono-num w-14 text-right text-text">
                        {s.chaos.latencyMs} ms
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-text-muted">
                      <span className="w-14">Kayıp</span>
                      <input
                        type="range"
                        min={0}
                        max={50}
                        step={5}
                        aria-label={`${s.label} mesaj kaybı`}
                        value={Math.round(s.chaos.dropRate * 100)}
                        onChange={(e) =>
                          client.setChaos({
                            ...s.chaos,
                            dropRate: Number(e.target.value) / 100,
                          })
                        }
                        className="focus-ring flex-1 accent-primary"
                      />
                      <span className="font-mono-num w-14 text-right text-text">
                        %{Math.round(s.chaos.dropRate * 100)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {showLogs && (
            <div className="surface-enter overscroll-contain font-mono-num col-span-full max-h-32 space-y-0.5 overflow-y-auto rounded-xl border border-border bg-bg p-3 text-[11px]">
              {allLogs.length === 0 ? (
                <div className="text-text-muted">Henüz sync mesajı kaydedilmedi.</div>
              ) : (
                allLogs.map((l) => (
                  <div
                    key={`${l.node}-${l.id}`}
                    className={`flex items-center justify-between gap-3 ${
                      l.tone === 'ok'
                        ? 'text-synced'
                        : l.tone === 'warn'
                          ? 'text-offline'
                          : l.tone === 'error'
                            ? 'text-diverged'
                            : 'text-text-muted'
                    }`}
                  >
                    <span className="truncate">
                      <span className="text-text-muted/70">
                        {LOG_TIME_FORMATTER.format(l.timestamp)}
                      </span>{' '}
                      [{l.node}] {l.dir} {l.msg} · {l.detail}
                    </span>
                    {l.bytes !== undefined && <span className="shrink-0">{l.bytes} B</span>}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
