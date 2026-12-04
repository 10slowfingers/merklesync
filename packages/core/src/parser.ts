import type { WorkOrderStatus } from './records.js';
import type { Mutation } from './replica.js';

export interface CatalogEntry {
  sku: string;
  name: string;
  unit?: string;
  aliases?: string[];
}

export interface ParseFieldNoteResult {
  actions: Mutation[];
  unparsed: string;
  source: 'rule';
}

const NUMBER_WORDS: Record<string, number> = {
  bir: 1,
  iki: 2,
  üç: 3,
  uc: 3,
  dört: 4,
  dort: 4,
  beş: 5,
  bes: 5,
  altı: 6,
  alti: 6,
  yedi: 7,
  sekiz: 8,
  dokuz: 9,
  on: 10,
};

const UNIT_WORDS = '(?:adet|tane|metre|m|kg|kilogram|litre|lt|paket|kutu)';
const ADD_VERBS = ['ekledim', 'eklendi', 'getirdim', 'aldım', 'aldim', 'girdi', 'stokta'];
const DONE_KEYWORDS = ['değiştirdim', 'degistirdim', 'tamamlandı', 'tamamlandi', 'tamamladım', 'tamamladim', 'bitti', 'çözüldü', 'cozuldu', 'onardım', 'onardim'];
const IN_PROGRESS_KEYWORDS = ['başladım', 'basladim', 'devam ediyor', 'inceliyorum'];

function toTrLower(text: string): string {
  return text.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function catalogStems(entry: CatalogEntry): string[] {
  const rawTerms = [entry.sku, ...(entry.aliases ?? []), ...entry.name.split(/\s+/)];
  const stems = new Set<string>();
  for (const term of rawTerms) {
    const clean = toTrLower(term).replace(/[^a-zçğıöşü0-9]/g, '');
    if (clean.length >= 3) {
      stems.add(clean);
    }
  }
  return Array.from(stems);
}

function parseNumberToken(token: string): number | null {
  if (/^\d+$/.test(token)) {
    const n = Number.parseInt(token, 10);
    return n > 0 && n <= 1000 ? n : null;
  }
  return NUMBER_WORDS[toTrLower(token)] ?? null;
}

const NUM_PATTERN = `\\d+|${Object.keys(NUMBER_WORDS).join('|')}`;

export function parseFieldNote(
  text: string,
  catalog: CatalogEntry[],
  workOrderId: string,
): ParseFieldNoteResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { actions: [], unparsed: '', source: 'rule' };
  }

  const actions: Mutation[] = [];
  const clauses = trimmed.split(/(?<=[,.;])\s+|\s+ve\s+/i);
  const remainingClauses: string[] = [];
  let detectedStatus: WorkOrderStatus | null = null;

  for (const rawClause of clauses) {
    const clause = rawClause.trim();
    if (!clause) continue;
    const lowerClause = toTrLower(clause);

    if (DONE_KEYWORDS.some((kw) => lowerClause.includes(kw))) {
      detectedStatus = 'done';
    } else if (!detectedStatus && IN_PROGRESS_KEYWORDS.some((kw) => lowerClause.includes(kw))) {
      detectedStatus = 'inProgress';
    }

    const isAddition = ADD_VERBS.some((v) => lowerClause.includes(v));
    let matchedInClause = false;

    for (const item of catalog) {
      const stems = catalogStems(item);
      if (stems.length === 0) continue;
      const stemPattern = stems.map(escapeRegex).join('|');
      const regex = new RegExp(
        `(?:^|\\s)(${NUM_PATTERN})\\s*(?:${UNIT_WORDS}\\s+)?(?:${stemPattern})[a-zçğıöşü]*`,
        'i',
      );
      const match = regex.exec(lowerClause);
      if (match && match[1]) {
        const qty = parseNumberToken(match[1]);
        if (qty !== null) {
          actions.push({
            type: 'inventory.adjust',
            sku: item.sku,
            delta: isAddition ? qty : -qty,
          });
          matchedInClause = true;
          break;
        }
      }
    }

    if (!matchedInClause) {
      remainingClauses.push(clause.replace(/[,.;]+$/, '').trim());
    }
  }

  if (detectedStatus) {
    actions.push({
      type: 'workOrder.setStatus',
      id: workOrderId,
      status: detectedStatus,
    });
  }

  const unparsed = remainingClauses.filter(Boolean).join(', ');
  if (unparsed.length > 0) {
    actions.push({
      type: 'workOrder.writeNote',
      id: workOrderId,
      text: unparsed,
    });
  }

  return { actions, unparsed, source: 'rule' };
}

/** Validates untrusted actions (e.g. from LLM) against catalog and bounds. */
export function validateActions(rawActions: unknown, catalog: CatalogEntry[]): Mutation[] {
  if (!Array.isArray(rawActions)) return [];
  const validSkus = new Set(catalog.map((c) => c.sku));
  const out: Mutation[] = [];

  for (const item of rawActions) {
    if (typeof item !== 'object' || item === null) continue;
    const a = item as Record<string, unknown>;

    if (a.type === 'inventory.adjust') {
      if (
        typeof a.sku === 'string' &&
        validSkus.has(a.sku) &&
        typeof a.delta === 'number' &&
        Number.isFinite(a.delta) &&
        a.delta !== 0 &&
        Math.abs(a.delta) <= 1000
      ) {
        out.push({ type: 'inventory.adjust', sku: a.sku, delta: Math.trunc(a.delta) });
      }
    } else if (a.type === 'workOrder.setStatus') {
      if (
        typeof a.id === 'string' &&
        a.id.startsWith('wo:') &&
        (a.status === 'open' || a.status === 'inProgress' || a.status === 'done' || a.status === 'cancelled')
      ) {
        out.push({ type: 'workOrder.setStatus', id: a.id, status: a.status });
      }
    } else if (a.type === 'workOrder.setField') {
      if (
        typeof a.id === 'string' &&
        a.id.startsWith('wo:') &&
        (a.field === 'title' || a.field === 'location' || a.field === 'assignee') &&
        typeof a.value === 'string' &&
        a.value.trim().length > 0
      ) {
        out.push({
          type: 'workOrder.setField',
          id: a.id,
          field: a.field,
          value: a.value.trim(),
        });
      }
    } else if (a.type === 'workOrder.writeNote') {
      if (typeof a.id === 'string' && a.id.startsWith('wo:') && typeof a.text === 'string' && a.text.trim().length > 0) {
        out.push({ type: 'workOrder.writeNote', id: a.id, text: a.text.trim() });
      }
    }
  }

  return out;
}
