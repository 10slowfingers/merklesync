import { useEffect, useState } from 'react';
import { HelpCircle, RotateCcw, Server, X } from 'lucide-react';
import type { DemoScenario } from '@merklesync/core';

interface TopBarProps {
  scenario: DemoScenario;
  serverConnected: boolean;
  peerCount: number;
  onResetDemo: (scenario: DemoScenario) => Promise<void>;
  showShortcuts: boolean;
  onToggleShortcuts: (open: boolean) => void;
}

const SCENARIO_LABELS: Record<DemoScenario, string> = {
  saha: 'Saha Servis',
  depo: 'Depo ve Lojistik',
  enerji: 'Enerji ve Altyapı',
};

export function TopBar({
  scenario,
  serverConnected,
  peerCount,
  onResetDemo,
  showShortcuts,
  onToggleShortcuts,
}: TopBarProps) {
  const [confirmTarget, setConfirmTarget] = useState<DemoScenario | null>(null);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (!confirmTarget && !showShortcuts) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (confirmTarget && !resetting) {
        setConfirmTarget(null);
      } else if (showShortcuts) {
        onToggleShortcuts(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmTarget, resetting, showShortcuts, onToggleShortcuts]);

  async function handleConfirmReset() {
    if (!confirmTarget) return;
    setResetting(true);
    try {
      await onResetDemo(confirmTarget);
    } finally {
      setResetting(false);
      setConfirmTarget(null);
    }
  }

  return (
    <>
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border bg-chrome px-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-4">
          <h1
            translate="no"
            className="flex shrink-0 items-center gap-2 text-sm font-semibold tracking-tight text-text"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 18 18"
              className="h-4 w-4 shrink-0 text-primary"
              fill="none"
            >
              <circle cx="9" cy="3.2" r="2" fill="currentColor" />
              <circle cx="3.8" cy="13.5" r="2" fill="currentColor" fillOpacity="0.85" />
              <circle cx="14.2" cy="13.5" r="2" fill="currentColor" fillOpacity="0.85" />
              <path
                d="M7.9 4.9 4.8 11.7M10.1 4.9l3.1 6.8"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
            <span className="sr-only sm:not-sr-only">MerkleSync</span>
          </h1>

          <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-text-muted sm:flex-initial">
            <span className="hidden sm:inline">Senaryo:</span>
            <select
              aria-label="Senaryo seçici"
              value={scenario}
              onChange={(e) => {
                const next = e.target.value as DemoScenario;
                if (next !== scenario) setConfirmTarget(next);
              }}
              className="focus-ring min-w-0 w-full max-w-[148px] truncate rounded-lg border border-border bg-surface-2 px-2 py-1 text-[11px] font-medium text-text transition-colors hover:border-border/80 sm:w-auto sm:max-w-none sm:px-2.5 sm:text-xs"
            >
              {(Object.keys(SCENARIO_LABELS) as DemoScenario[]).map((key) => (
                <option key={key} value={key} className="bg-surface-2 text-text">
                  {SCENARIO_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
          <div
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-1 text-[11px] transition-colors sm:gap-1.5 sm:px-2.5 sm:text-xs ${
              serverConnected
                ? 'border-synced/40 bg-synced/10 text-synced'
                : 'border-offline/40 bg-offline/10 text-offline'
            }`}
          >
            <Server className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
            <span className="font-mono-num">
              {serverConnected ? (
                `Bağlı · ${Math.max(1, peerCount)} düğüm`
              ) : (
                <>
                  <span className="hidden sm:inline">Sunucuya ulaşılamıyor — yerel çalışılıyor</span>
                  <span className="sm:hidden">Yerel mod</span>
                </>
              )}
            </span>
          </div>

          <button
            type="button"
            aria-label="Demoyu Sıfırla"
            onClick={() => setConfirmTarget(scenario)}
            className="btn-press focus-ring flex h-7 w-7 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-2 text-xs font-medium text-text hover:border-primary/60 sm:h-auto sm:w-auto sm:px-2.5 sm:py-1"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Demoyu Sıfırla</span>
          </button>

          <button
            type="button"
            aria-label="Klavye kısayolları"
            onClick={() => onToggleShortcuts(!showShortcuts)}
            className="btn-press focus-ring flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-2 text-text-muted hover:text-text"
          >
            <HelpCircle className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {confirmTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-dialog-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !resetting) setConfirmTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
        >
          <div className="modal-enter overscroll-contain w-full max-w-sm rounded-xl border border-border bg-surface p-5 shadow-2xl">
            <h2 id="reset-dialog-title" className="text-base font-semibold text-text">
              Demoyu Sıfırla
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-text-muted">
              <strong className="text-text">{SCENARIO_LABELS[confirmTarget]}</strong> senaryosu için
              sunucu ve tüm yerel tarayıcı verileri sıfırlanacak. Devam edilsin mi?
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                disabled={resetting}
                className="btn-press focus-ring rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-xs font-medium text-text hover:border-border/80 disabled:opacity-40"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmReset()}
                disabled={resetting}
                className="btn-press focus-ring rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-bg hover:brightness-110 disabled:opacity-50"
              >
                {resetting ? 'Sıfırlanıyor…' : 'Sıfırla'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showShortcuts && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="shortcuts-dialog-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) onToggleShortcuts(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
        >
          <div className="modal-enter overscroll-contain w-full max-w-sm rounded-xl border border-border bg-surface p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 id="shortcuts-dialog-title" className="text-base font-semibold text-text">
                Klavye Kısayolları
              </h2>
              <button
                type="button"
                aria-label="Kısayol penceresini kapat"
                onClick={() => onToggleShortcuts(false)}
                className="btn-press focus-ring rounded-md p-1 text-text-muted hover:bg-surface-2 hover:text-text"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <dl className="mt-3 space-y-2 text-xs">
              {[
                ['1 / 2', 'Teknisyen / Depo panelini çevrimdışı ↔ çevrimiçi'],
                ['I', 'Sync Inspector panelini aç / daralt'],
                ['L', 'Sync günlüğünü aç / kapat'],
                ['Shift + R', 'Demoyu sıfırla'],
                ['?', 'Bu yardım penceresi'],
              ].map(([key, desc]) => (
                <div key={key} className="flex items-center justify-between gap-3">
                  <dt className="font-mono-num rounded border border-border bg-surface-2 px-2 py-0.5 text-text">
                    {key}
                  </dt>
                  <dd className="text-right text-text-muted">{desc}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </>
  );
}
