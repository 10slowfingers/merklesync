# MerkleSync

Saha servis, depo/lojistik ve enerji/altyapı ekiplerinin internetin koptuğu ölü bölgelerde **sıfır veri kaybıyla** çalışmasını sağlayan, bağlantı geri geldiğinde yalnızca değişen kayıtları göndererek eşitlenen **Offline-First CRDT + Merkle-Tree + AI Senkronizasyon Motoru**.

## 4 Çekirdek Yetenek

1. **Tam Offline Çalışma (Local-First):** Tüm iş emri ve stok kayıtları istemci başına **IndexedDB** (`idb`) üzerinde saklanır; uygulama kabuğu **Service Worker** (`vite-plugin-pwa`) ile önbelleğe alınır. Offline F5 sonrası veri ve arayüz korunur.
2. **Çakışmasız CRDT Birleştirme (`packages/core`):**
   - **PN-Counter:** Yedek parça stokları (`inv:<sku>`) için; eşzamanlı `-2` ve `+5` işlemleri kayıpsız toplanır.
   - **HLC + LWW-Register:** Başlık, konum, durum ve atanan kişi gibi tek değerli alanlar için deterministik sıralama.
   - **MV-Register + Dotted Version Vector:** Teşhis notları için; eşzamanlı yazımlar matematiksel olarak tespit edilir ve hiçbiri sessizce ezilmez.
3. **2 Seviyeli Merkle Delta Senkronizasyonu:** 16'lık radix Merkle ağacı (256 bucket) ile yeniden bağlanmada yalnızca değişen kayıt ID'leri (`~420 KB` yerine birkaç `KB`) iki yönlü eşitlenir.
4. **Yapay Zeka Katmanı (`apps/server` + cihazda fallback):**
   - **Tek-Yazar AI Semantik Birleştirme:** Çakışan notlar sunucuda dot-kümesine göre **tek bir kez** birleştirilir ve orijinalleri `mergedFrom` içinde saklanarak tüm istemcilere aynı değer olarak dağıtılır (`gemini-4-hydrogen` / OpenAI veya API key olmadan kural tabanlı fallback).
   - **Hızlı Saha Girişi:** Cihazdaki Türkçe kural tabanlı ayrıştırıcı (`parseFieldNote`) offline iken anında çalışır; online iken AI ayrıştırıcıyla desteklenir.

## Monorepo Yapısı

```
merklesync/
├── packages/core/   # Saf TypeScript: HLC, LWW/PNCounter/MVRegister, MerkleTree, Replica, parser
├── apps/server/     # Fastify + @fastify/websocket, Chaos Middleware, AI merge/parse, snapshot
├── apps/web/        # React + Vite + Tailwind v4 + IndexedDB + PWA (Split-Screen & Mobil)
├── bruno/           # Bruno CLI HTTP API sözleşme test koleksiyonu
├── e2e/             # Playwright uçtan uca ve gerçek offline F5 testleri
├── docs/            # Mimari, arayüz tasarımı ve proje dokümantasyonu
├── compose.yaml     # server + web (Nginx reverse proxy) Docker Compose tanımı
└── .env.example     # Ortam değişkeni şablonu
```

## Kurulum ve Çalıştırma

### 1. Ortam Değişkenleri

Kök dizinde `.env.example` dosyasını kopyalayın (`AI_API_KEY` boş bırakılırsa deterministik kural tabanlı fallback otomatik devreye girer):

```bash
cp .env.example .env
```

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `PORT` | `3001` | Sunucu HTTP/WebSocket portu |
| `DATA_PATH` | `apps/server/data/server-state.json` | Sunucu snapshot dosya yolu |
| `AI_PROVIDER` | `gemini` | `gemini` veya `openai` |
| `AI_API_KEY` | *(opsiyonel)* | Google AI Studio veya OpenAI API anahtarı |
| `AI_MODEL` | `gemini-4-hydrogen` | Kullanılacak metin modeli |

### 2. Docker Compose ile Çalıştırma

```bash
docker compose up --build -d
```

- **Web Arayüzü (Nginx):** http://localhost:8080
- **Sunucu API / Health:** http://localhost:3001/health
- Durdurmak için: `docker compose down`

### 3. Yerel (Host) Çalıştırma

```bash
pnpm install
pnpm build

# Terminal 1: Sunucu (.env ile)
node --env-file=.env apps/server/dist/index.js

# Terminal 2: Üretim PWA önizleme (http://localhost:8080)
pnpm --filter @merklesync/web preview
```

## Demo Görünümleri ve Kısayollar

- **Split-Screen Demo:** `http://localhost:8080/` (Saha Teknisyeni vs. Merkez Depo + Canlı Sync Inspector)
- **Tek İstemci / Mobil Görünüm:** `http://localhost:8080/?node=tech-1&label=Teknisyen`
- **Klavye Kısayolları:** `1` / `2` (panel çevrimdışı/çevrimiçi), `I` (Sync Inspector), `L` (Sync günlüğü), `Shift + R` (Demoyu sıfırla), `?` (Yardım)

## Testler

```bash
pnpm typecheck                       # Tüm paketlerde strict TypeScript kontrolü
pnpm test                            # Vitest birim, property, AI ve WebSocket kaos testleri
cd bruno && bru run -r --env local --bail   # Bruno CLI HTTP API sözleşme testleri
pnpm test:e2e                        # Playwright split-screen & gerçek offline F5 E2E testleri
```

## Dokümantasyon

- [Proje Dokümantasyonu](docs/merklesync-dokumantasyon.md) — Problem, canlı demo akışı ve karar günlüğü
- [Mimari Dokümanı](docs/ARCHITECTURE.md) — CRDT, Merkle, WebSocket protokolü ve konteyner mimarisi
- [Arayüz Tasarımı](docs/DESIGN.md) — Tasarım token'ları, bileşen durumları ve Türkçe UI sözlüğü
- [Katkı Rehberi](CONTRIBUTING.md) · [Ajan Kuralları](AGENTS.md)
