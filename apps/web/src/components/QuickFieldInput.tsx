import { useRef, useState } from 'react';
import { Mic, Sparkles, X } from 'lucide-react';
import { parseFieldNote, type CatalogEntry, type Mutation } from '@merklesync/core';

interface QuickFieldInputProps {
  workOrderId: string;
  catalog: CatalogEntry[];
  online: boolean;
  onApply: (actions: Mutation[]) => Promise<void>;
}

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechCtor(): (new () => SpeechRecLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as new () => SpeechRecLike) : null;
}

function actionChipClass(action: Mutation): string {
  if (action.type === 'inventory.adjust') {
    return 'border-primary/35 bg-primary/10 text-text';
  }
  if (action.type === 'workOrder.setStatus') {
    return 'border-synced/35 bg-synced/10 text-text';
  }
  return 'border-border bg-surface text-text';
}

function formatActionChip(action: Mutation, catalog: CatalogEntry[]): string {
  if (action.type === 'inventory.adjust') {
    const item = catalog.find((c) => c.sku === action.sku);
    const sign = action.delta > 0 ? `+${action.delta}` : `${action.delta}`;
    return `${item?.name ?? action.sku} ${sign}`;
  }
  if (action.type === 'workOrder.setStatus') {
    const map: Record<string, string> = {
      open: 'Açık',
      inProgress: 'Devam Ediyor',
      done: 'Tamamlandı',
      cancelled: 'İptal',
    };
    return `Durum → ${map[action.status] ?? action.status}`;
  }
  if (action.type === 'workOrder.writeNote') {
    return `Not: "${action.text}"`;
  }
  return action.type;
}

export function QuickFieldInput({ workOrderId, catalog, online, onApply }: QuickFieldInputProps) {
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<{
    actions: Mutation[];
    source: 'rule' | 'ai';
    noStructured: boolean;
  } | null>(null);
  const [listening, setListening] = useState(false);
  const [applying, setApplying] = useState(false);
  const recRef = useRef<SpeechRecLike | null>(null);

  const speechCtor = getSpeechCtor();

  async function handleParse() {
    const trimmed = text.trim();
    if (!trimmed) return;

    const local = parseFieldNote(trimmed, catalog, workOrderId);
    const hasStructured = local.actions.some((a) => a.type !== 'workOrder.writeNote');
    setPreview({
      actions: local.actions,
      source: 'rule',
      noStructured: !hasStructured,
    });

    if (online) {
      try {
        const resp = await fetch('/api/ai/parse-voice-note', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: trimmed, catalog, workOrderId }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { actions?: Mutation[]; source?: 'ai' | 'rule' };
          if (Array.isArray(data.actions) && data.actions.length > 0 && data.source === 'ai') {
            setPreview({
              actions: data.actions,
              source: 'ai',
              noStructured: !data.actions.some((a) => a.type !== 'workOrder.writeNote'),
            });
          }
        }
      } catch {
        // Keep local rule-based parse
      }
    }
  }

  async function handleApply() {
    if (!preview || preview.actions.length === 0) return;
    setApplying(true);
    try {
      await onApply(preview.actions);
      setText('');
      setPreview(null);
    } finally {
      setApplying(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (preview) {
      void handleApply();
    } else {
      void handleParse();
    }
  }

  function toggleSpeech() {
    if (!speechCtor) return;
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }
    const rec = new speechCtor();
    rec.lang = 'tr-TR';
    rec.interimResults = true;
    rec.onresult = (ev) => {
      const last = ev.results[ev.results.length - 1];
      const transcript = last?.[0]?.transcript ?? '';
      if (transcript) setText(transcript);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wide text-text-muted">
          Hızlı Saha Girişi
        </span>
        {!online && (
          <span className="text-[11px] text-offline">
            Çevrimdışı — cihaz üzerindeki ayrıştırıcı kullanıldı
          </span>
        )}
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          name="fieldNote"
          autoComplete="off"
          aria-label="Hızlı saha girişi"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (preview) setPreview(null);
          }}
          onKeyDown={handleKeyDown}
          placeholder='Ne yaptınız? Örn: "2 adet conta kullandım"'
          className="focus-ring min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text placeholder:text-text-muted transition-colors focus:border-primary"
        />
        {speechCtor && (
          <button
            type="button"
            aria-label="Sesli giriş"
            onClick={toggleSpeech}
            className={`btn-press focus-ring flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
              listening
                ? 'animate-pulse border-diverged bg-diverged/20 text-diverged'
                : 'border-border bg-surface-2 text-text-muted hover:text-text'
            }`}
          >
            <Mic className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={() => void (preview ? handleApply() : handleParse())}
          disabled={!text.trim() || applying}
          className="btn-press focus-ring shrink-0 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-bg hover:brightness-110 disabled:opacity-40"
        >
          {preview ? 'Uygula ⏎' : 'Ayrıştır'}
        </button>
      </div>

      {preview && (
        <div className="surface-enter rounded-xl border border-border bg-surface-2/70 p-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-text-muted">
              {preview.noStructured
                ? 'Bu notta işlem bulunamadı — not olarak eklenecek'
                : 'Algılanan işlemler'}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                preview.source === 'ai'
                  ? 'border border-ai/30 bg-ai/15 text-ai'
                  : 'border border-border bg-surface text-text-muted'
              }`}
            >
              {preview.source === 'ai' ? (
                <>
                  <Sparkles className="h-3 w-3" aria-hidden="true" /> AI ile ayrıştırıldı
                </>
              ) : (
                'Cihazda ayrıştırıldı'
              )}
            </span>
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5">
            {preview.actions.map((action, idx) => (
              <span
                key={`${action.type}-${idx}`}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${actionChipClass(action)}`}
              >
                <span>{formatActionChip(action, catalog)}</span>
                <button
                  type="button"
                  aria-label="İşlemi çıkar"
                  onClick={() =>
                    setPreview((prev) =>
                      prev
                        ? { ...prev, actions: prev.actions.filter((_, i) => i !== idx) }
                        : null,
                    )
                  }
                  className="focus-ring rounded-full p-0.5 text-text-muted transition-colors hover:text-text"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>

          <div className="mt-2.5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="btn-press focus-ring rounded-lg border border-border px-2.5 py-1 text-xs text-text-muted hover:text-text"
            >
              Vazgeç
            </button>
            <button
              type="button"
              onClick={() => void handleApply()}
              disabled={preview.actions.length === 0 || applying}
              className="btn-press focus-ring rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-bg hover:brightness-110 disabled:opacity-40"
            >
              Uygula ⏎
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
