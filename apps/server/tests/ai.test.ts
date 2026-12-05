import {
  Replica,
  getConflicts,
  type CatalogEntry,
  type WorkOrder,
} from '@merklesync/core';
import { describe, expect, it, vi } from 'vitest';
import { AIMergeQueue, AIService, ruleBasedMerge } from '../src/ai/service.js';

describe('ruleBasedMerge', () => {
  it('sorts versions chronologically, deduplicates identical text, and preserves distinct facts', () => {
    const merged = ruleBasedMerge([
      { text: 'Conta tedarikçisi değişti.', author: 'Merkez Depo', wallTime: 1_765_000_200_000 },
      { text: 'Ana vanada sızıntı var.', author: 'Saha Teknisyeni', wallTime: 1_765_000_100_000 },
      { text: 'Ana vanada sızıntı var.', author: 'Saha Teknisyeni 2', wallTime: 1_765_000_150_000 },
    ]);

    const lines = merged.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Saha Teknisyeni');
    expect(lines[0]).toContain('Ana vanada sızıntı var.');
    expect(lines[1]).toContain('Merkez Depo');
    expect(lines[1]).toContain('Conta tedarikçisi değişti.');
  });
});

describe('AIService', () => {
  it('falls back to ruleBasedMerge when API key is missing', async () => {
    const ai = new AIService({});
    const res = await ai.semanticMerge({
      workOrder: { title: 'Kazan dairesi', location: 'B2' },
      versions: [
        { text: 'Ana vanada sızıntı var, basınç düşüyor.', author: 'Teknisyen', wallTime: 1_765_000_100_000 },
        { text: 'Conta tedarikçisi değişti, yarın kontrol edilmeli.', author: 'Depo', wallTime: 1_765_000_200_000 },
      ],
    });

    expect(res.mergedBy).toBe('rule');
    expect(res.merged).toContain('Ana vanada sızıntı var, basınç düşüyor.');
    expect(res.merged).toContain('Conta tedarikçisi değişti, yarın kontrol edilmeli.');
  });

  it('rejects too-short LLM responses and falls back to ruleBasedMerge', async () => {
    const ai = new AIService(
      { apiKey: 'test-key', provider: 'openai' },
      async () => ({ merged: 'ok' }),
    );
    const res = await ai.semanticMerge({
      workOrder: { title: 'Kazan dairesi', location: 'B2' },
      versions: [
        { text: 'Ana vanada sızıntı var, basınç düşüyor.', author: 'Teknisyen', wallTime: 1_765_000_100_000 },
        { text: 'Conta tedarikçisi değişti.', author: 'Depo', wallTime: 1_765_000_200_000 },
      ],
    });

    expect(res.mergedBy).toBe('rule');
    expect(res.merged).toContain('Ana vanada sızıntı var, basınç düşüyor.');
  });

  it('parses field notes via rule fallback and validates LLM actions', async () => {
    const catalog: CatalogEntry[] = [
      { sku: 'conta', name: 'Conta DN50', unit: 'adet', aliases: ['conta'] },
    ];
    const aiNoKey = new AIService({});
    const ruleRes = await aiNoKey.parseVoiceNote(
      '2 adet conta kullandım, tamamlandı',
      catalog,
      'wo:1042',
    );
    expect(ruleRes.source).toBe('rule');
    expect(ruleRes.actions).toContainEqual({ type: 'inventory.adjust', sku: 'conta', delta: -2 });

    const aiWithKey = new AIService(
      { apiKey: 'test-key' },
      async () => ({
        actions: [
          { type: 'inventory.adjust', sku: 'conta', delta: -2 },
          { type: 'inventory.adjust', sku: 'invalid-sku', delta: -99 },
        ],
      }),
    );
    const aiRes = await aiWithKey.parseVoiceNote('2 conta', catalog, 'wo:1042');
    expect(aiRes.source).toBe('ai');
    expect(aiRes.actions).toEqual([{ type: 'inventory.adjust', sku: 'conta', delta: -2 }]);
  });

  it('sends thinkingLevel low and json responseMimeType for Gemini provider', async () => {
    const captured: { body?: Record<string, unknown> } = {};
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      captured.body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      merged: 'Ana vanada sızıntı var ve tedarikçi değişti.',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const ai = new AIService({
        provider: 'gemini',
        apiKey: 'k',
        model: 'gemini-4-hydrogen',
      });
      const res = await ai.semanticMerge({
        workOrder: { title: 'Vana', location: 'B2' },
        versions: [
          { text: 'Ana vanada sızıntı var.', author: 'Teknisyen', wallTime: 1_765_000_100_000 },
          { text: 'Tedarikçi değişti.', author: 'Depo', wallTime: 1_765_000_200_000 },
        ],
      });

      expect(res.mergedBy).toBe('ai');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const genCfg = captured.body?.generationConfig as Record<string, unknown> | undefined;
      expect(genCfg?.responseMimeType).toBe('application/json');
      expect(genCfg?.thinkingConfig).toEqual({ thinkingLevel: 'low' });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('AIMergeQueue single-writer deduplication', () => {
  it('merges a conflict dot-set exactly once and handles new concurrent conflicts', async () => {
    let time = 1_765_000_000_000;
    const server = new Replica('server', () => (time += 10));
    const tech = new Replica('tech', () => (time += 10));
    const depot = new Replica('depot', () => (time += 10));

    server.apply({
      type: 'workOrder.create',
      id: 'wo:1042',
      title: 'Kazan dairesi',
      location: 'B2',
      assignee: 'Mehmet',
      initialNote: 'Başlangıç',
    });
    tech.mergeRemote(server.all());
    depot.mergeRemote(server.all());

    tech.apply({ type: 'workOrder.writeNote', id: 'wo:1042', text: 'Vanada sızıntı var.' });
    depot.apply({ type: 'workOrder.writeNote', id: 'wo:1042', text: 'Tedarikçi değişti.' });

    server.mergeRemote(tech.all());
    server.mergeRemote(depot.all());

    const semanticMergeSpy = vi.fn(async () => ({
      merged: 'Vanada sızıntı var; tedarikçi değişti.',
      mergedBy: 'ai' as const,
    }));
    const onResolved = vi.fn();

    const queue = new AIMergeQueue(
      server,
      { semanticMerge: semanticMergeSpy } as unknown as AIService,
      () => ({ tech: 'Saha Teknisyeni', depot: 'Merkez Depo' }),
      onResolved,
    );

    const wo = server.get('wo:1042') as WorkOrder;
    await Promise.all([queue.enqueue(wo), queue.enqueue(wo), queue.enqueue(wo)]);

    expect(semanticMergeSpy).toHaveBeenCalledTimes(1);
    expect(onResolved).toHaveBeenCalledTimes(1);

    const resolved = server.get('wo:1042') as WorkOrder;
    expect(getConflicts(resolved)).toEqual([]);
    expect(resolved.notes.values[0]!.text).toBe('Vanada sızıntı var; tedarikçi değişti.');
    expect(resolved.notes.values[0]!.mergedFrom).toHaveLength(2);
    expect(resolved.notes.values[0]!.mergedBy).toBe('ai');

    // New concurrent conflict on same WorkOrder triggers a fresh merge
    const branch1 = new Replica('b1', () => (time += 10));
    const branch2 = new Replica('b2', () => (time += 10));
    branch1.mergeRemote([resolved]);
    branch2.mergeRemote([resolved]);
    branch1.apply({ type: 'workOrder.writeNote', id: 'wo:1042', text: 'Basınç tekrar düştü.' });
    branch2.apply({ type: 'workOrder.writeNote', id: 'wo:1042', text: 'Yedek parça yolda.' });

    server.mergeRemote(branch1.all());
    server.mergeRemote(branch2.all());
    await queue.enqueue(server.get('wo:1042') as WorkOrder);

    expect(semanticMergeSpy).toHaveBeenCalledTimes(2);
    expect(getConflicts(server.get('wo:1042')!)).toEqual([]);
  });
});
