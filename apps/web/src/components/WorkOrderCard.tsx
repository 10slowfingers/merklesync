import { useState } from 'react';
import {
  Check,
  ChevronDown,
  Circle,
  CircleDot,
  GitMerge,
  Sparkles,
} from 'lucide-react';
import {
  getConflicts,
  type WorkOrder,
  type WorkOrderStatus,
} from '@merklesync/core';

interface WorkOrderCardProps {
  workOrders: WorkOrder[];
  selectedId: string;
  onSelectId: (id: string) => void;
  pendingIds: string[];
  peers: Record<string, string>;
  selfNodeId: string;
  onSetStatus: (id: string, status: WorkOrderStatus) => Promise<void>;
  onWriteNote: (id: string, text: string, resolvedManual: boolean) => Promise<void>;
}

const STATUS_META: Record<WorkOrderStatus, { label: string; style: string }> = {
  open: { label: 'Açık', style: 'border-slate-600 bg-slate-800 text-slate-200' },
  inProgress: { label: 'Devam Ediyor', style: 'border-primary/40 bg-primary/15 text-primary' },
  done: { label: 'Tamamlandı', style: 'border-synced/40 bg-synced/15 text-synced' },
  cancelled: { label: 'İptal', style: 'border-slate-700 bg-slate-800/60 text-slate-400 line-through' },
};

function formatClockTime(wallTime: number): string {
  const d = new Date(wallTime);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function WorkOrderCard({
  workOrders,
  selectedId,
  onSelectId,
  pendingIds,
  peers,
  selfNodeId,
  onSetStatus,
  onWriteNote,
}: WorkOrderCardProps) {
  const [search, setSearch] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [showOriginals, setShowOriginals] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftNote, setDraftNote] = useState('');

  const sortedOrders = [...workOrders].sort((a, b) => {
    if (a.id === 'wo:1042') return -1;
    if (b.id === 'wo:1042') return 1;
    const aConf = getConflicts(a).length;
    const bConf = getConflicts(b).length;
    if (aConf !== bConf) return bConf - aConf;
    return a.id.localeCompare(b.id);
  });

  const selected =
    workOrders.find((w) => w.id === selectedId) ?? sortedOrders[0] ?? null;

  if (!selected) {
    return (
      <div className="rounded-xl border border-border bg-surface-2/40 p-4 text-xs text-text-muted">
        İş emirleri yükleniyor…
      </div>
    );
  }

  const isPending = pendingIds.includes(selected.id);
  const versions = selected.notes.values;
  const isConflicted = versions.length > 1;
  const primaryNote = versions[0];
  const mergedFrom = primaryNote?.mergedFrom;
  const isMerged = !isConflicted && Boolean(mergedFrom && mergedFrom.length > 0);

  const filteredOrders = sortedOrders.filter((w) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return w.id.toLowerCase().includes(q) || w.title.value.toLowerCase().includes(q);
  });

  function openEditor() {
    setDraftNote(isConflicted ? versions.map((v) => v.text).join('\n') : primaryNote?.text ?? '');
    setEditing(true);
  }

  async function saveNote() {
    const clean = draftNote.trim();
    if (!clean) return;
    await onWriteNote(selected!.id, clean, isConflicted);
    setEditing(false);
  }

  function authorLabel(nodeId: string): string {
    if (nodeId === selfNodeId) return 'Sen';
    return peers[nodeId] ?? nodeId;
  }

  const statusMeta = STATUS_META[selected.status.value];

  return (
    <div className="space-y-2">
      {/* Work order selector */}
      <div className="relative">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-text-muted">
            İş Emri
          </span>
          <button
            type="button"
            onClick={() => setDropdownOpen((o) => !o)}
            className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-left text-xs font-medium text-text hover:border-primary/60"
          >
            <span className="truncate">
              #{selected.id.slice(3)} · {selected.title.value}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {isConflicted && <GitMerge className="h-3.5 w-3.5 text-diverged" />}
              <ChevronDown className="h-3.5 w-3.5 text-text-muted" />
            </span>
          </button>
        </div>

        {dropdownOpen && (
          <div className="absolute right-0 z-30 mt-1 w-full rounded-xl border border-border bg-surface p-2 shadow-xl">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="İş emri ara…"
              className="mb-2 w-full rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-xs text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
            />
            <div className="max-h-48 space-y-1 overflow-y-auto">
              {filteredOrders.slice(0, 40).map((wo) => {
                const conf = getConflicts(wo).length > 0;
                return (
                  <button
                    key={wo.id}
                    type="button"
                    onClick={() => {
                      onSelectId(wo.id);
                      setDropdownOpen(false);
                      setEditing(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs ${
                      wo.id === selected.id
                        ? 'bg-primary/15 text-primary'
                        : 'text-text hover:bg-surface-2'
                    }`}
                  >
                    <span className="truncate">
                      #{wo.id.slice(3)} · {wo.title.value}
                    </span>
                    {conf && <GitMerge className="h-3.5 w-3.5 shrink-0 text-diverged" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Main WorkOrder card */}
      <div className="rounded-xl border border-border bg-surface-2/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-text">
              <span className="font-mono-num text-primary">#{selected.id.slice(3)}</span>
              <span>{selected.location.value}</span>
              {isPending && (
                <CircleDot
                  aria-label="Bekleyen yerel değişiklik"
                  className="h-3.5 w-3.5 text-offline"
                />
              )}
            </div>
            <div className="mt-0.5 text-xs text-text-muted">
              Atanan: {selected.assignee.value}
            </div>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setStatusMenuOpen((o) => !o)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${statusMeta.style}`}
            >
              {selected.status.value === 'done' ? (
                <Check className="h-3 w-3" />
              ) : (
                <Circle className="h-3 w-3" />
              )}
              <span>{statusMeta.label}</span>
            </button>

            {statusMenuOpen && (
              <div className="absolute right-0 z-20 mt-1 w-40 rounded-lg border border-border bg-surface p-1 shadow-xl">
                {(Object.keys(STATUS_META) as WorkOrderStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setStatusMenuOpen(false);
                      void onSetStatus(selected.id, st);
                    }}
                    className="block w-full rounded px-2.5 py-1.5 text-left text-xs text-text hover:bg-surface-2"
                  >
                    {STATUS_META[st].label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 4-state Diagnostic Note */}
        <div
          className={`mt-3 rounded-lg border p-3 ${
            isConflicted
              ? 'border-diverged bg-diverged/5'
              : isMerged && primaryNote?.mergedBy === 'ai'
                ? 'border-border border-l-4 border-l-ai bg-surface/60'
                : isMerged
                  ? 'border-border border-l-4 border-l-text-muted bg-surface/60'
                  : 'border-border bg-surface/60'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide ${
                isConflicted ? 'text-diverged' : 'text-text-muted'
              }`}
            >
              {isConflicted ? (
                <>
                  <GitMerge className="h-3.5 w-3.5" /> Çakışma — {versions.length} sürüm
                </>
              ) : (
                'Teşhis Notu'
              )}
            </span>

            {isConflicted && (
              <span className="inline-flex items-center gap-1 text-xs text-ai">
                <Sparkles className="h-3.5 w-3.5" /> AI birleştiriyor…
              </span>
            )}
            {!isConflicted && isPending && (
              <span className="inline-flex items-center gap-1 text-xs text-offline">
                <CircleDot className="h-3 w-3" /> Senkronize edilmedi
              </span>
            )}
            {isMerged && primaryNote?.mergedBy === 'ai' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-ai/15 px-2 py-0.5 text-[11px] font-medium text-ai">
                <Sparkles className="h-3 w-3" /> ✦ AI ile birleştirildi
              </span>
            )}
            {isMerged && primaryNote?.mergedBy === 'rule' && (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-text-muted">
                Kural tabanlı birleştirme
              </span>
            )}
          </div>

          {editing ? (
            <div className="mt-2 space-y-2">
              {isConflicted && (
                <div className="space-y-1 rounded border border-border bg-surface-2/60 p-2 text-xs text-text-muted">
                  {versions.map((v, idx) => (
                    <div key={`${v.dot[0]}-${v.dot[1]}-${idx}`}>
                      <strong className="text-text">{authorLabel(v.dot[0])}:</strong> {v.text}
                    </div>
                  ))}
                </div>
              )}
              <textarea
                rows={3}
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                className="w-full rounded-lg border border-border bg-surface-2 p-2 text-sm text-text focus:border-primary focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="rounded border border-border px-2.5 py-1 text-xs text-text-muted"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={() => void saveNote()}
                  className="rounded bg-primary px-3 py-1 text-xs font-semibold text-bg"
                >
                  Kaydet
                </button>
              </div>
            </div>
          ) : isConflicted ? (
            <div className="mt-2 space-y-2">
              {versions.map((v) => (
                <div
                  key={`${v.dot[0]}-${v.dot[1]}`}
                  className="rounded-lg border border-border bg-surface p-2.5 text-sm text-text"
                >
                  <div className="mb-1 text-xs text-text-muted">
                    {authorLabel(v.dot[0])} · {formatClockTime(v.hlc.wallTime)}
                  </div>
                  <p className="whitespace-pre-wrap">{v.text}</p>
                </div>
              ))}
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={openEditor}
                  className="text-xs text-primary hover:underline"
                >
                  Elle düzenle
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-2">
              <p className="whitespace-pre-wrap text-sm text-text">
                {primaryNote?.text || 'Henüz not eklenmedi.'}
              </p>

              {isMerged && mergedFrom && (
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={() => setShowOriginals((o) => !o)}
                    className="text-xs text-primary hover:underline"
                  >
                    {showOriginals ? '▾' : '▸'} Orijinalleri göster ({mergedFrom.length})
                  </button>
                  {showOriginals && (
                    <div className="mt-2 space-y-1.5">
                      {mergedFrom.map((orig) => (
                        <div
                          key={`${orig.dot[0]}-${orig.dot[1]}`}
                          className="rounded-lg border border-border bg-surface-2/60 p-2 text-xs text-text-muted"
                        >
                          <div className="mb-0.5 font-medium text-text">
                            {authorLabel(orig.dot[0])} · {formatClockTime(orig.hlc.wallTime)}
                          </div>
                          <div>{orig.text}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-2 flex items-center justify-between text-xs text-text-muted">
                <span>
                  {primaryNote
                    ? `${authorLabel(primaryNote.dot[0])} · ${formatClockTime(primaryNote.hlc.wallTime)}`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={openEditor}
                  className="text-primary hover:underline"
                >
                  Düzenle
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
