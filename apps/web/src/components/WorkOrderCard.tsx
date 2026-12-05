import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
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

const TIME_FORMATTER = new Intl.DateTimeFormat('tr-TR', {
  hour: '2-digit',
  minute: '2-digit',
});

function formatClockTime(wallTime: number): string {
  return TIME_FORMATTER.format(wallTime);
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
  const selectorRef = useRef<HTMLDivElement>(null);
  const statusMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dropdownOpen && !statusMenuOpen) return;
    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node;
      if (dropdownOpen && selectorRef.current && !selectorRef.current.contains(target)) {
        setDropdownOpen(false);
      }
      if (statusMenuOpen && statusMenuRef.current && !statusMenuRef.current.contains(target)) {
        setStatusMenuOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
        setStatusMenuOpen(false);
      }
    }
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [dropdownOpen, statusMenuOpen]);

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

  const cardSurfaceClass = isConflicted
    ? 'border-diverged/55 bg-diverged/[0.06]'
    : isMerged && primaryNote?.mergedBy === 'ai'
      ? 'border-ai/45 bg-ai/[0.06]'
      : isPending
        ? 'border-offline/45 bg-offline/[0.04]'
        : 'border-border bg-surface-2/35';

  const dividerClass = isConflicted
    ? 'border-diverged/25'
    : isMerged && primaryNote?.mergedBy === 'ai'
      ? 'border-ai/20'
      : 'border-border/70';

  return (
    <div className="space-y-2">
      {/* Work order selector */}
      <div ref={selectorRef} className="relative">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-text-muted">
            İş Emri
          </span>
          <button
            type="button"
            aria-label="İş emri seç"
            aria-expanded={dropdownOpen}
            onClick={() => setDropdownOpen((o) => !o)}
            className="btn-press focus-ring flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-left text-xs font-medium text-text hover:border-primary/60"
          >
            <span className="truncate">
              <span translate="no" className="font-mono-num">
                #{selected.id.slice(3)}
              </span>{' '}
              · {selected.title.value}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {isConflicted && <GitMerge className="h-3.5 w-3.5 text-diverged" aria-hidden="true" />}
              <ChevronDown
                className={`h-3.5 w-3.5 text-text-muted transition-transform duration-150 ${
                  dropdownOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </span>
          </button>
        </div>

        {dropdownOpen && (
          <div className="popover-enter overscroll-contain absolute right-0 z-30 mt-1 w-full rounded-xl border border-border bg-surface p-2 shadow-xl">
            <input
              type="text"
              name="workOrderSearch"
              autoComplete="off"
              aria-label="İş emri ara"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="İş emri ara…"
              className="focus-ring mb-2 w-full rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-xs text-text placeholder:text-text-muted focus:border-primary"
            />
            <div className="overscroll-contain max-h-48 space-y-1 overflow-y-auto">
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
                    className={`focus-ring flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                      wo.id === selected.id
                        ? 'bg-primary/15 text-primary'
                        : 'text-text hover:bg-surface-2'
                    }`}
                  >
                    <span className="truncate">
                      <span translate="no" className="font-mono-num">
                        #{wo.id.slice(3)}
                      </span>{' '}
                      · {wo.title.value}
                    </span>
                    {conf && (
                      <GitMerge className="h-3.5 w-3.5 shrink-0 text-diverged" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Main WorkOrder card */}
      <div className={`rounded-xl border p-4 transition-colors duration-200 ${cardSurfaceClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-text">
              <span translate="no" className="font-mono-num text-primary">
                #{selected.id.slice(3)}
              </span>
              <span className="truncate">{selected.location.value}</span>
              {isPending && (
                <CircleDot
                  aria-label="Bekleyen yerel değişiklik"
                  className="h-3.5 w-3.5 shrink-0 text-offline"
                />
              )}
            </div>
            <div className="mt-0.5 text-xs text-text-muted">
              Atanan: {selected.assignee.value}
            </div>
          </div>

          <div ref={statusMenuRef} className="relative shrink-0">
            <button
              type="button"
              aria-label="İş emri durumu"
              aria-expanded={statusMenuOpen}
              onClick={() => setStatusMenuOpen((o) => !o)}
              className={`btn-press focus-ring inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${statusMeta.style}`}
            >
              {selected.status.value === 'done' ? (
                <Check className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Circle className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{statusMeta.label}</span>
            </button>

            {statusMenuOpen && (
              <div className="popover-enter overscroll-contain absolute right-0 z-20 mt-1 w-40 origin-top-right rounded-lg border border-border bg-surface p-1 shadow-xl">
                {(Object.keys(STATUS_META) as WorkOrderStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setStatusMenuOpen(false);
                      void onSetStatus(selected.id, st);
                    }}
                    className="focus-ring block w-full rounded px-2.5 py-1.5 text-left text-xs text-text transition-colors hover:bg-surface-2"
                  >
                    {STATUS_META[st].label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 4-state Diagnostic Note */}
        <div className={`mt-3 border-t pt-3 ${dividerClass}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide ${
                isConflicted ? 'text-diverged' : 'text-text-muted'
              }`}
            >
              {isConflicted ? (
                <>
                  <GitMerge className="h-3.5 w-3.5" aria-hidden="true" /> Çakışma — {versions.length} sürüm
                </>
              ) : (
                'Teşhis Notu'
              )}
            </span>

            {isConflicted && (
              <span className="inline-flex items-center gap-1 text-xs text-ai">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> AI birleştiriyor…
              </span>
            )}
            {!isConflicted && isPending && (
              <span className="inline-flex items-center gap-1 text-xs text-offline">
                <CircleDot className="h-3 w-3" aria-hidden="true" /> Senkronize edilmedi
              </span>
            )}
            {isMerged && primaryNote?.mergedBy === 'ai' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-ai/30 bg-ai/15 px-2 py-0.5 text-[11px] font-medium text-ai">
                <Sparkles className="h-3 w-3" aria-hidden="true" /> AI ile birleştirildi
              </span>
            )}
            {isMerged && primaryNote?.mergedBy === 'rule' && (
              <span className="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-text-muted">
                Kural tabanlı birleştirme
              </span>
            )}
          </div>

          {editing ? (
            <div className="surface-enter mt-2.5 space-y-2">
              {isConflicted && (
                <div className="space-y-1 rounded-lg border border-border/70 bg-bg/50 p-2 text-xs text-text-muted">
                  {versions.map((v, idx) => (
                    <div key={`${v.dot[0]}-${v.dot[1]}-${idx}`}>
                      <strong className="text-text">{authorLabel(v.dot[0])}:</strong> {v.text}
                    </div>
                  ))}
                </div>
              )}
              <textarea
                rows={3}
                aria-label="Teşhis notu düzenle"
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                className="focus-ring w-full rounded-lg border border-border bg-surface-2 p-2.5 text-sm leading-relaxed text-text focus:border-primary"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="btn-press focus-ring rounded-lg border border-border px-2.5 py-1 text-xs text-text-muted hover:text-text"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={() => void saveNote()}
                  className="btn-press focus-ring rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-bg hover:brightness-110"
                >
                  Kaydet
                </button>
              </div>
            </div>
          ) : isConflicted ? (
            <div className="mt-2.5 space-y-2">
              {versions.map((v) => (
                <div
                  key={`${v.dot[0]}-${v.dot[1]}`}
                  className="rounded-lg border border-border/70 bg-bg/50 p-2.5 text-sm text-text"
                >
                  <div className="font-mono-num mb-1 text-xs text-text-muted">
                    {authorLabel(v.dot[0])} · {formatClockTime(v.hlc.wallTime)}
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed">{v.text}</p>
                </div>
              ))}
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={openEditor}
                  className="focus-ring rounded px-1 py-0.5 text-xs text-primary hover:underline"
                >
                  Elle düzenle
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-2">
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-text">
                {primaryNote?.text || 'Henüz not eklenmedi.'}
              </p>

              {isMerged && mergedFrom && (
                <div className="mt-2.5">
                  <button
                    type="button"
                    onClick={() => setShowOriginals((o) => !o)}
                    className="btn-press focus-ring inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-primary hover:underline"
                  >
                    {showOriginals ? (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Orijinalleri göster ({mergedFrom.length})</span>
                  </button>
                  {showOriginals && (
                    <div className="surface-enter mt-2 space-y-1.5">
                      {mergedFrom.map((orig) => (
                        <div
                          key={`${orig.dot[0]}-${orig.dot[1]}`}
                          className="rounded-lg border border-border/70 bg-bg/50 p-2.5 text-xs text-text-muted"
                        >
                          <div className="font-mono-num mb-0.5 font-medium text-text">
                            {authorLabel(orig.dot[0])} · {formatClockTime(orig.hlc.wallTime)}
                          </div>
                          <div className="leading-relaxed">{orig.text}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-2.5 flex items-center justify-between text-xs text-text-muted">
                <span className="font-mono-num">
                  {primaryNote
                    ? `${authorLabel(primaryNote.dot[0])} · ${formatClockTime(primaryNote.hlc.wallTime)}`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={openEditor}
                  className="btn-press focus-ring rounded px-1 py-0.5 text-primary hover:underline"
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
