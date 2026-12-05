import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Boxes, ClipboardList, RefreshCw } from 'lucide-react';
import type { DemoScenario } from '@merklesync/core';
import { ReplicaPanel } from './components/ReplicaPanel.js';
import { SyncInspector } from './components/SyncInspector.js';
import { TopBar } from './components/TopBar.js';
import { IdbAdapter } from './replica/idbAdapter.js';
import { ReplicaStore } from './replica/store.js';
import { InspectorClient } from './transport/inspectorClient.js';
import { SyncClient } from './transport/syncClient.js';

function useUrlMode() {
  return useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const node = params.get('node');
    const label = params.get('label');
    return {
      singleNodeId: node && node.trim().length > 0 ? node.trim() : null,
      singleLabel: label && label.trim().length > 0 ? label.trim() : null,
    };
  }, []);
}

export function App() {
  const { singleNodeId, singleLabel } = useUrlMode();
  const [scenario, setScenario] = useState<DemoScenario>('saha');
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [mobileTab, setMobileTab] = useState<'jobs' | 'stock' | 'sync'>('jobs');

  const runtime = useMemo(() => {
    if (singleNodeId) {
      const store = new ReplicaStore(
        singleNodeId,
        singleLabel ?? `Ekip (${singleNodeId})`,
        new IdbAdapter(singleNodeId),
      );
      const client = new SyncClient(store);
      const inspector = new InspectorClient();
      return {
        mode: 'single' as const,
        stores: [{ store, client, icon: 'tech' as const }],
        inspector,
      };
    }

    const techStore = new ReplicaStore('tech-1', 'Saha Teknisyeni', new IdbAdapter('tech-1'));
    const depotStore = new ReplicaStore('depot-1', 'Merkez Depo', new IdbAdapter('depot-1'));
    return {
      mode: 'split' as const,
      stores: [
        { store: techStore, client: new SyncClient(techStore), icon: 'tech' as const },
        { store: depotStore, client: new SyncClient(depotStore), icon: 'depot' as const },
      ],
      inspector: new InspectorClient(),
    };
  }, [singleNodeId, singleLabel]);

  useEffect(() => {
    let active = true;
    void (async () => {
      for (const { store, client } of runtime.stores) {
        await store.init();
        if (!active) return;
        client.start();
      }
      runtime.inspector.start();
    })();

    return () => {
      active = false;
      for (const { client } of runtime.stores) {
        client.dispose();
      }
      runtime.inspector.dispose();
    };
  }, [runtime]);

  // Listen to browser real network events in single-client mode
  useEffect(() => {
    if (runtime.mode !== 'single') return;
    const target = runtime.stores[0];
    if (!target) return;

    const handleOnline = () => target.client.setOnline(true);
    const handleOffline = () => target.client.setOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [runtime]);

  // Presentation keyboard shortcuts
  useEffect(() => {
    if (runtime.mode !== 'split') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === '1' && runtime.stores[0]) {
        const cur = runtime.stores[0].store.getSnapshot().online;
        runtime.stores[0].client.setOnline(!cur);
      } else if (e.key === '2' && runtime.stores[1]) {
        const cur = runtime.stores[1].store.getSnapshot().online;
        runtime.stores[1].client.setOnline(!cur);
      } else if (e.key.toLowerCase() === 'i') {
        setInspectorCollapsed((c) => !c);
      } else if (e.key.toLowerCase() === 'l') {
        setInspectorCollapsed(false);
        setShowLogs((s) => !s);
      } else if (e.shiftKey && e.key.toLowerCase() === 'r') {
        void handleResetDemo(scenario);
      } else if (e.key === '?') {
        setShowShortcuts((s) => !s);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const inspectorSnap = useSyncExternalStore(
    runtime.inspector.subscribe,
    runtime.inspector.getSnapshot,
  );
  const firstSnap = useSyncExternalStore(
    runtime.stores[0]!.store.subscribe,
    runtime.stores[0]!.store.getSnapshot,
  );

  async function handleResetDemo(nextScenario: DemoScenario) {
    setScenario(nextScenario);
    await fetch('/api/demo/reset', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: nextScenario }),
    });
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-bg text-text">
      <TopBar
        scenario={scenario}
        serverConnected={inspectorSnap.connected}
        peerCount={Object.keys(firstSnap.peers).length}
        onResetDemo={handleResetDemo}
        showShortcuts={showShortcuts}
        onToggleShortcuts={setShowShortcuts}
      />

      {runtime.mode === 'split' ? (
        <>
          <main className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-border md:grid-cols-2 md:divide-x md:divide-y-0">
            {runtime.stores.map(({ store, client, icon }) => (
              <ReplicaPanel key={store.nodeId} store={store} client={client} icon={icon} />
            ))}
          </main>

          <SyncInspector
            stores={runtime.stores.map(({ store, client }) => ({ store, client }))}
            inspector={runtime.inspector}
            collapsed={inspectorCollapsed}
            onToggleCollapse={() => setInspectorCollapsed((c) => !c)}
            showLogs={showLogs}
            onToggleLogs={() => setShowLogs((s) => !s)}
          />
        </>
      ) : (
        <>
          <main className="flex min-h-0 flex-1 flex-col">
            {mobileTab === 'sync' ? (
              <div className="overscroll-contain flex-1 overflow-y-auto">
                <SyncInspector
                  stores={runtime.stores.map(({ store, client }) => ({ store, client }))}
                  inspector={runtime.inspector}
                  collapsed={false}
                  onToggleCollapse={() => {}}
                  showLogs={true}
                  onToggleLogs={() => {}}
                />
              </div>
            ) : (
              <ReplicaPanel
                store={runtime.stores[0]!.store}
                client={runtime.stores[0]!.client}
                icon="tech"
                hideInventory={mobileTab === 'jobs'}
                hideWorkOrders={mobileTab === 'stock'}
              />
            )}
          </main>

          <nav
            aria-label="Alt gezinme"
            className="flex min-h-14 shrink-0 border-t border-border bg-chrome pb-[env(safe-area-inset-bottom)]"
          >
            {[
              { id: 'jobs' as const, label: 'İşler', Icon: ClipboardList },
              { id: 'stock' as const, label: 'Stok', Icon: Boxes },
              { id: 'sync' as const, label: 'Senkron', Icon: RefreshCw },
            ].map(({ id, label, Icon }) => {
              const active = mobileTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setMobileTab(id)}
                  className={`btn-press focus-ring relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs ${
                    active ? 'text-primary' : 'text-text-muted hover:text-text'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 h-0.5 w-8 rounded-full bg-primary"
                    />
                  )}
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </>
      )}
    </div>
  );
}
