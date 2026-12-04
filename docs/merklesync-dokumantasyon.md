# MerkleSync — Hackathon Proje Dokümantasyonu

> Detaylı dokümanlar: [Mimari](./ARCHITECTURE.md) · [Arayüz Tasarımı](./DESIGN.md)

* **Tema:** `Economy & Productivity` (Ekonomi ve Verimlilik)
* **Net Hedef Alanlar:**
  1. **Depo ve Lojistik** *(Yüksek çelik raflı depolarda stok sayımı, sevkiyat ve rampa operasyonları)*
  2. **Saha Servis ve Bakım Şirketleri** *(Bodrum, makine dairesi ve kapalı alanlarda periyodik bakım, arıza ve yedek parça yönetimi)*
  3. **Enerji ve Altyapı Şirketleri** *(Kırsal trafolar, baz istasyonları, yeraltı hat/menhol bakımı ve acil arıza müdahaleleri)*
* **Geliştirme Süresi:** 40 Saat (AI Destekli Geliştirme)

---

## 1. Problem Nedir? (Doğrulanmış İstatistiklerle)
Saha servis ve teknik bakım ekipleri her gün bodrum katlarda, makine dairelerinde, asansör boşluklarında veya kırsal alanlarda — yani **hücresel ve Wi-Fi sinyalinin koptuğu ölü bölgelerde** — çalışıyor. Ancak mevcut iş uygulamalarının neredeyse tamamı sürekli internet bağlantısına bağımlı.

İnternet koptuğunda uygulama donuyor veya hata veriyor; teknisyen kağıda/WhatsApp'a dönüyor ve veriler kayboluyor ya da iki kişi aynı kaydı değiştirdiğinde birbirinin verisini eziyor.

### Birincil Kaynaklarla Doğrulanmış Veriler
* **B2M Solutions (*7th Annual State of Enterprise Mobility*):**
  * Saha çalışanlarının **%80'inden fazlası** ayda en az bir kez işini tamamen durduran mobil cihaz, uygulama veya ağ sorunu yaşıyor (**~%60'ı** bunu haftalık veya daha sık yaşıyor).
  * IT liderlerinin **%85'i** bu mobil sorunların ortaya çıktığında çözülmesinin **30 dakika veya daha uzun** sürdüğünü belirtiyor.
  * Bu gizli saha kesintilerinin ve duruş sürelerinin işletmelere yıllık tahmini verimlilik maliyeti **7 milyar doları** buluyor.
* **Staffbase & Forrester Consulting (*The Frontline Experience In 2027*, Ekim 2026):**
  * Bağlantı ve araç kopuklukları nedeniyle saha ekipleri ve yöneticiler:
    * **%48** daha düşük operasyonel verimlilik,
    * **%44** daha yüksek hata, kalite sorunu veya teslimat gecikmesi riski,
    * **%43** daha yavaş karar alma bildiriyor.
* **Gartner:** Kurumsal ağ kesintilerinin ortalama maliyeti geleneksel benchmark'ta **dakika başına ~5.600$** olarak ölçülüyor.

---

## 2. Çözüm: MerkleSync Nedir, Neyi Çözer?
**MerkleSync**, saha uygulamalarının internet hiç yokmuş gibi tam hızda çalışmasını sağlayan, bağlantı geldiği saniye **sıfır veri kaybı** ve **minimum bant genişliği** ile senkronize olan **Offline-First CRDT + Merkle-Tree Senkronizasyon Motoru**dur.

### 4 Çekirdek Yetenek
1. **Tam Offline Çalışma (Local-First):** Tüm iş emirleri ve yedek parça stokları cihazda (`IndexedDB`) tutulur. Uygulama kabuğu (HTML/JS/CSS) **Service Worker** ile önbelleğe alınır; böylece cihaz uçak modundayken sayfa yenilense bile uygulama açılır ve veri kaybolmaz.
2. **Çakışmasız Matematiksel Birleştirme (CRDT):**
   * **Stok bir parçaya aittir, iş emrine değil.** Her yedek parça (`InventoryItem`) bir **PN-Counter CRDT** taşır: İki teknisyen internetsizken aynı parçadan stok düşse veya depo stok eklese bile bağlantı gelince tüm işlemler eksiksiz toplanır.
   * Durum, başlık gibi tek değerli alanlar için **Hybrid Logical Clock (HLC)** + **LWW-Register** kullanılır.
   * Serbest metin teşhis notları için **MV-Register (Multi-Value Register) + Version Vector** kullanılır: Eşzamanlı iki yazım *matematiksel olarak* tespit edilir ve hiçbiri sessizce ezilmez; iki değer de AI birleştirmesi yapılana kadar korunur.
3. **Merkle-Tree Delta Senkronizasyonu:** Bağlantı geri geldiğinde tüm veritabanını baştan yüklemek yerine istemci ve sunucu arasındaki **Merkle Hash Ağaçları** karşılaştırılır. Yalnızca değişen kayıtlar gönderilir. Tasarruf sayacı **gerçek ölçülen byte**'ları gösterir ve hash alışverişi (protokol overhead'i) de delta tarafına dahil edilir.
4. **Yapay Zeka Katmanı (2 Pratik Entegrasyon):**
   * **AI Semantik Çakışma Çözücü (Semantic Merge):** İki teknisyen offline iken aynı iş emrinin teşhis notunu güncellerse, AI iki notu veri kaybı olmadan tek bir tutarlı saha raporunda birleştirir. Birleştirme **yalnızca sunucuda ve bir kez** yapılır, sonuç tüm cihazlara aynı değer olarak dağıtılır; orijinal notlar birleşik notun içinde (`mergedFrom`) saklanır ve her cihazdan görülebilir.
   * **Hızlı Saha Girişi -> Yapılandırılmış CRDT:** Teknisyen *"Kazan dairesindeki 3 nolu vanayı değiştirdim, 2 adet conta kullandım"* dediğinde sistem bunu `conta.qty: -2`, `durum: Tamamlandı` şeklinde CRDT mutasyonlarına çevirir. **Offline'da cihaz üzerindeki kural tabanlı ayrıştırıcı** anında çalışır; online iken AI ayrıştırıcı karmaşık cümleleri de anlar.

---

## 3. Canlı Hackathon Demo Senaryosu (2 Dakika)
Jürinin önünde tek ekranda **Split-Screen (Saha Teknisyeni vs. Merkez Depo)** açılır:
1. **Offline'a Geçiş:** Saha Teknisyeni panelinde **"Go Offline"** butonuna basılır (bodrum/kazan dairesine iniş simülasyonu).
2. **Eşzamanlı Çakışan İşlemler:**
   * Teknisyen (Offline): Hızlı girişle `Conta` stoğundan `-2` düşer (cihaz üzerindeki ayrıştırıcı) ve teşhis notuna *"Ana vanada sızıntı var, basınç düşüyor"* yazar.
   * Merkez Depo (Online): Aynı `Conta` stoğuna `+5` ekler ve nota *"Conta tedarikçisi değişti, yarın sabah kontrol edilmeli"* yazar. Bu değişiklik anında sunucuya gider.
3. **Merkle Ağacı Görselleştirmesi:** Ekrandaki canlı Merkle ağacında yalnızca değişen yaprağın ve kök yolunun kırmızıya döndüğü görülür.
4. **Reconnect & Senkronizasyon:** Teknisyen **"Reconnect"** dediğinde:
   * Gönderilen veri boyutu sayacı yanar: `Full Sync: ~420 KB -> Merkle Delta: ~2 KB (%99.5 tasarruf)` *(değerler canlı ölçülür)*.
   * Stok iki panelde de net `+3` olarak doğru hesaplanır.
   * Not çakışması önce iki panelde de *"Çakışma — birleştiriliyor"* olarak görünür, ardından sunucudaki **AI Semantik Merge** sonucu iki panele **aynı metin** olarak düşer. "Orijinalleri göster" ile iki not da görülebilir.

---

## 4. Test ve Doğrulama Planı
1. **Vitest Birim & Property Testleri:**
   * İki düğümün offline eşzamanlı düzenlemelerinin `A.merge(B) === B.merge(A)` şeklinde birebir yakınsaması (convergence; değişmeli, birleşmeli ve idempotent merge).
   * Sırasız ve tekrarlı gelen sync mesajlarının sonucu bozmaması (idempotency).
   * MV-Register: Eşzamanlı iki yazımda iki değerin de korunması; birini *görerek* yapılan yazımın ise öncekini ezmesi (çakışma sayılmaması).
   * Aynı içerik farklı sırayla oluşturulsa bile kayıt hash'inin aynı çıkması (canonical serialization).
   * 1.000 kayıtlı veri setinde 2 kayıt değiştiğinde `diffTrees()` fonksiyonunun yalnızca o 2 kayıt ID'sini döndürmesi.
2. **Playwright + Chaos Testi:** Her istemci ayrı tarayıcı context'inde açılır (`?node=A`, `?node=B`), çünkü `setOffline(true)` tüm context'i etkiler. F5 sonrası veri kalıcılığı ve `%30` mesaj kaybı altında eventual consistency doğrulanır.
3. **Fiziksel Uçak Modu Testi:** İki ayrı cihazda (HTTPS üzerinden, bkz. Bölüm 7) Uçak Modu açılarak yapılan değişikliklerin bağlantı açıldığında 1–2 saniye içinde birleşmesi.

---

## 5. Geliştirme Yol Haritası
Öncelikler: **P0** = demo bunsuz çalışmaz, **P1** = demoyu güçlendirir, **P2** = zaman kalırsa.
* **Faz 1 — Çekirdek MVP (P0):** `packages/core` (HLC, LWW, PN-Counter, MV-Register, kayıt modelleri, canonical hash, Merkle Tree, kural tabanlı saha notu ayrıştırıcı + Vitest), `apps/server` (WebSocket sync + Chaos Middleware), `apps/web` (IndexedDB + Split-Screen UI + Go Offline/Reconnect).
* **Faz 2 — AI & Görsel Fark (P0/P1):** AI Semantik Çakışma Çözücü + fallback (P0), Bant Genişliği Tasarruf Sayacı (P0), Canlı Merkle Ağacı (P1), AI saha notu ayrıştırıcı (P1), Web Speech ile sesli giriş (P2).
* **Faz 3 — Dayanıklılık & Cilalama (P1):** Service Worker (PWA), Playwright E2E kaos testleri, 3 hedef alana uygun demo verileri (iş emirleri, yedek parça kataloğu, ~1.000 kayıt), UI/UX iyileştirmeleri.
* **Faz 4 — Sunum:** Pitch deck, canlı demo provası ve yedek video kaydı.

---

## 6. Projenin Master Geliştirme Prompt'u (Kopyala & Yapıştır)

```markdown
# Görev: MerkleSync — Saha Servisleri İçin Offline-First CRDT + Merkle-Tree + AI Senkronizasyon Motoru

40 saatlik hackathon (`Economy & Productivity` teması) için **Depo ve Lojistik**, **Saha Servis ve Bakım Şirketleri** ile **Enerji ve Altyapı Şirketleri**nin internetin koptuğu ölü bölgelerde sıfır veri kaybıyla çalışmasını sağlayan **MerkleSync** uygulamasını uçtan uca geliştir. Demo uygulamasında bu 3 sektöre uygun örnek iş emri ve stok senaryoları (ör. depo raf sayımı, saha bakım yedek parça düşümü, trafo/hat arıza notu) yer almalıdır.

## 1. Monorepo Mimarisi ve Teknoloji Yığını (TypeScript, pnpm workspaces)

### `packages/core` (Saf TypeScript, sıfır harici runtime bağımlılığı, tamamen senkron API)
- **Hybrid Logical Clock (HLC):** `(wallTime, logicalCounter, nodeId)` formatında; `now()`, `receive(remote)`, `compare(a, b)`. Toplam (total) sıralama sağlar; LWW eşitlik bozmada kullanılır. NOT: HLC eşzamanlılığı (concurrency) tespit edemez, bu iş Version Vector'ündür.
- **CRDT Veri Yapıları (hepsi state-based; `merge` değişmeli, birleşmeli, idempotent):**
  - `LWWRegister<T>`: Tek değerli alanlar (başlık, durum). HLC ile kazanan belirlenir.
  - `PNCounter`: `{ p: Record<nodeId, number>, n: Record<nodeId, number> }`; değer = ΣP − ΣN.
  - `MVRegister<string>`: Teşhis notları için. Değerler + Version Vector (`Record<nodeId, number>`) tutar. Yeni yazım, yazanın o an gördüğü tüm değerleri ezer; eşzamanlı yazımlar birlikte korunur. `values.length > 1` ise kayıt çakışmalıdır. Her değer opsiyonel `mergedFrom: string[]` (audit) taşıyabilir.
- **Kayıt Modelleri (tek Merkle ağacında, ID önekiyle ayrılır):**
  - `WorkOrder` (`wo:<id>`): `title` [LWW], `status` [LWW: Açık | Devam | Tamamlandı | İptal], `assignee` [LWW], `notes` [MVRegister]. Silme yoktur; iptal bir durumdur (tombstone ihtiyacını ortadan kaldırır).
  - `InventoryItem` (`inv:<sku>`): `name` [LWW], `qty` [PNCounter].
  - `mergeRecord(a, b)` ve `getConflicts(record)` fonksiyonları.
- **Canonical Serialization + SHA-256:** Anahtarları sıralı, deterministik JSON. SHA-256 core içinde saf TS olarak (~100 satır) yazılır ve senkron çalışır; `crypto.subtle` kullanılmaz (async'tir ve LAN IP'den açılan HTTP sayfalarında tanımsızdır).
- **Merkle Hash Tree:** Yaprak = `sha256(canonical(record))`. Kayıtlar `sha256(id)`'nin ilk hex karakterlerine göre 16'lık dallanmayla, 2 seviyede (256 bucket) dağıtılır. Bucket hash'i = sıralı `(id, recordHash)` çiftlerinin hash'i. Kayıt güncellenince sadece ilgili yol yeniden hesaplanır.
  - `diffTrees(localTree, remoteTree)`: Kökten inerek eşleşen dalları atlar, yalnızca farklı kayıt ID'lerini döndürür (iki tarafta da olmayan ID'ler dahil).
- **Kural Tabanlı Saha Notu Ayrıştırıcı:** `parseFieldNote(text, catalog)`: Türkçe sayı/adet kalıpları ("2 adet conta", "iki conta kullandım") ve durum anahtar kelimeleriyle ("değiştirdim", "tamamlandı") CRDT mutasyonları üretir. Offline'da tamamen cihazda çalışır.

### `apps/server` (Node.js + Fastify + `@fastify/websocket`)
- Sunucu yıldız topolojinin merkezindeki replikadır; aynı `core` CRDT'lerini ve Merkle ağacını tutar. Durumu bellekte tutar ve periyodik olarak JSON dosyasına yazar (istemciler de tam kopya tuttuğu için yeniden bağlanınca eksikleri zaten tamamlanır).
- **Sync protokolü (WebSocket, JSON mesajlar):**
  1. **Canlı push (online iken):** İstemci her yerel değişiklikte ilgili kaydın tam CRDT durumunu `push` eder; sunucu merge eder ve diğer istemcilere yayınlar.
  2. **Anti-entropy (bağlanınca / yeniden bağlanınca):** `root` karşılaştırması → farklıysa `getNodes(paths)` ile seviye seviye inme → farklı ID'ler için `records` alışverişi, **iki yönlü** merge.
  3. Her tur zaman aşımı + yeniden deneme ile çalışır. Merge idempotent olduğu için mesaj kaybı veya tekrarı sonucu bozmaz; tur baştan tekrarlanabilir.
  4. Her mesajın byte boyutu ölçülüp istemciye raporlanır (tasarruf sayacı için). "Full sync" boyutu = tüm kayıtların serileştirilmiş boyutu.
- **Network Chaos Middleware:** İstemci başına ayarlanabilir yapay gecikme (ms) ve uygulama seviyesinde mesaj düşürme (% drop). WebSocket TCP üzerinde çalıştığından gerçek paket kaybı yoktur; kayıp mesaj seviyesinde simüle edilir.
- **AI Katmanı:**
  1. **Semantic Merge (sunucu içi, otomatik):** Merge sonrası `notes` alanında birden fazla değer kalan her kayıt için sunucu AI'ı **bir kez** çağırır (değer kimlikleriyle anahtarlanan cache sayesinde tekrar çağrılmaz). Sonucu, çakışan tüm değerleri domine eden yeni bir MV-Register yazımı olarak (`mergedFrom` ile) kaydeder ve yayınlar. Zaman aşımı 5 sn; API key yoksa veya hata olursa kural tabanlı fallback (iki notu zaman/düğüm etiketiyle madde madde birleştirir). Böylece tüm replikalar aynı metne yakınsar ve demo asla patlamaz. Debug ve test için `POST /api/ai/semantic-merge` endpoint'i de açılır.
  2. `POST /api/ai/parse-voice-note`: Online iken karmaşık saha cümlelerini yapılandırılmış mutasyonlara çevirir; AI yoksa `core`'daki `parseFieldNote` kullanılır.

### `apps/web` (React + Vite + Tailwind CSS + `idb` + `vite-plugin-pwa`)
- **Yerel Kalıcılık:** Her istemcinin CRDT kayıtları, HLC durumu ve kalıcı `nodeId`'si kendi IndexedDB veritabanında (`merklesync-<nodeId>`) saklanır. Olay günlüğü tutulmaz; state-based CRDT durumu yeterlidir.
- **Service Worker:** Uygulama kabuğu önbelleğe alınır; cihaz offline iken F5 sonrası uygulama açılır.
- **İki mod:** `/?node=A` tek istemci (fiziksel cihaz ve Playwright testleri için); `/` split-screen demo (aynı sayfada iki bağımsız istemci).
- **Split-Screen Demo UI (Saha Teknisyeni vs. Merkez Depo):**
  - Her panelde: İş emirleri, stok +/- kontrolleri, hızlı saha notu girişi (metin; varsa Web Speech API ile sesli) ve **"Go Offline / Reconnect"** anahtarı. "Go Offline" o panelin WebSocket'ini kapatıp mesaj göndermeyi durdurur; tarayıcı gerçekten offline'a geçmez.
  - Çakışmalı notlar "Çakışma — birleştiriliyor" olarak tüm değerleriyle gösterilir; AI birleşik notunda "Orijinalleri göster" bulunur.
- **Canlı Merkle Tree & Sync Inspector:** İki istemcinin ağaçlarını yan yana gösterir (kök + 16 birinci seviye düğüm; değişen düğüm açılınca bucket'ları ve kayıtları görünür). Offline değişiklikte ilgili yol kırmızı yanar, Reconnect sonrası yeşile döner.
- **Bant Genişliği & Chaos Paneli:** Canlı sayaç: *"Full State Sync (KB) vs. Merkle Delta Sync (KB, hash overhead dahil) — % Tasarruf"*. Yapay gecikme (ms) ve mesaj kaybı (%) slider'ları.

## 2. Test ve Doğrulama Gereksinimleri
- `packages/core` için **Vitest** ile birim ve property testleri yaz:
  1. Convergence: Rastgele eşzamanlı işlemler sonrası `merge(A, B)` ile `merge(B, A)` birebir aynı; `merge(A, A) === A`; üç replikada birleşme sırası sonucu değiştirmiyor.
  2. Idempotency: Sırasız ve tekrarlı gelen kayıt durumları sonucu bozmuyor.
  3. MV-Register: Eşzamanlı iki yazım = 2 değer (çakışma); diğerini gördükten sonra yapılan yazım = 1 değer (çakışma yok); AI birleşik yazımı her iki değeri de domine ediyor.
  4. PNCounter: A `-2`, B `+5` → iki tarafta `+3`.
  5. Canonical hash: Aynı kayıt farklı anahtar sırasıyla kurulduğunda aynı hash çıkıyor.
  6. `diffTrees`: 1.000 kayıtta yalnızca 2 kayıt değişince yalnızca o 2 ID dönüyor; tek tarafta bulunan kayıt da tespit ediliyor.
  7. `parseFieldNote`: Örnek Türkçe cümlelerden doğru mutasyonlar çıkıyor.
- `apps/server` için: Sunucu aynı çakışma için AI'ı yalnızca bir kez çağırıyor; fallback API key olmadan çalışıyor.
- Tüm testleri çalıştır ve geçtiğini doğrula.

## 3. Uygulama Sırası
1. Önce `packages/core` (HLC, CRDT'ler, kayıt modelleri, SHA-256, MerkleTree, parseFieldNote) + Vitest testlerini yaz ve tüm testleri geçir.
2. Ardından `apps/server` (WebSocket sync protokolü + Chaos Middleware + AI merge/parse) katmanını kur.
3. Son olarak `apps/web` (IndexedDB + Split-Screen + Merkle Görselleştirici + Tasarruf Sayacı + PWA) arayüzünü geliştir ve uçtan uca doğrula.
```

---

## 7. Mimari Kararlar ve Değişiklik Gerekçeleri

| # | Önceki Tasarım | Yeni Tasarım | Gerekçe |
|---|---|---|---|
| 1 | Notlar: `LWW + çakışma geçmişi`; eşzamanlılık HLC ile tespit ediliyordu | `MVRegister` + Version Vector | HLC yalnızca toplam sıralama verir; iki yazımın *eşzamanlı* mı yoksa biri diğerini *görerek* mi yapıldığını ayırt edemez. LWW kaybeden değeri zaten siler. MV-Register çakışmayı doğru tespit eden standart CRDT'dir. |
| 2 | `stockDelta` iş emrinin içinde | Ayrı `InventoryItem` kaydı (`qty: PNCounter`) | Demoda teknisyen ve depo *aynı parçanın* stoğunu değiştiriyor. Stok iş emri başına tutulursa `+3` sonucu ortaya çıkmaz. |
| 3 | AI merge çağıranı belirsiz | Yalnızca sunucu, kayıt başına bir kez; sonuç yeni bir CRDT yazımı | Her istemci AI'ı kendisi çağırsaydı LLM her seferinde farklı metin üreteceği için replikalar asla aynı duruma gelmezdi (yakınsama bozulurdu). |
| 4 | Sesli giriş: Web Speech + sunucudaki AI endpoint'i | Cihazda kural tabanlı `parseFieldNote` (offline) + AI (online) | Offline-first bir üründe ana saha girişi sunucuya bağımlıydı; ölü bölgede çalışmazdı. Chrome'un Web Speech'i de genelde sesi buluta gönderir. |
| 5 | Offline'da F5 garantisi yalnızca IndexedDB'ye dayanıyordu | Service Worker (PWA) eklendi | IndexedDB veriyi korur ama uygulama dosyalarını korumaz. Gerçek uçak modunda F5 yapılınca tarayıcının "bağlantı yok" sayfası açılırdı. |
| 6 | SHA-256 kaynağı belirsiz | Saf TS, senkron SHA-256 | `crypto.subtle` async olduğu için tüm Merkle API'sini async yapardı. Ayrıca yalnızca güvenli context'te (HTTPS/localhost) çalışır; telefonlar `http://192.168.x.x` üzerinden bağlandığında tanımsız kalırdı. |
| 7 | Hash için serileştirme tanımsız | Canonical (anahtarları sıralı) JSON | Aynı durum iki cihazda farklı anahtar sırasıyla serileştirilirse hash'ler hiç eşleşmez ve Merkle diff her şeyi "farklı" sayar. |
| 8 | Sadece reconnect sync'i tanımlıydı | Online iken canlı push + bağlanınca Merkle anti-entropy | Online iki panel arasında değişikliğin anında görünmesi gerekiyor. Merkle karşılaştırması gecikmiş değişiklikleri telafi etme (catch-up) mekanizmasıdır. |
| 9 | "%30 paket kaybı" | Mesaj seviyesinde kayıp + zaman aşımı/yeniden deneme | WebSocket TCP üzerindedir, paket kaybını TCP gizler. Kaybı uygulama seviyesinde simüle etmek gerekir, protokol de bunu tolere etmelidir. Idempotent merge, yeniden denemeyi güvenli kılar. |
| 10 | Playwright `setOffline` ile split-screen | Her istemci ayrı context'te (`?node=A`) | `setOffline` tüm context'i etkiler; aynı sayfadaki iki panel birlikte offline olurdu. |
| 11 | IndexedDB'de "HLC olay günlüğü" | Sadece CRDT durumu | State-based CRDT ile olay günlüğü gereksiz. Hem fazladan saklama yükü hem tutarlılık riski getirir. Audit bilgisi `mergedFrom` ile verinin içinde taşınır. |
| 12 | Silme tanımsız | Silme yok, `İptal` durumu var | CRDT'de silme tombstone ve çöp toplama gerektirir. 40 saatte gereksiz risk. |
| 13 | "Fastify/Express" | Fastify + `@fastify/websocket` | Karar verilmemiş seçenekler geliştirme sırasında zaman kaybettirir. |
| 14 | Tasarruf rakamları sabit (`480 KB -> 1.4 KB`) | Canlı ölçüm, hash overhead dahil | Jüri sorduğunda rakamın gerçek ve dürüst olması gerekir. Hash alışverişini saymamak tasarrufu olduğundan büyük gösterir. |

> **Fiziksel cihaz testi notu:** Telefonlarla LAN üzerinden test için uygulama HTTPS ile sunulmalıdır (`@vitejs/plugin-basic-ssl` veya `mkcert`). Service Worker ve mikrofon erişimi güvenli context gerektirir.

> **İstatistik notu (mimari dışı):** Bölüm 1'deki B2M ve Gartner (dakika başına 5.600$) verileri birkaç yıl önceki çalışmalara dayanıyor. Jüri sorusuna karşı yayın yılları kaynakların yanına eklenmelidir.
