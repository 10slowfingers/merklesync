import {
  conflictCacheKey,
  isConflicted,
  parseFieldNote,
  validateActions,
  type CatalogEntry,
  type Mutation,
  type Replica,
  type WorkOrder,
} from '@merklesync/core';

export interface MergeInputVersion {
  text: string;
  author: string;
  wallTime: number;
}

export interface SemanticMergeRequest {
  workOrder: { title: string; location: string };
  versions: MergeInputVersion[];
}

export interface SemanticMergeResult {
  merged: string;
  mergedBy: 'ai' | 'rule';
}

export interface ParseVoiceNoteResult {
  actions: Mutation[];
  source: 'ai' | 'rule';
}

export interface AIConfig {
  provider?: string;
  apiKey?: string;
  model?: string;
}

export type LLMJsonCaller = (prompt: string) => Promise<Record<string, unknown>>;

function formatTime(wallTime: number): string {
  const d = new Date(wallTime);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function ruleBasedMerge(versions: MergeInputVersion[]): string {
  const sorted = [...versions].sort((a, b) => a.wallTime - b.wallTime);
  const seenText = new Set<string>();
  const lines: string[] = [];

  for (const v of sorted) {
    const clean = v.text.trim();
    if (!clean || seenText.has(clean)) continue;
    seenText.add(clean);
    lines.push(`• [${v.author} ${formatTime(v.wallTime)}] ${clean}`);
  }

  return lines.join('\n');
}

async function callLLMJson(config: AIConfig, prompt: string): Promise<Record<string, unknown>> {
  const apiKey = config.apiKey;
  if (!apiKey) throw new Error('Missing AI_API_KEY');
  const provider = (config.provider ?? 'openai').toLowerCase();
  const signal = AbortSignal.timeout(5_000);

  if (provider === 'gemini') {
    const model = config.model ?? 'gemini-4-hydrogen';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal,
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: 'low' },
        },
      }),
    });
    if (!resp.ok) throw new Error(`Gemini error ${resp.status}`);
    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
    return JSON.parse(raw) as Record<string, unknown>;
  }

  const model = config.model ?? 'gpt-4o-mini';
  const resp = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    signal,
    body: JSON.stringify({
      model,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!resp.ok) throw new Error(`OpenAI error ${resp.status}`);
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const raw = data.choices?.[0]?.message?.content ?? '{}';
  return JSON.parse(raw) as Record<string, unknown>;
}

export class AIService {
  private readonly config: AIConfig;
  private readonly llmCaller: LLMJsonCaller;

  constructor(config?: AIConfig, llmCaller?: LLMJsonCaller) {
    this.config = config ?? {
      provider: process.env.AI_PROVIDER,
      apiKey: process.env.AI_API_KEY,
      model: process.env.AI_MODEL,
    };
    this.llmCaller = llmCaller ?? ((prompt) => callLLMJson(this.config, prompt));
  }

  async semanticMerge(req: SemanticMergeRequest): Promise<SemanticMergeResult> {
    const fallback = ruleBasedMerge(req.versions);
    if (!this.config.apiKey || req.versions.length === 0) {
      return { merged: fallback, mergedBy: 'rule' };
    }

    const minLength = Math.min(...req.versions.map((v) => v.text.trim().length));
    const prompt = [
      'Sen bir saha servis raporu birleştirme asistanısın.',
      'Aşağıdaki eşzamanlı yazılmış saha notlarını bilgi kaybı olmadan, yeni bilgi eklemeden, çelişkileri açıkça belirterek kısa ve tutarlı tek bir Türkçe saha raporunda birleştir.',
      `İş Emri: ${req.workOrder.title} (${req.workOrder.location})`,
      'Notlar:',
      ...req.versions.map((v, i) => `${i + 1}. [${v.author} ${formatTime(v.wallTime)}]: ${v.text}`),
      'JSON yanıt ver: {"merged": "..."}',
    ].join('\n');

    try {
      const json = await this.llmCaller(prompt);
      const merged = typeof json.merged === 'string' ? json.merged.trim() : '';
      if (!merged || merged.length < minLength) {
        return { merged: fallback, mergedBy: 'rule' };
      }
      return { merged, mergedBy: 'ai' };
    } catch {
      return { merged: fallback, mergedBy: 'rule' };
    }
  }

  async parseVoiceNote(
    text: string,
    catalog: CatalogEntry[],
    workOrderId: string,
  ): Promise<ParseVoiceNoteResult> {
    const ruleResult = parseFieldNote(text, catalog, workOrderId);
    if (!this.config.apiKey) {
      return { actions: ruleResult.actions, source: 'rule' };
    }

    const catalogHint = catalog
      .slice(0, 20)
      .map((c) => `${c.sku}: ${c.name} (${c.unit ?? 'adet'})`)
      .join(', ');

    const prompt = [
      'Teknisyenin Türkçe saha notunu yapılandırılmış CRDT mutasyonlarına dönüştür.',
      `İş Emri ID: ${workOrderId}`,
      `Parça Kataloğu: ${catalogHint}`,
      `Not: ${text}`,
      'JSON döndür: {"actions": [{"type":"inventory.adjust","sku":"...","delta":-2}, {"type":"workOrder.setStatus","id":"wo:...","status":"done"}, {"type":"workOrder.writeNote","id":"wo:...","text":"..."}]}',
    ].join('\n');

    try {
      const json = await this.llmCaller(prompt);
      const actions = validateActions(json.actions, catalog);
      if (actions.length === 0) {
        return { actions: ruleResult.actions, source: 'rule' };
      }
      return { actions, source: 'ai' };
    } catch {
      return { actions: ruleResult.actions, source: 'rule' };
    }
  }
}

export class AIMergeQueue {
  private readonly seenKeys = new Set<string>();
  private readonly inFlight = new Map<string, Promise<void>>();

  constructor(
    private readonly replica: Replica,
    private readonly ai: AIService,
    private readonly getPeerLabels: () => Record<string, string>,
    private readonly onResolved: (updated: WorkOrder) => void,
  ) {}

  clear(): void {
    this.seenKeys.clear();
    this.inFlight.clear();
  }

  enqueue(wo: WorkOrder): Promise<void> {
    if (!isConflicted(wo.notes)) {
      return Promise.resolve();
    }

    const key = `${wo.id}::${conflictCacheKey(wo.notes.values)}`;
    const existingTask = this.inFlight.get(key);
    if (existingTask) return existingTask;
    if (this.seenKeys.has(key)) return Promise.resolve();

    this.seenKeys.add(key);
    const snapshotVersions = [...wo.notes.values];

    const task = (async () => {
      try {
        const labels = this.getPeerLabels();
        const result = await this.ai.semanticMerge({
          workOrder: {
            title: wo.title.value,
            location: wo.location.value,
          },
          versions: snapshotVersions.map((v) => ({
            text: v.text,
            author: labels[v.dot[0]] ?? v.dot[0],
            wallTime: v.hlc.wallTime,
          })),
        });

        const current = this.replica.get(wo.id);
        if (!current || current.type !== 'workOrder' || !isConflicted(current.notes)) {
          return;
        }

        const currentKey = `${current.id}::${conflictCacheKey(current.notes.values)}`;
        if (currentKey !== key) {
          // Another concurrent edit arrived while merging; process the new dot-set instead.
          void this.enqueue(current);
          return;
        }

        const updated = this.replica.apply({
          type: 'workOrder.writeNote',
          id: wo.id,
          text: result.merged,
          mergedFrom: snapshotVersions,
          mergedBy: result.mergedBy,
        }) as WorkOrder;

        this.onResolved(updated);
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, task);
    return task;
  }
}
