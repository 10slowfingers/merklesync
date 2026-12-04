# Katkı Rehberi — MerkleSync

MerkleSync hackathon deposuna hoş geldiniz. Takım olarak hızlı ama düzenli ilerlemek için aşağıdaki dal, commit ve test kurallarına uyuyoruz.

## Katkı Akışı (Branch & PR)

- `main` dalı her zaman çalışır ve testleri geçer durumda tutulur (`main`'e force-push yapılmaz).
- Yeni bir iş için `main`'den kısa ömürlü bir dal aç: `<type>/<kısa-ad>` (örn. `feat/core-hlc`, `fix/sync-retry`, `feat/web-merkle-view`).
- Değişiklikleri küçük ve odaklı tut; Pull Request açıp kısa bir inceleme sonrası `main`'e birleştir.
- Dışarıdan veya fork üzerinden gelen PR'lar da aynı kurallarla kabul edilir.

## Çakışma (Git Conflict) Kuralları

- **En baştan azalt:** Yeni dal açmadan önce `git pull origin main` yap; paralel çalışırken paket ve dosya sorumluluklarını ayır (`core` / `server` / `web`).
- **Kendi dalında merge ile çöz:** Çakışmayı PR sahibi kendi dalında `git fetch origin && git merge origin/main` ile çözer (paylaşılan dallarda `rebase` ve force-push karmaşasına girilmez).
- **Başkasının kodunu ezme:** Çakışma takım arkadaşının yazdığı mantığa dokunuyorsa tek taraflı `ours`/`theirs` seçmek yerine sorarak ve her iki amacı koruyarak birleştir.
- **`pnpm-lock.yaml` çakışması:** Kilit dosyasını elle düzenleme; `main`'den al (`git checkout origin/main -- pnpm-lock.yaml`) ve `pnpm install` çalıştırarak temiz biçimde yeniden üret.
- **Çözüm sonrası zorunlu doğrulama:** Çakışma çözüldükten sonra `pnpm typecheck` ve `pnpm test` çalıştırılıp yeşil olmadan commit/push yapma.

## Commit Standardı (Conventional Commits)

- **Biçim:** `<type>(<scope>): <emir kipinde kısa özet>`
  - Küçük harf kullan, 72 karakteri geçme, sona nokta koyma.
  - Gerekirse boş bir satırdan sonra değişikliğin *nedenini* açıklayan kısa bir gövde ekle.
- **Tipler (`type`):** `feat`, `fix`, `test`, `refactor`, `docs`, `chore`, `style`
- **Kapsamlar (`scope`):** `core`, `server`, `web`, `bruno`, `e2e`, `docker`, `docs`, `repo` *(tüm repoyu etkiliyorsa opsiyonel)*
- **Örnekler:**
  - `docs(repo): initialize project docs, agent rules, and contribution guide`
  - `feat(core): implement HLC with deterministic comparison`
  - `test(core): add convergence property tests for MVRegister`
  - `fix(server): deduplicate concurrent AI merge requests by dot set`
  - `chore(docker): add multi-stage Dockerfiles and compose.yaml`

## Geliştirme ve Test Kuralları (TDD)

- Tüm işlevsel değişiklikler **Red → Green → Refactor** döngüsüyle geliştirilir (hata düzeltmeleri önce hatayı yeniden üreten testle başlar).
- PR açmadan önce aşağıdaki kontrolleri çalıştır:
  - `pnpm typecheck`
  - `pnpm test`
  - HTTP uç noktalarına dokunan değişikliklerde `bruno/` dizininde `bru run -r --env local --bail`
  - Tam yığın doğrulaması için `docker compose up --build -d`
- `.env` dosyalarını, API anahtarlarını veya çalışma zamanı verilerini (`apps/server/data/`) asla commit etme.
- Mimari, arayüz ve ajan kuralları için [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DESIGN.md](docs/DESIGN.md) ve [AGENTS.md](AGENTS.md) dosyalarına bak.
