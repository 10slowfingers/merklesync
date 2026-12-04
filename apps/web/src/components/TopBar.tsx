import { useState } from 'react';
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
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border bg-surface px-4">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-2 text-sm font-semibold tracking-tight text-text">
            <span className="text-primary">◆</span> MerkleSync
          </span>

          <label className="flex items-center gap-2 text-xs text-text-muted">
            <span className="hidden sm:inline">Senaryo:</span>
            <select
              aria-label="Senaryo seçici"
              value={scenario}
              onChange={(e) => {
                const next = e.target.value as DemoScenario;
                if (next !== scenario) setConfirmTarget(next);
              }}
              className="rounded-lg border border-border bg-surface-2 px-2.5 py-1 text-xs font-medium text-text focus:outline-2 focus:outline-primary"
            >
              {(Object.keys(SCENARIO_LABELS) as DemoScenario[]).map((key) => (
                <option key={key} value={key}>
                  {SCENARIO_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex items-center gap-3">
          <div
            className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
              serverConnected
                ? 'border-synced/40 bg-synced/10 text-synced'
                : 'border-offline/40 bg-offline/10 text-offline'
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            <span>
              {serverConnected
                ? `Bağlı · ${Math.max(1, peerCount)} düğüm`
                : 'Sunucuya ulaşılamıyor — yerel çalışılıyor'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setConfirmTarget(scenario)}
            className="flex items-center gap-1.5 rounded-lg border border-border bg-surface-2 px-2.5 py-1 text-xs font-medium text-text hover:border-primary/60 focus:outline-2 focus:outline-primary"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Demoyu Sıfırla</span>
          </button>

          <button
            type="button"
            aria-label="Klavye kısayolları"
            onClick={() => onToggleShortcuts(!showShortcuts)}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-surface-2 text-text-muted hover:text-text focus:outline-2 focus:outline-primary"
          >
            <HelpCircle className="h-4 w-4" />
          </button>
        </div>
      </header>

      {confirmTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-sm rounded-xl border border-border bg-surface p-5">
            <h2 className="text-base font-semibold text-text">Demoyu Sıfırla</h2>
            <p className="mt-2 text-sm text-text-muted">
              <strong className="text-text">{SCENARIO_LABELS[confirmTarget]}</strong> senaryosu için
              sunucu ve tüm yerel tarayıcı verileri sıfırlanacak. Devam edilsin mi?
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                disabled={resetting}
                className="rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-xs font-medium text-text"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmReset()}
                disabled={resetting}
                className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-bg"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-sm rounded-xl border border-border bg-surface p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-text">Klavye Kısayolları</h2>
              <button
                type="button"
                onClick={() => onToggleShortcuts(false)}
                className="rounded p-1 text-text-muted hover:text-text"
              >
                <X className="h-4 w-4" />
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
