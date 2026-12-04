# MerkleSync — Arayüz Tasarım Dokümanı (DESIGN.md)

> **Durum:** Taslak v1
> **İlgili dokümanlar:** [Proje dokümantasyonu](./merklesync-dokumantasyon.md) · [Mimari](./ARCHITECTURE.md)
> Bu doküman arayüzün **nasıl görüneceğini ve nasıl davranacağını** tanımlar. Wireframe'ler ölçeksizdir ve yerleşimi gösterir; renk ve ölçüler token tablolarında verilmiştir.

---

## 1. Tasarım İlkeleri

1. **Görünmeyeni görünür kıl.** CRDT ve Merkle jüri için soyut kavramlar. Arayüz her senkronizasyonu *görülebilir* hale getirmeli: hangi düğüm farklı, kaç byte gitti, kim neyi değiştirdi.
2. **Offline bir hata değil, normal bir durumdur.** Çevrimdışıyken kırmızı hata kutuları gösterilmez. Uygulama sakin bir şekilde "yerelde çalışılıyor" der ve her şey çalışmaya devam eder.
3. **Hiçbir veri sessizce kaybolmaz.** Çakışan notlar birleştirilene kadar iki sürüm de ekranda görünür. Birleştirildikten sonra da orijinallere bir tık uzaklıktadır.
4. **Renk tek başına anlam taşımaz.** Her durum renk + ikon + metin üçlüsüyle gösterilir. Bu hem renk körlüğü hem de solgun projektör için gerekli.
5. **Sahne için tasarla.** Demo 2 dakika sürüyor ve projektörde izleniyor. Kritik bilgiler (stok adedi, tasarruf yüzdesi, çakışma durumu) 3 metreden okunabilir büyüklükte olmalı.

---

## 2. Hedef Ekranlar ve Modlar

| Mod | URL | Hedef çözünürlük | Kullanım |
|---|---|---|---|
| **Split-screen demo** | `/` | 1920×1080 önerilen, **1280×720 minimum** (projektör) | Jüri demosu: iki panel + Sync Inspector |
| **Tek istemci** | `/?node=A` | 390×844 (telefon) → masaüstü | Fiziksel uçak modu testi, Playwright |

Yerleşim 1280×720'de de çalışmalı. Paneller kendi içinde kaydırılır, Sync Inspector daraltılabilir.

---

## 3. Görsel Dil

### 3.1 Tema
**Koyu "kontrol odası" teması.** Merkle ağacındaki durum renkleri ve canlı sayaçlar koyu zeminde daha belirgin görünür. Demodan önce projektörde mutlaka prova yapılmalıdır. Projektör soluk kalırsa açık tema (P2) devreye alınabilir; token yapısı buna hazırdır.

### 3.2 Renk Token'ları

| Token | Hex | Tailwind | Kullanım |
|---|---|---|---|
| `bg` | `#0B1120` | `slate-950` (özel) | Sayfa zemini |
| `surface` | `#111827` | `gray-900` | Panel, kart |
| `surface-2` | `#1F2937` | `gray-800` | Kart içi alanlar, girişler |
| `border` | `#334155` | `slate-700` | Ayraçlar |
| `text` | `#E2E8F0` | `slate-200` | Ana metin |
| `text-muted` | `#94A3B8` | `slate-400` | İkincil metin, etiketler |
| `primary` | `#38BDF8` | `sky-400` | Birincil butonlar, odak halkası |
| **`synced`** | `#10B981` | `emerald-500` | Çevrimiçi, senkron, eşleşen Merkle düğümü |
| **`offline`** | `#F59E0B` | `amber-500` | Çevrimdışı, senkronize edilmemiş yerel değişiklik |
| **`diverged`** | `#F43F5E` | `rose-500` | Replikalar uyuşmuyor: farklı Merkle düğümü, not çakışması, negatif stok |
| **`ai`** | `#A78BFA` | `violet-400` | AI ile birleştirildi / ayrıştırıldı |

**Anlam kuralı:** *Yeşil* her şeyin eşleştiğini, *amber* henüz gönderilmemiş bir şey olduğunu, *kırmızı (rose)* iki tarafın farklı düşündüğünü, *mor* AI'ın devreye girdiğini anlatır. Bu dört renk başka bir amaçla kullanılmaz.

### 3.3 Tipografi
- **UI:** Inter. **Sayılar, hash'ler, byte değerleri ve log:** JetBrains Mono (`tabular-nums`).
- Fontlar **paketle birlikte gelir** (`@fontsource/*`). CDN kullanılmaz, çünkü offline açılışta yüklenmezdi.

| Rol | Boyut / Ağırlık |
|---|---|
| Panel başlığı | 18px / 600 |
| Gövde | 14px / 400 |
| Etiket | 12px / 500, büyük harf, `tracking-wide` |
| Stok adedi | 28px / 700 mono |
| Tasarruf yüzdesi | 48px / 800 mono |
| Hash / log | 12px / 400 mono |

### 3.4 Boşluk, Köşe, Gölge
- 4px tabanlı ölçek (`1 = 4px`). Kart iç boşluğu 16px, panel iç boşluğu 20px.
- Köşe yarıçapı: kart `12px`, buton/giriş `8px`, chip `9999px`.
- Gölge yerine 1px `border` ve `surface` katmanları kullanılır.
- **Durum çerçevesi:** Panel durumu, panelin üst kenarında 3px renkli bir çizgiyle gösterilir.

### 3.5 İkonlar
`lucide-react` paketi bundle'a dahildir.

| Durum | İkon |
|---|---|
| Çevrimiçi | `Wifi` |
| Çevrimdışı | `WifiOff` |
| Senkronize ediliyor | `RefreshCw` (dönen) |
| Çakışma | `GitMerge` |
| AI | `Sparkles` |
| Bekleyen değişiklik | `CircleDot` |
| Teknisyen | `Wrench` |
| Depo | `Warehouse` |
| Sunucu | `Server` |

---

## 4. Ana Ekran — Split-Screen Demo

```
┌────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ◆ MerkleSync    Senaryo: [ Saha Servis ▾ ]        [Server] Bağlı · 3 düğüm    [↺ Demoyu Sıfırla]  [?] │
├───────────────────────────────────────────────┬────────────────────────────────────────────────┤
│▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔ (durum çizgisi) ▔▔▔▔▔▔▔▔▔▔│▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔│
│ [Wrench] SAHA TEKNİSYENİ            tech-7f2a │ [Warehouse] MERKEZ DEPO               depot-91c0 │
│ (Wifi) Çevrimiçi              [ Çevrimdışı Ol ]│ (Wifi) Çevrimiçi                [ Çevrimdışı Ol ]│
├───────────────────────────────────────────────┼────────────────────────────────────────────────┤
│  HIZLI SAHA GİRİŞİ                            │  HIZLI SAHA GİRİŞİ                             │
│  ┌─────────────────────────────────────┬───┐  │  ┌──────────────────────────────────────┬───┐  │
│  │ Ne yaptınız? Örn: "2 conta kullandım"│ 🎤│  │  │                                      │ 🎤│  │
│  └─────────────────────────────────────┴───┘  │  └──────────────────────────────────────┴───┘  │
│                                               │                                                │
│  İŞ EMRİ  [ #1042 · Kazan dairesi vana arızası ▾ ]│  İŞ EMRİ  [ #1042 · Kazan dairesi vana a… ▾ ] │
│  ┌──────────────────────────────────────────┐ │  ┌───────────────────────────────────────────┐ │
│  │ #1042  Kazan Dairesi B2       ◐ Devam    │ │  │ #1042  Kazan Dairesi B2       ◐ Devam     │ │
│  │ Atanan: Mehmet K.                        │ │  │ Atanan: Mehmet K.                         │ │
│  │ TEŞHİS NOTU                              │ │  │ TEŞHİS NOTU                               │ │
│  │ Haftalık kontrol yapıldı.                │ │  │ Haftalık kontrol yapıldı.                 │ │
│  │                    Depo · 09:12  [Düzenle]│ │  │                    Depo · 09:12  [Düzenle] │ │
│  └──────────────────────────────────────────┘ │  └───────────────────────────────────────────┘ │
│                                               │                                                │
│  STOK                          [ ⌕ parça ara ]│  STOK                           [ ⌕ parça ara ]│
│  Conta DN50                [−]   10 adet  [+] │  Conta DN50                 [−]   10 adet  [+] │
│  Küresel vana 1"           [−]    4 adet  [+] │  Küresel vana 1"            [−]    4 adet  [+] │
│  Basınç manometresi        [−]    7 adet  [+] │  Basınç manometresi         [−]    7 adet  [+] │
│  … (kaydırılabilir)                           │  … (kaydırılabilir)                            │
├───────────────────────────────────────────────┴────────────────────────────────────────────────┤
│ SYNC INSPECTOR                                                                       [▾ Daralt] │
│ ┌ MERKLE AĞAÇLARI ─────────────────────┐ ┌ BANT GENİŞLİĞİ ─────────┐ ┌ AĞ KOŞULLARI ──────────┐ │
│ │  Teknisyen     Sunucu      Depo      │ │  %99.5                  │ │ Teknisyen               │ │
│ │   (9c07)       (9c07)     (9c07)     │ │  daha az veri           │ │  Gecikme ━━━○──── 300ms │ │
│ │  ■■■■■■■■      ■■■■■■■■   ■■■■■■■■   │ │  Tam   ██████ 418.6 KB  │ │  Kayıp   ○─────── %0    │ │
│ │  ■■■■■■■■      ■■■■■■■■   ■■■■■■■■   │ │  Delta ▏        2.1 KB  │ │ Depo                    │ │
│ └──────────────────────────────────────┘ │  [Sync günlüğü ▸]       │ │  …                      │ │
│                                          └─────────────────────────┘ │ [İdeal][Kırsal 2G][Kes.]│ │
│                                                                      └─────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Yükseklik bütçesi (720p):**

| Alan | Yükseklik |
|---|---|
| Üst bar | 48px |
| Panel başlığı | 64px |
| Panel içeriği | esnek, kendi içinde kaydırılır |
| Sync Inspector (açık) | 240px |
| Sync Inspector (daraltılmış) | 40px; tek satırda kök hash'leri ve son tasarruf yüzdesini gösterir |

---

## 5. Bileşenler

### 5.1 Üst Bar
- **Logo:** `◆ MerkleSync`
- **Senaryo seçici:** *Depo ve Lojistik · Saha Servis · Enerji ve Altyapı*. Değiştirildiğinde onay istenir, ardından demo sıfırlanır.
- **Sunucu durumu:** `[Server] Bağlı · 3 düğüm`. Sunucuya ulaşılamazsa amber renkte `Sunucuya ulaşılamıyor — yerel çalışılıyor` yazar.
- **↺ Demoyu Sıfırla:** Onay diyaloğu açar. Tüm IndexedDB'leri ve sunucu durumunu temizleyip seed verisini yükler.
- **?:** Klavye kısayolları penceresini açar (bkz. 9).

### 5.2 Panel Başlığı ve Bağlantı Anahtarı

Panel bağlantı durumları:

```mermaid
stateDiagram-v2
    [*] --> Baglaniyor
    Baglaniyor --> Senkronize: anti-entropy tamamlandı
    Senkronize --> Senkronize: canlı push
    Senkronize --> Cevrimdisi: "Çevrimdışı Ol"
    Cevrimdisi --> Baglaniyor: "Yeniden Bağlan"
    Baglaniyor --> Ulasilamiyor: sunucu yanıt vermiyor
    Ulasilamiyor --> Baglaniyor: backoff sonrası deneme
    Senkronize --> SenkronizeEdiliyor: periyodik / tetiklenen tur
    SenkronizeEdiliyor --> Senkronize
```

| Durum | Üst çizgi | Etiket | Buton |
|---|---|---|---|
| Senkronize | `synced` | `(Wifi) Çevrimiçi` | `Çevrimdışı Ol` (ikincil) |
| Çevrimdışı | `offline` + başlıkta hafif çapraz çizgili desen | `(WifiOff) Çevrimdışı · 3 bekleyen değişiklik` | **`Yeniden Bağlan`** (birincil, amber) |
| Bağlanıyor / Senkronize ediliyor | `primary`, soldan sağa akan animasyon | `(RefreshCw) Senkronize ediliyor… 3/5` | devre dışı |
| Ulaşılamıyor | `offline` | `Sunucuya ulaşılamıyor — yerel çalışılıyor` | `Tekrar Dene` |

- Bir tur başarıyla bittiğinde etiket 3 saniye boyunca `✓ Senkronize · 2.1 KB · 240 ms` gösterir, sonra normale döner.
- **Bekleyen değişiklik sayısı**, sunucuya ulaşmamış ve yerelde değişmiş kayıtların sayısıdır.

### 5.3 Hızlı Saha Girişi

```
┌──────────────────────────────────────────────────────────┬────┐
│ Kazan dairesindeki 3 nolu vanayı değiştirdim, 2 adet      │ 🎤 │
│ conta kullandım                                           │    │
└──────────────────────────────────────────────────────────┴────┘
  Algılanan işlemler                       [Cihazda ayrıştırıldı]
  ( Conta DN50  −2 )  ( Durum → Tamamlandı )  ( Not: "3 nolu vana değiştirildi" )
                                                 [ Vazgeç ]  [ Uygula ⏎ ]
```

- `Enter` ile ayrıştırılır, önizlemedeyken tekrar `Enter` ile uygulanır. İşlemler seçili iş emrine uygulanır.
- **Önizleme chip'leri:** Her chip ayrı bir mutasyondur ve `×` ile çıkarılabilir. Stok chip'inde parça adı ve imzalı adet bulunur.
- **Kaynak rozeti:**

  | Rozet | Ne zaman |
  |---|---|
  | `Cihazda ayrıştırıldı` (gri) | Kural tabanlı ayrıştırıcı kullanıldıysa |
  | `✦ AI ile ayrıştırıldı` (`ai`) | Online iken AI daha zengin bir sonuç döndürdüyse; chip'ler yumuşak geçişle güncellenir |
  | `Çevrimdışı — cihaz üzerindeki ayrıştırıcı kullanıldı` (amber, küçük) | Panel offline iken |

- **Mikrofon butonu:** Yalnızca Web Speech API destekleniyorsa görünür. Dinlerken buton kırmızı nabız atar ve metin canlı yazılır.
- **Ayrıştırılamayan giriş:** `Bu notta işlem bulunamadı — not olarak eklenecek` yazar ve yalnızca not chip'i oluşur.

### 5.4 İş Emri Seçici ve Kartı
- **Seçici:** Aranabilir combobox, `#1042 · Kazan dairesi vana arızası` biçiminde. Çakışmalı iş emirlerinin yanında `GitMerge` ikonu görünür.
- **Kart başlığı:** Numara, konum, durum chip'i.

| Durum chip'i | Görünüm |
|---|---|
| Açık | `slate`, içi boş daire `○` |
| Devam Ediyor | `sky`, yarım daire `◐` |
| Tamamlandı | `synced`, `✓` |
| İptal | gri, üstü çizili |

- Durum chip'ine tıklanınca durum değiştirme menüsü açılır (LWW alanı).
- Senkronize edilmemiş alanların yanında amber `CircleDot` görünür.

### 5.5 Teşhis Notu: Durumlar (demonun kilit bileşeni)

**1 · Normal**
```
TEŞHİS NOTU
Haftalık kontrol yapıldı.
                              Depo · 09:12   [Düzenle]
```

**2 · Yerel, senkronize edilmemiş** (amber nokta)
```
TEŞHİS NOTU                              ● Senkronize edilmedi
Ana vanada sızıntı var, basınç düşüyor.
                              Sen · 14:32    [Düzenle]
```

**3 · Çakışma — birleştiriliyor** (rose çerçeve)
```
┃ ⑂ ÇAKIŞMA — 2 SÜRÜM                       ✦ AI birleştiriyor…
┃ ┌ Saha Teknisyeni · 14:32 ─────────────────────────────┐
┃ │ Ana vanada sızıntı var, basınç düşüyor.               │
┃ └──────────────────────────────────────────────────────┘
┃ ┌ Merkez Depo · 14:35 ─────────────────────────────────┐
┃ │ Conta tedarikçisi değişti, yarın sabah kontrol        │
┃ │ edilmeli.                                             │
┃ └──────────────────────────────────────────────────────┘
```

**4 · AI ile birleştirildi** (mor sol çizgi)
```
┃ TEŞHİS NOTU                              ✦ AI ile birleştirildi
┃ Ana vanada sızıntı tespit edildi ve basınç düşüyor. Conta
┃ tedarikçisi değiştiği için yeni contalarla yarın sabah
┃ kontrol yapılmalı.
┃ ▸ Orijinalleri göster (2)                Sunucu · 14:36 [Düzenle]
```

- **Durum 3 → 4 geçişi:** İki sürüm kartı birbirine doğru kayıp tek karta dönüşür (300ms). Ardından metin yukarıdan aşağıya bir parıltıyla belirir. Geçiş **iki panelde de aynı anda** görünür; bu, yakınsamanın görsel kanıtıdır.
- **Kural tabanlı birleştirmede** mor rozet yerine gri `Kural tabanlı birleştirme` rozeti gösterilir ve metin madde madde listelenir.
- **"Orijinalleri göster":** Durum 3'teki sürüm kartları salt okunur olarak açılır.
- **"Düzenle" (çakışma varken):** Düzenleyici iki sürümü üstte gösterir. Kaydedilen metin `mergedBy: manual` olarak çakışmayı çözer.

### 5.6 Stok Satırı

```
Conta DN50                       [−]    13 adet    [+]     (+3)
  ▾ Teknisyen −2 · Depo +5 · Başlangıç 10
```

- **Adet:** 28px mono. `[−]` ve `[+]` 1 adet değiştirir; basılı tutulursa tekrarlar. Adede tıklanınca "±N gir" alanı açılır.
- **Katkı dökümü** (PN-Counter): Satır genişletilince görünür. Düğüm etiketleri `peers` mesajından gelir. Jüriye "işlemlerin hiçbiri kaybolmadı" mesajını veren alan budur.
- **Senkronize edilmemiş değişiklik:** Adedin yanında amber `● −2 bekliyor` chip'i.
- **Senkronizasyon sonrası:** Adet eski değerden yenisine sayarak geçer (400ms) ve `(+3)` farkı 2 saniye boyunca yeşil chip olarak görünür.
- **Negatif stok:** Adet rose renginde yazılır ve yanında `Stok eksiye düştü` uyarısı çıkar.

### 5.7 Sync Inspector

#### a) Merkle Ağaçları
```
     Teknisyen                   Sunucu                    Depo
      ● a3f1                     ● 9c07                   ● 9c07
 0 1 2 3 4 5 6 7 8 9 a b c d e f  (aynı ızgara)          (aynı ızgara)
 ■ ■ ■ ▣ ■ ■ ■ ■ ■ ■ ■ ■ ■ ■ ■ ■
       ↓ (3'e tıklandı)
 30 31 … 3a … 3f
 ■  ■    ▣    ■        3a ▸ inv:conta  e91b… ≠
                            wo:1042    44c0… ≠
```
- **Üç ağaç:** Teknisyen, Sunucu, Depo. Her istemci ağacı **sunucu ağacıyla** karşılaştırılır, çünkü senkronizasyon ortağı sunucudur. Sunucu ağacı referanstır ve nötr çerçeveyle gösterilir.
- **Kök:** Daire ve hash'in ilk 4 hex karakteri. Hücreler 16 seviye-1 düğümünü temsil eder.

  | Hücre durumu | Görünüm |
  |---|---|
  | Eşleşiyor | `synced` %40 opaklık |
  | Farklı | `diverged`, dolu ve nabız atan |
  | Boş | kesikli çerçeve |

- **Kök yolu vurgusu:** Farklı bir hücre ile kök arasındaki bağlantı çizgisi kırmızı yanar.
- **Etkileşim:**
  - Hücrenin üzerine gelince yol, hash ve kayıt sayısı görünür.
  - Hücreye tıklanınca altında 16 bucket açılır.
  - Bucket'a tıklanınca kayıtları (`id`, kısa hash, `≠`) listelenir.
- **Senkronizasyon animasyonu:** Reconnect sırasında sorgulanan hücreler sırayla `primary` renkte yanıp söner (protokolün "iniş" adımları). Eşleşenler yeşile döner.
- **Veri kaynağı:** İstemci ağaçları sayfa içindeki replikalardan gelir. Sunucu ağacı ayrı bir gözlemci kanalından gelir (mimari §5.2, `inspector`). Bu kanal bant genişliği ölçümüne ve chaos ayarlarına dahil değildir ve panel offline olsa bile çalışır.

#### b) Bant Genişliği
```
 SON SENKRONİZASYON · Teknisyen · 14:36:02

        %99.5                           ← 48px, sayarak artar
        daha az veri

 Tam senkronizasyon  ████████████████████████  418.6 KB
 Merkle delta        ▏                            2.1 KB
                     hash 0.9 KB · kayıt 1.2 KB · 5 tur · 240 ms
 [ Sync günlüğü ▸ ]
```
- Çubuklar gerçek orana göre çizilir. Delta çubuğu çok ince kalacağı için minimum 2px genişlik verilir.
- Yalnızca sayaç sıfırlandıktan sonraki turlar gösterilir (ilk veri çekimi dahil edilmez).

#### c) Sync Günlüğü (açılır çekmece, mono)
```
14:36:02.110  → sync.root        a3f1…            64 B
14:36:02.180  ← sync.root.res    ≠                71 B
14:36:02.183  → sync.nodes       [""]             40 B
14:36:02.230  ← sync.nodes.res   16 hash         590 B
14:36:02.234  → sync.nodes       ["3"]            41 B
14:36:02.281  ← sync.nodes.res   16 hash         590 B
14:36:02.284  → sync.leaves      ["3a"]           44 B
14:36:02.316  ← sync.leaves.res  4 yaprak        412 B
14:36:02.320  → sync.records     2 kayıt         640 B
14:36:02.350  ← sync.records.res 2 kayıt         702 B
14:36:02.351  ✓ Yakınsadı · 2 kayıt birleşti · 1 çakışma → AI
14:36:03.420  ← push             wo:1042 (✦ AI)  910 B
```
- Düşürülen mesajlar `✕ düşürüldü (chaos)`, zaman aşımları `⟳ yeniden deneme 2/5` olarak rose/amber renkte gösterilir.

#### d) Ağ Koşulları (Chaos)
- İstemci başına iki slider: **Gecikme** 0–3000 ms, **Mesaj kaybı** %0–50.
- **Hazır ayarlar:**

  | Ayar | Gecikme | Kayıp |
  |---|---|---|
  | `İdeal` | 0 | %0 |
  | `Kırsal 2G` | 1500 ms | %30 |
  | `Kesintili` | 300 ms | %10 |

- Offline olmak bir chaos ayarı değildir; panel başlığındaki anahtardan yapılır. Böylece iki kavram karışmaz.

---

## 6. Demo Akışı — Ekran Senaryosu

| Zaman | Konuşmacı / Aksiyon | Ekranda olan |
|---|---|---|
| 0:00 | "İki ekip, aynı veri." | İki panel de yeşil, üç Merkle kökü aynı (`9c07`), Conta = 10. |
| 0:15 | Teknisyen panelinde **Çevrimdışı Ol** (kısayol `1`) | Sol panel çizgisi amber olur ve başlık çizgili hale gelir; `Çevrimdışı` yazar. |
| 0:25 | Hızlı girişe cümle yazılır → **Uygula** | Chip'ler (`Cihazda ayrıştırıldı`) → Conta 8 `● −2 bekliyor`, not durum 2, teknisyen ağacında `3` hücresi ve kök yolu **kırmızı** yanar. |
| 0:45 | Depo panelinde Conta `+5`, not düzenlenir | Depo anında senkronize olur: Conta 15. Depo ve sunucu kökü aynı yeni değere geçer; teknisyen farklı kalır. |
| 1:05 | "Teknisyen bodrumdan çıktı." → **Yeniden Bağlan** | Başlıkta `Senkronize ediliyor… 3/5`; ağaçta iniş animasyonu; günlük satırları akar. |
| 1:15 | — | Tasarruf sayacı **%99.5**'e sayar; **iki panelde Conta 13** `(+3)`; not durum 3 (çakışma) olarak görünür. |
| 1:20 | "AI iki notu da koruyarak birleştiriyor." | ~1 sn sonra iki panelde **aynı anda** durum 4'e geçer: `✦ AI ile birleştirildi`. |
| 1:35 | **Orijinalleri göster** + stok dökümü açılır | `Teknisyen −2 · Depo +5 · Başlangıç 10` — "hiçbir işlem kaybolmadı". |
| 1:45 | Tüm Merkle hücreleri yeşil, üç kök eşit | Kapanış cümlesi. |

**Yedek planlar:**
- **AI gecikirse** kural tabanlı rozet gösterilir ve akış aynen devam eder.
- **İnternet tamamen giderse** demo localhost'ta çalıştığı için etkilenmez.

---

## 7. Tek İstemci Modu (Mobil)

```
┌──────────────────────────────┐
│ ◆ MerkleSync     ● Çevrimiçi │
│ Saha Teknisyeni · tech-7f2a  │
├──────────────────────────────┤
│ ┌──────────────────────┬───┐ │
│ │ Ne yaptınız?          │ 🎤│ │
│ └──────────────────────┴───┘ │
│                              │
│ İŞ EMİRLERİ          ⌕       │
│ ┌──────────────────────────┐ │
│ │ #1042 Kazan dairesi vana │ │
│ │ ◐ Devam · B2   ⑂ çakışma │ │
│ └──────────────────────────┘ │
│ ┌──────────────────────────┐ │
│ │ #1043 Trafo T-12 bakım   │ │
│ │ ○ Açık · Köy merkezi     │ │
│ └──────────────────────────┘ │
├──────────────────────────────┤
│  [İşler]   [Stok]   [Senkron] │
└──────────────────────────────┘
```

- **Alt sekmeler:**

  | Sekme | İçerik |
  |---|---|
  | İşler | Liste; dokununca tam ekran iş emri detayı açılır (§5.4–5.5) |
  | Stok | §5.6 satırları, tam genişlikte |
  | Senkron | Kendi Merkle ağacı (son bilinen sunucu köküyle karşılaştırmalı), son tasarruf, bekleyen değişiklik listesi, `Çevrimdışı mod (simülasyon)` anahtarı |

- Bu modda gerçek ağ durumu (`navigator.onLine`) da dinlenir. Uçak modu açılınca başlık kendiliğinden `Çevrimdışı` olur.
- Dokunma hedefleri en az 44×44px; stok `[−]` ve `[+]` 48px.

---

## 8. Hareket ve Animasyon

| Olay | Animasyon | Süre |
|---|---|---|
| Panel offline olur | Üst çizgi rengi geçişi + başlık deseni belirir | 200ms |
| Merkle hücresi farklılaşır | Kırmızı dolgu + 2 nabız, sonra sabit kalır | 600ms |
| Senkronizasyon inişi | Sorgulanan hücreler sırayla `primary` parlar | mesaj başına |
| Stok adedi değişir | Sayarak geçiş + fark chip'i | 400ms + 2s |
| Tasarruf sayacı | 0'dan hedefe ease-out sayım | 800ms |
| Çakışma → birleşik not | İki kart birleşir + metin parıltısı | 300ms + 400ms |

`prefers-reduced-motion` açıksa tüm animasyonlar anlık durum değişimine iner; sayaçlar doğrudan son değeri gösterir.

---

## 9. Klavye Kısayolları (sunum için)

| Tuş | İşlev |
|---|---|
| `1` / `2` | Teknisyen / Depo panelini çevrimdışı ↔ çevrimiçi |
| `I` | Sync Inspector'ı aç/daralt |
| `L` | Sync günlüğünü aç/kapat |
| `Shift + R` | Demoyu sıfırla (onaylı) |
| `?` | Kısayol yardımı |

Bir metin alanına odaklanılmışken kısayollar devre dışı kalır.

---

## 10. Erişilebilirlik

- **Kontrast:** Metin/zemin kontrastı en az WCAG AA (4.5:1). `text-muted`, `surface` üzerinde 12px'te bile AA'yı sağlar.
- **Klavye erişimi:** Tüm etkileşimli öğelere klavyeyle ulaşılabilir. Odak halkası 2px `primary` olarak görünür.
- **Ekran okuyucu:** Bağlantı durumu ve senkronizasyon sonucu `aria-live="polite"` ile duyurulur (ör. "Teknisyen senkronize edildi, 2 kayıt birleşti").
- **Merkle hücreleri:** `aria-label` ile yol ve durum belirtilir (ör. "Düğüm 3, sunucuyla farklı").
- **Renk bağımsızlığı:** Hiçbir bilgi yalnızca renkle verilmez (bkz. ilke 4).

---

## 11. Metin Sözlüğü (UI dili Türkçe)

| Kavram | Arayüz metni |
|---|---|
| Go Offline / Reconnect | **Çevrimdışı Ol** / **Yeniden Bağlan** |
| Synced | Senkronize |
| Pending changes | N bekleyen değişiklik |
| Conflict | Çakışma — N sürüm |
| AI merged | ✦ AI ile birleştirildi |
| Rule-based merge | Kural tabanlı birleştirme |
| Show originals | Orijinalleri göster |
| Full sync / Delta | Tam senkronizasyon / Merkle delta |
| Savings | daha az veri |
| Server unreachable | Sunucuya ulaşılamıyor — yerel çalışılıyor |
| Parsed on device | Cihazda ayrıştırıldı |
| Negative stock | Stok eksiye düştü |

Teknik terimler (Merkle, CRDT, hash) yalnızca Sync Inspector'da kullanılır. Saha panelleri sade dilde kalır.

---

## 12. Öncelikler

| Öncelik | Bileşenler |
|---|---|
| **P0** | Split-screen yerleşimi, panel bağlantı anahtarı ve durumları, iş emri kartı, not durumları 1–4, stok satırı, tasarruf sayacı, hızlı giriş (metin) |
| **P1** | Merkle ağacı görselleştirmesi ve iniş animasyonu, sync günlüğü, chaos paneli, stok katkı dökümü, tek istemci (mobil) modu, klavye kısayolları |
| **P2** | Sesli giriş, açık tema, bucket/kayıt seviyesine inen Merkle detayı, gelişmiş animasyonlar |
