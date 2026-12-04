import {
  Replica,
  type CatalogEntry,
  type DemoScenario,
  type SyncRecord,
  type WorkOrderStatus,
} from '@merklesync/core';

const SEED_BASE_TIME = 1_765_000_000_000;

interface ScenarioConfig {
  featuredWorkOrder: {
    id: string;
    title: string;
    location: string;
    assignee: string;
    status: WorkOrderStatus;
    initialNote: string;
  };
  workOrderTitles: string[];
  locations: string[];
  assignees: string[];
  parts: Array<{ sku: string; name: string; unit: string; qty: number }>;
}

const SCENARIOS: Record<DemoScenario, ScenarioConfig> = {
  saha: {
    featuredWorkOrder: {
      id: 'wo:1042',
      title: 'Kazan dairesi vana arızası',
      location: 'Kazan Dairesi B2',
      assignee: 'Mehmet K.',
      status: 'inProgress',
      initialNote: 'Haftalık kontrol yapıldı.',
    },
    workOrderTitles: [
      'Kazan dairesi pompa sızıntı kontrolü',
      'Asansör makine dairesi röle bakımı',
      'Bodrum hidrofor basınç ayarı',
      'Chiller hattı termostat kalibrasyonu',
      'Jeneratör soğutma devresi kontrolü',
    ],
    locations: ['Kazan Dairesi B2', 'Makine Dairesi -2', 'Bodrum Kat B3', 'Asansör Kuyusu A', 'Isı Merkezi'],
    assignees: ['Mehmet K.', 'Ayşe T.', 'Burak D.', 'Zeynep S.'],
    parts: [
      { sku: 'conta', name: 'Conta DN50', unit: 'adet', qty: 10 },
      { sku: 'vana', name: 'Küresel Vana 1"', unit: 'adet', qty: 4 },
      { sku: 'manometre', name: 'Basınç Manometresi', unit: 'adet', qty: 7 },
      { sku: 'kablo', name: 'NYM Kablo 3x2.5', unit: 'metre', qty: 45 },
      { sku: 'filtre', name: 'Pislik Tutucu Filtre', unit: 'adet', qty: 12 },
      { sku: 'rulman', name: 'SKF Rulman 6205', unit: 'adet', qty: 8 },
    ],
  },
  depo: {
    featuredWorkOrder: {
      id: 'wo:1042',
      title: 'C-Blok raf barkod ve stok sayımı',
      location: 'Depo Koridor C-14',
      assignee: 'Selim Y.',
      status: 'inProgress',
      initialNote: 'Üst raf sayımı başladı.',
    },
    workOrderTitles: [
      'Soğuk hava deposu kapı contası kontrolü',
      'Rampa 3 forklift şarj istasyonu bakımı',
      'Palet rafı ankraj civata kontrolü',
      'Sevkiyat alanı el terminali eşleştirme',
      'Yangın sprinkler hat basınç denetimi',
    ],
    locations: ['Depo Koridor A-04', 'Depo Koridor C-14', 'Rampa 3', 'Yükleme Alanı B', 'Asma Kat Depo'],
    assignees: ['Selim Y.', 'Elif A.', 'Kerem B.', 'Nazlı M.'],
    parts: [
      { sku: 'conta', name: 'Conta DN50', unit: 'adet', qty: 10 },
      { sku: 'etiket', name: 'Termal Raf Etiketi', unit: 'paket', qty: 24 },
      { sku: 'strech', name: 'Palet Streç Film', unit: 'adet', qty: 18 },
      { sku: 'kablo', name: 'NYM Kablo 3x2.5', unit: 'metre', qty: 60 },
      { sku: 'civata', name: 'Ankraj Civata M12', unit: 'adet', qty: 120 },
      { sku: 'vana', name: 'Küresel Vana 1"', unit: 'adet', qty: 6 },
    ],
  },
  enerji: {
    featuredWorkOrder: {
      id: 'wo:1042',
      title: 'Trafo T-12 yağ sızıntısı ve buşing bakımı',
      location: 'Kırsal Trafo Merkezi T-12',
      assignee: 'Hakan Ö.',
      status: 'inProgress',
      initialNote: 'Primer taraf izolasyon ölçüldü.',
    },
    workOrderTitles: [
      'Baz istasyonu akü grubu değişimi',
      'Yeraltı kablo menholü su tahliyesi',
      'Kesici mekanizma yay kurma kontrolü',
      'OG sigorta ve parafudr değişimi',
      'Topraklama direnci ölçümü',
    ],
    locations: ['Trafo Merkezi T-12', 'Menhol M-08', 'Baz İstasyonu K-4', 'Şalt Sahası B', 'Kırsal Hat Fider 3'],
    assignees: ['Hakan Ö.', 'Deniz Ç.', 'Emre K.', 'Seda P.'],
    parts: [
      { sku: 'conta', name: 'Conta DN50', unit: 'adet', qty: 10 },
      { sku: 'sigorta', name: 'OG Buşon Sigorta 63A', unit: 'adet', qty: 9 },
      { sku: 'kablo', name: 'NYM Kablo 3x2.5', unit: 'metre', qty: 80 },
      { sku: 'klemens', name: 'Bara Klemens Seti', unit: 'adet', qty: 15 },
      { sku: 'vana', name: 'Küresel Vana 1"', unit: 'adet', qty: 5 },
      { sku: 'aku', name: 'VRLA Bakım Aküsü 12V', unit: 'adet', qty: 6 },
    ],
  },
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateScenarioRecords(scenario: DemoScenario): SyncRecord[] {
  const cfg = SCENARIOS[scenario];
  let clockOffset = 0;
  const replica = new Replica('seed', () => SEED_BASE_TIME + (clockOffset += 100));
  const seedNum = scenario === 'saha' ? 101 : scenario === 'depo' ? 202 : 303;
  const rng = mulberry32(seedNum);

  // Featured work order (#1042)
  replica.apply({
    type: 'workOrder.create',
    ...cfg.featuredWorkOrder,
  });

  // Remaining 149 work orders (total 150)
  const statuses: WorkOrderStatus[] = ['open', 'inProgress', 'done', 'cancelled'];
  for (let i = 1; i < 150; i++) {
    const id = `wo:${2000 + i}`;
    const title = `${cfg.workOrderTitles[i % cfg.workOrderTitles.length]!} #${2000 + i}`;
    const location = cfg.locations[i % cfg.locations.length]!;
    const assignee = cfg.assignees[i % cfg.assignees.length]!;
    const status = statuses[Math.floor(rng() * 3)]!; // mostly open/inProgress/done
    replica.apply({
      type: 'workOrder.create',
      id,
      title,
      location,
      assignee,
      status,
      initialNote: 'Planlı periyodik saha kaydı oluşturuldu.',
    });
  }

  // Featured inventory items
  for (const part of cfg.parts) {
    replica.apply({
      type: 'inventory.create',
      sku: part.sku,
      name: part.name,
      unit: part.unit,
      initialQty: part.qty,
    });
  }

  // Remaining inventory items to reach 850 inventory items (1,000 total records)
  const catalogUnits = ['adet', 'metre', 'kg', 'paket'];
  const prefixes = ['Civata', 'Somun', 'Röle', 'Sensör', 'Kelepçe', 'Boru', 'Conta', 'Kablo'];
  for (let i = cfg.parts.length; i < 850; i++) {
    const sku = `part-${String(i).padStart(4, '0')}`;
    const prefix = prefixes[i % prefixes.length]!;
    const unit = catalogUnits[i % catalogUnits.length]!;
    const qty = 5 + Math.floor(rng() * 95);
    replica.apply({
      type: 'inventory.create',
      sku,
      name: `${prefix} Tip-${i}`,
      unit,
      initialQty: qty,
    });
  }

  return replica.all();
}

export function getCatalogFromReplica(replica: Replica): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  for (const rec of replica.all()) {
    if (rec.type !== 'inventory') continue;
    const sku = rec.id.slice(4);
    const aliases = [sku];
    if (sku === 'conta') aliases.push('conta', 'contayı', 'contalar');
    if (sku === 'kablo') aliases.push('kablo', 'kabloyu');
    if (sku === 'vana') aliases.push('vana', 'vanayı');
    entries.push({
      sku,
      name: rec.name.value,
      unit: rec.unit.value,
      aliases,
    });
  }
  return entries;
}
