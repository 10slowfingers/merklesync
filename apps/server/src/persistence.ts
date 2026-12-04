import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { HLC, Replica, ReplicaSnapshot, SyncRecord } from '@merklesync/core';

interface PersistedFile {
  hlc: HLC;
  records: SyncRecord[];
}

export function saveSnapshot(filePath: string, replica: Replica): void {
  const dir = dirname(filePath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  const payload: PersistedFile = {
    hlc: replica.hlc.state(),
    records: replica.all(),
  };
  const tmpPath = `${filePath}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
  renameSync(tmpPath, filePath);
}

export function loadSnapshot(filePath: string): ReplicaSnapshot | null {
  if (!existsSync(filePath)) return null;
  try {
    const raw = readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedFile>;
    if (!parsed || !Array.isArray(parsed.records) || !parsed.hlc) {
      return null;
    }
    return {
      hlc: parsed.hlc,
      records: parsed.records,
    };
  } catch {
    return null;
  }
}
