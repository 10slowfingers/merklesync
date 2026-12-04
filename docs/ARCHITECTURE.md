# MerkleSync — Mimari Dokümanı

> **Durum:** Taslak v1 · **Kapsam:** 40 saatlik hackathon MVP'si
> **İlgili dokümanlar:** [Proje dokümantasyonu](./merklesync-dokumantasyon.md) (problem, demo, karar gerekçeleri — Bölüm 7) · [Arayüz tasarımı](./DESIGN.md)

---

## 1. Amaç ve Kapsam

MerkleSync, bağlantının koptuğu sahalarda (bodrum, makine dairesi, kırsal trafo) çalışan ekiplerin iş emri ve yedek parça stoğu verisini **cihazda** tutan; bağlantı geldiğinde **çakışmasız** ve **yalnızca değişen kısmı göndererek** senkronize eden bir motordur.

**Tasarım hedefleri (öncelik sırasıyla):**
1. **Sıfır veri kaybı:** Hiçbir yerel yazım sessizce silinmez veya ezilmez.
2. **Yakınsama (convergence):** Aynı güncellemeleri alan tüm replikalar, alış sırasından bağımsız olarak aynı duruma gelir.
3. **Offline tam işlevsellik:** Ağ yokken okuma, yazma, stok düşme ve saha notu ayrıştırma çalışır.
4. **Minimum bant genişliği:** Senkronizasyon maliyeti toplam veri boyutuyla değil, *değişen kayıt sayısıyla* orantılıdır.
5. **Demo güvenilirliği:** Harici servis (AI) olmadan da her akış çalışır.

**Kapsam dışı:** Kimlik doğrulama/yetkilendirme, çoklu kiracı (multi-tenant), uçtan uca şifreleme, kayıt silme, şema migrasyonları, P2P (istemciler arası doğrudan) senkronizasyon.

---

## 2. Sistem Bağlamı

```mermaid
flowchart LR
    subgraph Browser["Tarayıcı (apps/web)"]
        A["Replika A<br/>Saha Teknisyeni<br/>IndexedDB: merklesync-A"]
        B["Replika B<br/>Merkez Depo<br/>IndexedDB: merklesync-B"]
        SW["Service Worker<br/>(uygulama kabuğu)"]
    end
    subgraph Server["apps/server (Node.js)"]
        CH["Chaos Middleware"]
        S["Sunucu Replikası<br/>+ JSON snapshot"]
        AI["AI Servisi<br/>(LLM + kural tabanlı fallback)"]
    end
    LLM["LLM Sağlayıcısı<br/>(opsiyonel)"]

    A <-->|WebSocket| CH
    B <-->|WebSocket| CH
    CH <--> S
    S --> AI
    AI -.->|HTTPS, API key varsa| LLM
```

- **Topoloji:** Yıldız. Sunucu da bir replikadır; istemciler yalnızca sunucuyla konuşur.
- **Split-screen demoda** iki replika aynı sayfada ama tamamen bağımsızdır: ayrı `nodeId`, ayrı IndexedDB veritabanı, ayrı WebSocket bağlantısı.
- **Tek istemci modunda** (`/?node=A`) sayfada tek replika bulunur. Fiziksel cihaz ve Playwright testleri bu modu kullanır.

---

## 3. Repo Yapısı ve Teknoloji Yığını

```
merklesync/
├── package.json              # pnpm workspaces
├── pnpm-workspace.yaml
├── compose.yaml              # server + web servis orkestrasyonu
├── .dockerignore
├── packages/
│   └── core/                 # Saf TS, sıfır runtime bağımlılığı, senkron API
│       └── src/
│           ├── hlc.ts
│           ├── crdt/         # lww.ts, pncounter.ts, mvregister.ts
│           ├── records.ts    # WorkOrder, InventoryItem, mergeRecord, getConflicts
│           ├── canonical.ts  # deterministik JSON
│           ├── sha256.ts
│           ├── merkle.ts     # MerkleTree, diffTrees
│           ├── replica.ts    # Replika: kayıtlar + HLC + Merkle (depolamadan bağımsız)
│           ├── protocol.ts   # mesaj tipleri + doğrulayıcılar
│           └── parser.ts     # parseFieldNote, validateActions
├── apps/
│   ├── server/               # Fastify + @fastify/websocket
│   │   ├── Dockerfile
│   │   └── src/ (index.ts, sync.ts, chaos.ts, ai/, persistence.ts, demo.ts)
│   └── web/                  # React + Vite + Tailwind + idb + vite-plugin-pwa
│       ├── Dockerfile
│       ├── nginx.conf        # SPA + /api ve /ws reverse proxy
│       └── src/ (replica/, transport/, components/, scenarios/)
├── bruno/                    # Bruno CLI HTTP API test koleksiyonları
├── e2e/                      # Playwright
└── docs/
```

| Katman | Teknoloji | Neden |
|---|---|---|
| Dil | TypeScript (strict) | Core ile server/web arasında tip paylaşımı |
| Monorepo | pnpm workspaces | Kurulumu en hafif seçenek, ek bir build orkestratörüne gerek yok |
| Core test | Vitest | Vite ile aynı ekosistem, hızlı |
| API testi | Bruno CLI (`bru`) | Tekrarlanabilir HTTP uç nokta sözleşme testleri |
| Sunucu | Fastify + `@fastify/websocket` | HTTP endpoint'leri ve WebSocket aynı süreçte |
| Web | React + Vite + Tailwind CSS | Hızlı geliştirme |
| Yerel depolama | IndexedDB (`idb`) | Büyük veri, transaction desteği, F5'te kalıcılık |
| Offline kabuk | `vite-plugin-pwa` (Workbox) | Offline F5'te uygulamanın açılması |
| E2E | Playwright | Context başına offline simülasyonu |
| Konteyner | Docker + Docker Compose (Nginx) | Tek komutla kurulum, same-origin `/api` ve `/ws` proxy |

---

## 4. `packages/core`

Core hiçbir I/O yapmaz: ağ, disk ve zaman dışarıdan verilir. Saat `now()` fonksiyonu enjekte edilir, böylece testler deterministik çalışır. Tüm API senkrondur.

### 4.1 Hybrid Logical Clock (HLC)

```ts
type HLC = { wallTime: number; counter: number; nodeId: string };
```

| İşlem | Kural |
|---|---|
| `now()` | `pt = clock()`; `l' = max(l, pt)`; `l' === l` ise `c + 1`, değilse `c = 0` |
| `receive(remote)` | `l' = max(l, remote.l, pt)`; sayaç, eşit olan bileşenlere göre artırılır (standart HLC) |
| `compare(a, b)` | Sözlük sırası: `wallTime` → `counter` → `nodeId` |
| Serileştirme | `"<wallTime 15 hane>-<counter 5 hane>-<nodeId>"` — string karşılaştırması sıralamayı korur |

- **Saat sapması koruması:** `remote.wallTime > pt + 60 s` ise uyarı loglanır ama mesaj reddedilmez (demo güvenliği).
- **HLC'nin rolü:** Yalnızca **LWW'de kazananı belirler** ve not sürümlerinde zaman etiketi olarak kullanılır. Eşzamanlılık tespiti **Version Vector** ile yapılır (bkz. 4.2).

### 4.2 CRDT'ler

Tüm CRDT'ler *state-based*'dir ve `merge` işlemi **değişmeli, birleşmeli ve idempotent**tir. Bu sayede mesajların sırası, tekrarı veya kaybı (sonradan telafi edilmesi kaydıyla) sonucu etkilemez.

**`LWWRegister<T>`** — başlık, durum, atanan kişi
```ts
type LWW<T> = { value: T; hlc: HLC };
merge(a, b) = compare(a.hlc, b.hlc) >= 0 ? a : b
```

**`PNCounter`** — stok adedi
```ts
type PNCounter = { p: Record<NodeId, number>; n: Record<NodeId, number> };
value = Σp − Σn
increment(node, x): p[node] += x      decrement(node, x): n[node] += x
merge: her düğüm için p ve n ayrı ayrı max
```
Stok sıfırın altına düşebilir (PN-Counter bu kısıtı sağlayamaz). Arayüz negatif stokta uyarı gösterir.

**`MVRegister<string>`** — teşhis notları (Dotted Version Vector yaklaşımı)
```ts
type Dot = [NodeId, number];
type NoteVersion = { text: string; dot: Dot; hlc: HLC; mergedFrom?: NoteVersion[]; mergedBy?: 'ai' | 'rule' | 'manual' };
type MVRegister = { values: NoteVersion[]; vv: Record<NodeId, number> };
```
| İşlem | Kural |
|---|---|
| `write(node, text)` | `c = vv[node] + 1`; `values = [{ text, dot: [node, c], ... }]`; `vv[node] = c`. Yazan düğümün gördüğü tüm sürümler ezilir. |
| `merge(A, B)` | A'daki bir sürüm şu durumda tutulur: B'de de varsa **veya** B onu hiç görmemişse (`dot.counter > B.vv[dot.node]`). B için simetrik. Sonuçta `vv = max(A.vv, B.vv)`. Sürümler `dot`'a göre sıralanır (deterministik çıktı için). |
| Çakışma | `values.length > 1` |
| Çözüm | Çakışan sürümleri görmüş bir düğümün yeni bir `write` yapması. Bu düğüm genelde AI birleştirmesini yapan sunucudur; kullanıcının elle düzenlemesi de aynı etkiyi verir. |

`mergedFrom` alanı orijinal sürümleri saklar. Audit bilgisi verinin içinde taşındığı için her cihazdan, offline'da bile görülebilir.

### 4.3 Kayıt Modelleri

Tüm kayıtlar tek bir anahtar uzayında tutulur. Tip, ID önekinden anlaşılır.

```ts
type WorkOrder = {
  id: `wo:${string}`;
  type: 'workOrder';
  title: LWW<string>;
  location: LWW<string>;
  status: LWW<'open' | 'inProgress' | 'done' | 'cancelled'>;
  assignee: LWW<string>;
  notes: MVRegister;
};

type InventoryItem = {
  id: `inv:${string}`;   // inv:<sku>
  type: 'inventory';
  name: LWW<string>;
  unit: LWW<string>;      // adet, metre, kg
  qty: PNCounter;
};
```

- `mergeRecord(a, b)`: Kayıtlar alan alan birleştirilir. ID'ler eşleşmezse hata fırlatılır.
- `getConflicts(record)`: Çakışmadaki alanları döndürür (şu an yalnızca `notes`).
- **Silme yoktur;** iş emri `cancelled` durumuna alınır. Bu sayede tombstone ve çöp toplama gerekmez.

### 4.4 Canonical Serialization ve Hash

- `canonical(value)`: Nesne anahtarları sıralı, boşluksuz JSON üretir. Dizilerin sırası korunur; CRDT'ler dizilerini zaten deterministik sıralar. `undefined` alanlar yazılmaz.
- `sha256(string): string`: Saf TS implementasyonu, hex çıktı verir. `crypto.subtle` kullanılmaz: async'tir ve güvenli olmayan context'te (LAN IP üzerinden HTTP) tanımsızdır.
- `recordHash(r) = sha256(canonical(r))`

### 4.5 Merkle Ağacı

```
seviye 0:  root                                 (1 düğüm)
seviye 1:  "0" "1" ... "f"                      (16 düğüm)
seviye 2:  "00" "01" ... "ff"                   (256 bucket)
yapraklar: bucket içindeki (id, recordHash) çiftleri
```

- **Adresleme:** `bucket(id) = sha256(id).slice(0, 2)`. Bu, ID'lerin bucket'lara düzgün dağılmasını sağlar. 1.000 kayıtta bucket başına ortalama ~4 kayıt düşer.
- **Hash'ler:**
  - `bucketHash = sha256(sorted(id + ':' + recordHash).join('\n'))`
  - `innerHash = sha256(children.map(h => h ?? EMPTY).join(''))`
  - `EMPTY = sha256('')`
- **Güncelleme:** Bir kayıt değişince yalnızca o kaydın bucket'ı, üstündeki seviye-1 düğümü ve kök yeniden hesaplanır (3 hash).
- **API:**
  - `root()`
  - `children(path)`: `""` için 16 seviye-1 hash'i, `"3"` için 16 bucket hash'i döner.
  - `leaves(bucket)`: `{id, hash}[]`
  - `diffTrees(a, b)`: Farklı kayıt ID'leri. İki ağaçtan yalnızca birinde bulunan ID'ler de dahildir.

`diffTrees` yerel (iki ağaç aynı bellekte) karşılaştırmadır. Ağ protokolü (bölüm 5.3) aynı iniş algoritmasının mesajlarla yapılan versiyonudur. İkisi de aynı `children` ve `leaves` fonksiyonlarını kullanır.

### 4.6 Replica

Depolamadan bağımsız bir replika sınıfıdır. Sunucu ve web istemcisi aynı sınıfı kullanır.

```ts
class Replica {
  constructor(nodeId: string, clock: () => number);
  get(id): Record | undefined;
  all(): Record[];
  apply(mutation: Mutation): Record;        // yerel yazım → yeni kayıt durumu
  mergeRemote(records: Record[]): Record[]; // değişenleri döndürür
  tree: MerkleTree;
  hlc: HLCState;
  subscribe(listener): Unsubscribe;
}

type Mutation =
  | { type: 'inventory.adjust'; sku: string; delta: number }
  | { type: 'workOrder.setStatus'; id: string; status: Status }
  | { type: 'workOrder.setField'; id: string; field: 'title' | 'location' | 'assignee'; value: string }
  | { type: 'workOrder.writeNote'; id: string; text: string; mergedFrom?: NoteVersion[]; mergedBy?: string };
```

Kalıcılık bu sınıfın dışındadır. Web, IndexedDB adaptörünü; sunucu, JSON snapshot adaptörünü kullanır.

### 4.7 Saha Notu Ayrıştırıcı

`parseFieldNote(text, catalog): { actions: Mutation[]; unparsed: string; source: 'rule' }`
- **Adet kalıpları:** Rakamlar ve yazıyla sayılar (`bir…on`, `yarım` hariç). Örnekler: `"2 adet conta"`, `"iki conta kullandım"`, `"3 metre kablo"`.
- **Parça eşleme:** Katalogdaki `name` ve eş anlamlıları, Türkçe ek toleranslı (`conta|contayı|contalar`) eşleşir.
- **Durum anahtar kelimeleri:**
  - `değiştirdim`, `tamamlandı`, `bitti` → `done`
  - `başladım` → `inProgress`
- **Kullanım fiilleri** (`kullandım`, `taktım`, `harcadım`) stok düşümünü (`delta < 0`) gösterir.
- Ayrıştırılan ifadeler çıkarıldıktan sonra kalan metin `workOrder.writeNote` aksiyonu olarak eklenir.
- `validateActions(actions, catalog)`: AI'dan gelen aksiyonlar da bu doğrulayıcıdan geçer. Bilinmeyen SKU, sıfır veya aşırı (>1000) delta ve geçersiz durum değerleri reddedilir.

---

## 5. Senkronizasyon Protokolü

### 5.1 Genel İlkeler
- **Taşıma:** WebSocket üzerinden JSON mesajlar. Her mesaj `{ t: string, rid?: string, ...payload }` biçimindedir.
- **İki mekanizma:**
  1. **Canlı push:** Hızlıdır ama garanti vermez (best-effort).
  2. **Anti-entropy:** Merkle ağacı ile yakınsamayı garanti eder.
- **Ack yoktur.** Kaybolan bir push bir sonraki anti-entropy turunda telafi edilir.
- **Anti-entropy tetikleyicileri:** Bağlantı kurulduğunda, yeniden bağlanıldığında ve online iken her 5 saniyede bir.

### 5.2 Mesaj Tipleri

| Yön | Mesaj | İçerik |
|---|---|---|
| C→S | `hello` | `nodeId`, `label` ("Saha Teknisyeni") |
| S→C | `peers` | `{nodeId: label}` haritası (arayüzde PN-Counter katkılarını göstermek ve AI fallback metni için) |
| C→S / S→C | `push` | `records: Record[]` — tam kayıt durumu (delta değil) |
| C→S | `sync.root` (rid) | `root` |
| S→C | `sync.root.res` | `root`, `match: boolean` |
| C→S | `sync.nodes` (rid) | `paths: string[]` |
| S→C | `sync.nodes.res` | `{ [path]: (string \| null)[16] }` |
| C→S | `sync.leaves` (rid) | `buckets: string[]` |
| S→C | `sync.leaves.res` | `{ [bucket]: {id, hash}[] }` |
| C→S | `sync.records` (rid) | `records: Record[]` (istemcinin sürümleri), `want: string[]` |
| S→C | `sync.records.res` | `records: Record[]` (sunucunun **merge sonrası** sürümleri) |
| C→S | `chaos.set` | `latencyMs`, `dropRate` (bu bağlantı için) |
| S→C | `demo.reset` | `scenario` — istemciler yerel veriyi siler ve yeniden senkronize olur |
| S→Inspector | `inspector.tree` | `root`, `level1[16]`, değişen bucket'lar — yalnızca `/ws/inspector` gözlemci kanalında |

### 5.3 Anti-Entropy Akışı

```mermaid
sequenceDiagram
    participant C as İstemci (A)
    participant S as Sunucu
    C->>S: sync.root {root}
    S-->>C: sync.root.res {match: false}
    C->>S: sync.nodes {paths: [""]}
    S-->>C: 16 seviye-1 hash
    Note over C: farklı: ["3"]
    C->>S: sync.nodes {paths: ["3"]}
    S-->>C: 16 bucket hash
    Note over C: farklı: ["3a"]
    C->>S: sync.leaves {buckets: ["3a"]}
    S-->>C: [{id, hash}, ...]
    Note over C: farklı ID'ler: [inv:conta, wo:1042]
    C->>S: sync.records {records: [A'nın sürümleri], want: [...]}
    Note over S: mergeRemote → değişenleri diğer istemcilere push
    S-->>C: sync.records.res {merge sonrası sürümler}
    Note over C: mergeRemote → kök artık eşleşir
```

- **Tur sayısı:** En fazla 5 gidiş-dönüş. Kök eşleşiyorsa tek tur yeterlidir.
- **İki yönlülük:** İstemci kendi sürümlerini gönderir, sunucunun merge sonrası sürümlerini alır. Tek turda iki taraf da günceli öğrenir.
- **Hata toleransı:** Her istek için zaman aşımı `2 s + 2 × latencyMs`. Zaman aşımında tur baştan başlar; en fazla 5 deneme yapılır, aralarda üstel geri çekilme (backoff) uygulanır. Turu tekrarlamak güvenlidir çünkü merge idempotenttir.
- **Eşzamanlı turlar:** İstemci başına aynı anda tek anti-entropy turu çalışır. Tur sırasında gelen push'lar normal şekilde işlenir.

### 5.4 Canlı Push Akışı

1. Kullanıcı bir mutasyon uygular: `Replica.apply` → IndexedDB'ye yazılır → arayüz güncellenir.
2. Online ise `push {records: [yeniDurum]}` gönderilir.
3. Sunucu `mergeRemote` çalıştırır. Kayıt değiştiyse merge sonrası durumu **diğer** istemcilere push eder.
4. Sunucudaki merge çakışma ürettiyse AI akışı tetiklenir (bölüm 6.3).

### 5.5 Bant Genişliği Ölçümü

- **Ölçüm:** İstemci her sync turunda gönderilen ve alınan tüm mesajların UTF-8 byte boyutunu toplar. Hash mesajları da bu toplama dahildir.
- **Karşılaştırma tabanı ("Full sync"):** `byteLength(canonical(all()))`, yani yerel tüm durumun tek yönde gönderilme maliyeti. Bu ihtiyatlı bir tabandır; gerçek bir tam senkronizasyon iki yönlü olurdu.
- **Arayüzde gösterilenler:** Son turun hash byte'ları, kayıt byte'ları, tur sayısı, süresi ve tasarruf yüzdesi.

---

## 6. `apps/server`

### 6.1 Bileşenler
- **Sync handler:** Her WebSocket bağlantısı `{nodeId, label, chaos}` bilgisini tutar. Tüm bağlantılar tek bir sunucu `Replica`sını paylaşır.
- **Kalıcılık:** Her 5 saniyede ve `SIGINT`'te `data/server-state.json` dosyasına snapshot yazılır; açılışta bu dosyadan yüklenir. Sunucu verisi kaybolsa bile, tam kopya tutan istemciler ilk anti-entropy turunda veriyi geri yükler.
- **Inspector kanalı (`/ws/inspector`):** Yalnızca split-screen arayüzündeki Sync Inspector'a sunucu ağacının özetini gönderir. Bu salt okunur bir gözlemci kanalıdır: chaos ve bant genişliği ölçümüne dahil değildir, panellerin offline durumundan etkilenmez.
- **Sağlık kontrolü:** `GET /health` — Docker healthcheck ve test hazırlık kontrolü için `200 { ok: true }` döner.
- **Demo endpoint'i:** `POST /api/demo/reset {scenario: 'depo' | 'saha' | 'enerji'}`. Sunucu durumu temizler, seçilen senaryonun seed verisini yükler ve `demo.reset` yayınlar.

### 6.2 Chaos Middleware

Bağlantı başına iki ayar vardır. İkisi de gelen ve giden mesajlara uygulanır:
- `latencyMs` (0–3000): Mesaj `setTimeout` ile geciktirilir.
- `dropRate` (0–0,5): Mesaj bu olasılıkla sessizce düşürülür.

WebSocket TCP üzerinde çalıştığı için paket kaybı uygulama seviyesinde simüle edilir. `chaos.set` ve `hello` mesajları kaybın dışında tutulur; aksi halde ayarların kendisi kaybolabilirdi.

### 6.3 AI Servisi

```mermaid
sequenceDiagram
    participant S as Sunucu Replikası
    participant Q as AI Kuyruğu
    participant L as LLM
    S->>S: mergeRemote → notes.values.length > 1
    S->>Q: enqueue(recordId, versions)
    Note over Q: cacheKey = sıralı dot listesi<br/>daha önce işlendiyse atla
    Q->>L: semanticMerge(versions, bağlam)
    alt 5 sn içinde geçerli yanıt
        L-->>Q: {merged}
    else hata / zaman aşımı / API key yok
        Q->>Q: ruleBasedMerge(versions)
    end
    Q->>S: apply(workOrder.writeNote, mergedFrom, mergedBy)
    S-->>S: push → tüm istemciler
```

- **Tek yazar:** AI birleştirmesini yalnızca sunucu yapar. Sunucunun `vv`'si çakışan tüm sürümleri kapsadığından yazdığı sonuç hepsini domine eder ve tüm replikalar aynı metne yakınsar.
- **Tekrar koruması:** Aynı çakışma (aynı dot kümesi) için AI ikinci kez çağrılmaz.
- **Yeni çakışma:** AI çalışırken bir istemci yeni ve eşzamanlı bir not yazarsa bu yeni bir çakışmadır ve kuyruk onu ayrıca işler.
- **Semantic merge sözleşmesi:**
  - **Girdi:** `{ workOrder: {title, location}, versions: [{text, author, time}] }`
  - **Çıktı:** `{ merged: string }`
  - **Prompt kuralları:** Tüm olguları koru, yeni olgu ekleme, çelişkileri açıkça belirt, Türkçe ve kısa bir saha raporu üret.
  - Yanıt boşsa veya en kısa sürümden kısaysa geçersiz sayılır ve fallback'e düşülür.
- **Kural tabanlı fallback:** Sürümler zaman sırasına dizilir, aynı cümleler tekilleştirilir ve sonuç `• [Saha Teknisyeni 14:32] …` biçiminde madde madde yazılır.
- **`POST /api/ai/parse-voice-note`:**
  - **Girdi:** `{text, catalog}`
  - **Çıktı:** `{ actions: Mutation[], source: 'ai' | 'rule' }`
  - AI çıktısı her zaman `validateActions`'dan geçer. Hata veya API key yoksa `parseFieldNote` kullanılır.
- **Sağlayıcı:** Ortam değişkenleriyle yapılandırılır (`AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`). Sağlayıcı ince bir adaptör arkasında tutulur.
- `POST /api/ai/semantic-merge` debug ve test için açıktır; otomatik akışla aynı fonksiyonu çağırır.

---

## 7. `apps/web`

### 7.1 Katmanlar

```mermaid
flowchart TB
    UI["React bileşenleri"] -->|useSyncExternalStore| RS["ReplicaStore<br/>(core Replica + abonelik)"]
    RS --> IDB["IdbAdapter<br/>merklesync-nodeId"]
    RS --> TR["Transport<br/>(WebSocket + anti-entropy + retry)"]
    TR --> MET["SyncMetrics<br/>(byte, tur, süre)"]
    UI --> PRS["parseFieldNote (core)<br/>/ AI parse (online)"]
```

- **State yönetimi:** Ek kütüphane yok. `ReplicaStore`, `subscribe`/`getSnapshot` arayüzünü sunar ve React `useSyncExternalStore` ile bağlanır.
- **IndexedDB şeması** (`merklesync-<nodeId>`):
  - `records` (keyPath `id`)
  - `meta` (`nodeId`, `label`, `hlc`)
  - Merkle ağacı saklanmaz; açılışta kayıtlardan yeniden kurulur (1.000 kayıt için birkaç ms).
- **Yazma sırası:** `apply` → IndexedDB transaction → bellek güncellemesi → arayüz bildirimi → push. IndexedDB yazımı başarısız olursa mutasyon geri alınır ve hata gösterilir.
- **Online/offline durumu:** `Transport.setOnline(false)` soketi kapatır ve yeniden bağlanmayı durdurur. `true` olduğunda bağlanır ve hemen anti-entropy çalıştırır. Split-screen'de bu durum panel bazındadır. Tek istemci modunda ayrıca `navigator.onLine` ve `online`/`offline` olayları da dinlenir.
- **Offline saha notu girişi:** Her zaman önce `parseFieldNote` çalışır ve sonuç anında önizlenir. Online iken AI parse isteği arka planda gönderilir; daha zengin bir sonuç dönerse önizleme güncellenir. Aksiyonlar kullanıcı "Uygula" dediğinde mutasyon olarak uygulanır.

### 7.2 Service Worker
- `vite-plugin-pwa`'nın `generateSW` modu kullanılır: uygulama kabuğu precache edilir, `/api` ve WebSocket önbelleğe alınmaz.
- **Fiziksel cihaz testi için HTTPS gerekir** (`@vitejs/plugin-basic-ssl` veya `mkcert`); Service Worker yalnızca güvenli context'te çalışır.

### 7.3 Demo Verisi
- `scenarios/{depo,saha,enerji}.ts` dosyaları deterministik bir seed üretici kullanır. Her senaryoda yaklaşık 1.000 kayıt bulunur (çoğu stok kalemi, ~150 iş emri). Demo karakterleri ve senaryoda kullanılan kayıtlar (`inv:conta`, `wo:1042`) sabittir.
- İlk açılışta istemci boştur ve ilk anti-entropy ile tüm veriyi çeker. Bu ilk senkronizasyon bant genişliği sayacına dahil edilmez; sayaç senkronizasyon tamamlandıktan sonra sıfırlanır.

---

## 8. Çalıştırma ve Konteynerleştirme (Docker Compose)

Tüm servisler (`server` ve `web`) tek komutla `compose.yaml` üzerinden ayağa kaldırılır.

- **Servisler (`compose.yaml`):**
  - `server` (`apps/server/Dockerfile`, build context `.`, multi-stage `node:22-alpine` + `pnpm`): `3001:3001` portunu yayınlar, `GET /health` ile healthcheck yapar, `server-data:/app/apps/server/data` isimli Docker volume üzerinde `server-state.json` snapshot'ını kalıcı tutar. Opsiyonel `.env` dosyasından `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL` değişkenlerini alır.
  - `web` (`apps/web/Dockerfile`, build context `.`, multi-stage `node:22-alpine` → `nginx:alpine`): `8080:80` portunu yayınlar ve `depends_on: server (condition: service_healthy)` ile sunucu hazır olduktan sonra başlar.
  - Her iki Dockerfile da `packages/core` bağımlılığının çözülebilmesi için monorepo kök dizininden (`.`) build alır; `.dockerignore` `node_modules`, `dist`, `.git` vb. dosyaları dışarıda bırakır.
- **Nginx Reverse Proxy (`apps/web/nginx.conf`):**
  - Statik SPA dosyalarını ve Service Worker'ı sunar (`try_files $uri $uri/ /index.html;`, `sw.js` için `Cache-Control: no-cache`).
  - `/api/` ve `/ws` (dahil `/ws/inspector`) yollarını `http://server:3001`'e yönlendirir (`Upgrade`, `Connection "upgrade"` başlıkları ve `proxy_read_timeout 3600s` ile). Bu sayede tarayıcıda her şey same-origin üzerinden çalışır; CORS veya sabit host adresi gerekmez.
- **Komutlar:**
  - Başlatma: `docker compose up --build -d` (Web: `http://localhost:8080`, Server: `http://localhost:3001`)
  - Durdurma / loglar: `docker compose down`, `docker compose logs -f`
  - Geliştirme ve hızlı TDD döngüsünde `pnpm test` doğrudan host üzerinde çalıştırılır; `bru run` (Bruno CLI) ve Playwright E2E testleri hem yerel dev sunucusuna hem de Docker Compose yığınına karşı koşulabilir.

---

## 9. Hata Senaryoları

| Senaryo | Davranış |
|---|---|
| Sunucu kapalı | İstemciler offline gibi çalışmaya devam eder; yeniden bağlanma üstel backoff ile denenir (maks. 10 s). Arayüz bunu hata olarak değil, "Sunucuya ulaşılamıyor — yerel çalışılıyor" bilgisi olarak gösterir. |
| Sync sırasında bağlantı kopması | Tur iptal edilir. Kısmi merge'ler zaten tutarlıdır (her merge kendi başına geçerlidir), bir sonraki turda tamamlanır. |
| Mesaj kaybı / tekrarı / sıra bozulması | Zaman aşımı → tur tekrarı. İdempotent merge nedeniyle tekrar zararsızdır. |
| LLM hatası / yavaşlığı / API key yok | 5 sn sonra kural tabanlı fallback devreye girer. Arayüzde `mergedBy: 'rule'` rozeti gösterilir. |
| LLM'in bilgi kaybettiği çıktı | Orijinaller `mergedFrom`'da kalır. Kullanıcı "Orijinalleri göster" ile görüp notu elle düzenleyebilir (`mergedBy: 'manual'`). |
| Negatif stok | Veri tutarlıdır (PN-Counter); arayüz uyarı gösterir. |
| Saat sapması | HLC sıralamayı korur; 60 s üzeri sapmada uyarı loglanır. |
| IndexedDB kotası / hatası | Mutasyon geri alınır, kullanıcıya hata gösterilir. |
| Sunucu verisinin kaybı | İstemciler anti-entropy turunda sunucuyu yeniden doldurur. |

---

## 10. Test Stratejisi

| Seviye | Araç | Kapsam |
|---|---|---|
| Birim + property | Vitest (`packages/core`) | Rastgele işlem dizileriyle (seed'li PRNG, harici kütüphane yok) değişme, birleşme ve idempotentlik; MV-Register çakışma semantiği; PN-Counter; canonical hash; `diffTrees` (1.000 kayıt / 2 değişiklik); `parseFieldNote` örnek cümleleri |
| Protokol | Vitest | Bellek içi sahte transport ile istemci ve sunucu replikaları; %30 kayıp ve rastgele gecikme altında N tur sonra köklerin eşitliği |
| Sunucu | Vitest | AI'ın aynı çakışma için tek çağrılması; API key olmadan fallback |
| HTTP API | Bruno CLI (`bru`) | `/health`, `/api/demo/reset`, `/api/ai/semantic-merge`, `/api/ai/parse-voice-note` sözleşme ve fallback testleri |
| E2E | Playwright | İki ayrı context (`?node=A`, `?node=B`); `setOffline`; F5 sonrası kalıcılık; demo senaryosunun uçtan uca akışı (stok +3, iki panelde aynı birleşik not) |
| Manuel | İki telefon, HTTPS | Uçak modu → değişiklik → bağlantı → 1–2 s içinde yakınsama |

---

## 11. Bilinen Sınırlamalar

- **Tek sunucu replikası:** Yatay ölçekleme yoktur. Gerçek üründe sunucu tarafında kalıcı bir veritabanı ve birden çok örnek gerekir.
- **Version vector boyutu düğüm sayısıyla büyür:** Hackathon'da 3 düğüm bulunur; gerçek kullanımda kullanılmayan düğümler için bir budama stratejisi gerekir.
- **Stok için negatif-olmama garantisi yoktur:** Gerçek üründe "rezervasyon" veya bir sınır CRDT'si (bounded counter) gerekir.
- **Yetkilendirme yoktur:** Her istemci her kaydı yazabilir.
- **Merkle derinliği sabittir (2 seviye):** 100.000+ kayıtta bucket'lar büyür; derinlik dinamik yapılabilir.
