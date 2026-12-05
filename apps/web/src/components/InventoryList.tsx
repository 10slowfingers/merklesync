import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, CircleDot, Minus, Plus, Search } from 'lucide-react';
import { pnValue, type InventoryItem } from '@merklesync/core';

interface InventoryListProps {
  items: InventoryItem[];
  pendingIds: string[];
  recentDeltas: Record<string, number>;
  peers: Record<string, string>;
  selfNodeId: string;
  onAdjust: (sku: string, delta: number) => Promise<void>;
}

const FEATURED_SKUS = new Set([
  'conta',
  'vana',
  'manometre',
  'kablo',
  'filtre',
  'rulman',
  'etiket',
  'strech',
  'civata',
  'sigorta',
  'klemens',
  'aku',
]);

export function InventoryList({
  items,
  pendingIds,
  recentDeltas,
  peers,
  selfNodeId,
  onAdjust,
}: InventoryListProps) {
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [customEditId, setCustomEditId] = useState<string | null>(null);
  const [customValue, setCustomValue] = useState('');

  const sorted = [...items].sort((a, b) => {
    const aSku = a.id.slice(4);
    const bSku = b.id.slice(4);
    if (aSku === 'conta') return -1;
    if (bSku === 'conta') return 1;
    const aFeat = FEATURED_SKUS.has(aSku) ? 0 : 1;
    const bFeat = FEATURED_SKUS.has(bSku) ? 0 : 1;
    if (aFeat !== bFeat) return aFeat - bFeat;
    return a.name.value.localeCompare(b.name.value, 'tr');
  });

  const filtered = sorted.filter((item) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return item.name.value.toLowerCase().includes(q) || item.id.toLowerCase().includes(q);
  });

  function formatContributions(item: InventoryItem): string {
    const nodes = new Set([...Object.keys(item.qty.p), ...Object.keys(item.qty.n)]);
    const parts: string[] = [];
    for (const node of nodes) {
      const net = (item.qty.p[node] ?? 0) - (item.qty.n[node] ?? 0);
      if (net === 0) continue;
      const label =
        node === 'seed'
          ? 'Başlangıç'
          : node === selfNodeId
            ? `${peers[node] ?? 'Sen'}`
            : (peers[node] ?? node);
      const sign = node === 'seed' ? `${net}` : net > 0 ? `+${net}` : `−${Math.abs(net)}`;
      parts.push(`${label} ${sign}`);
    }
    return parts.join(' · ') || 'Henüz hareket yok';
  }

  async function submitCustom(sku: string) {
    const n = Number.parseInt(customValue, 10);
    setCustomEditId(null);
    setCustomValue('');
    if (!Number.isFinite(n) || n === 0) return;
    await onAdjust(sku, n);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-text-muted">Stok</span>
        <div className="relative w-44">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
            aria-hidden="true"
          />
          <input
            type="text"
            name="inventorySearch"
            autoComplete="off"
            aria-label="Parça ara"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="parça ara"
            className="focus-ring w-full rounded-lg border border-border bg-surface-2 py-1 pr-2.5 pl-8 text-xs text-text placeholder:text-text-muted transition-colors focus:border-primary"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        {filtered.slice(0, 30).map((item) => {
          const sku = item.id.slice(4);
          const qty = pnValue(item.qty);
          const isNegative = qty < 0;
          const isPending = pendingIds.includes(item.id);
          const recentDelta = recentDeltas[item.id];
          const isExpanded = expandedId === item.id;

          return (
            <div
              key={item.id}
              data-testid={`inv-row-${sku}`}
              className={`rounded-xl border px-3 py-2.5 transition-colors duration-150 ${
                isNegative
                  ? 'border-diverged/45 bg-diverged/[0.05]'
                  : isPending
                    ? 'border-offline/40 bg-offline/[0.04]'
                    : 'border-border bg-surface-2/40 hover:border-border/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => setExpandedId(isExpanded ? null : item.id)}
                  className="focus-ring flex min-w-0 flex-1 items-center gap-1.5 rounded-md text-left"
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-text">{item.name.value}</div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      {isPending && (
                        <span className="inline-flex items-center gap-1 text-offline">
                          <CircleDot className="h-3 w-3" aria-hidden="true" /> bekliyor
                        </span>
                      )}
                      {isNegative && (
                        <span className="inline-flex items-center gap-1 text-diverged">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" /> Stok eksiye düştü
                        </span>
                      )}
                    </div>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-2">
                  {recentDelta !== undefined && (
                    <span className="font-mono-num surface-enter rounded-full bg-synced/20 px-2 py-0.5 text-xs font-semibold text-synced">
                      ({recentDelta > 0 ? `+${recentDelta}` : recentDelta})
                    </span>
                  )}

                  <button
                    type="button"
                    aria-label={`${item.name.value} azalt`}
                    onClick={() => void onAdjust(sku, -1)}
                    className="btn-press focus-ring flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-surface text-text hover:border-primary/60"
                  >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                  </button>

                  {customEditId === item.id ? (
                    <input
                      type="number"
                      aria-label={`${item.name.value} özel miktar`}
                      autoFocus
                      value={customValue}
                      onChange={(e) => setCustomValue(e.target.value)}
                      onBlur={() => void submitCustom(sku)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void submitCustom(sku);
                        if (e.key === 'Escape') setCustomEditId(null);
                      }}
                      placeholder="±N"
                      className="focus-ring font-mono-num w-20 rounded-lg border border-primary bg-surface px-2 py-1 text-center text-sm text-text"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomEditId(item.id);
                        setCustomValue('');
                      }}
                      title="Özel ±N girmek için tıklayın"
                      className="btn-press focus-ring min-w-[82px] rounded-lg px-1 py-1 text-center hover:bg-surface/60"
                    >
                      <span
                        data-testid={`inv-qty-${sku}`}
                        className={`font-mono-num text-[26px] leading-none font-bold ${
                          isNegative ? 'text-diverged' : 'text-text'
                        }`}
                      >
                        {qty}
                      </span>
                      <span className="ml-1 text-xs text-text-muted">{item.unit.value}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label={`${item.name.value} artır`}
                    onClick={() => void onAdjust(sku, 1)}
                    className="btn-press focus-ring flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-surface text-text hover:border-primary/60"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {isExpanded && (
                <div className="surface-enter mt-2 border-t border-border/60 pt-2 text-xs text-text-muted">
                  {formatContributions(item)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
