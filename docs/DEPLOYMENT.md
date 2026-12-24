# Deployment VPS (Production)

Panduan deploy ApRouter ke satu VPS dengan **Docker Compose + Caddy (HTTPS)** dan
CI/CD GitHub Actions. Hermes cukup diarahkan ke endpoint OpenAI-compatible
`https://<domain>/v1` — tidak perlu di-install di VPS.

```
Internet
  │ HTTPS 443
  ▼
Caddy (host VPS, auto-TLS)  ──►  127.0.0.1:20128 (container aprouter)
   hanya /v1 dan /v1beta          └─ SQLite di volume aprouter-data

Dashboard  ──►  SSH tunnel: ssh -L 20128:127.0.0.1:20128 user@vps
```

## 1. Alur branch & CI/CD

| Branch | Peran |
| --- | --- |
| `development` | Branch kerja. Semua perubahan masuk ke sini dulu. |
| `master` | Branch produksi. Selalu bersih; hanya menerima merge yang sudah teruji. |

Workflow:

- **`.github/workflows/ci.yml`** — jalan di push ke `development` dan PR ke
  `development`/`master`: install, lint (non-blocking, ada baseline error lama),
  lalu `npm run build` (blocking).
- **`.github/workflows/deploy.yml`** — jalan di push ke `master` (dan manual
  `workflow_dispatch`):
  1. build image Docker dan push ke GHCR:
     `ghcr.io/agungdwipangestu/aprouter:<commit-sha>` + `:latest`
  2. SSH ke VPS, upload `docker-compose.prod.yml` ke `/opt/aprouter`, lalu
     `docker compose pull` + `up -d` dengan `IMAGE_TAG=<commit-sha>`
  3. health check `http://127.0.0.1:20128/api/health`
- **`.github/workflows/docker-publish.yml`** — workflow lama untuk rilis tag
  `v*` (tidak mengganggu deploy `master`).

## 2. Persiapan VPS (sekali saja)

Asumsi: Ubuntu/Debian, akses SSH sebagai user dengan sudo.

### 2.0 Cara cepat — script bootstrap

Dari VPS, clone repo lalu jalankan script (butuh akses root/sudo):

```bash
git clone https://github.com/AgungDwiPangestu/ApRouter.git /tmp/ApRouter
cd /tmp/ApRouter
git checkout development   # gunakan master setelah perubahan di-merge
sudo bash scripts/vps-bootstrap.sh router.domainkamu email@domainkamu
```

Script ini:

- install Docker Engine + Compose plugin dan Caddy (repo resmi),
- membuka firewall UFW hanya 22/80/443,
- membuat `/opt/aprouter/.env` dari template dengan **secret acak**
  (tidak menimpa `.env` yang sudah ada) dan `chmod 600`,
- memasang `docker-compose.prod.yml` + `Caddyfile` ke VPS,
- menulis `/etc/caddy/Caddyfile` untuk domainmu, validasi, lalu start Caddy,
- menambahkan user SSH ke grup `docker`,
- menampilkan `INITIAL_PASSWORD` yang di-generate (simpan!).

Setelah itu lanjut ke [2.6 Akses GHCR](#26-akses-ghcr-dari-vps) dan [3. GitHub Secrets](#3-github-secrets-sekali-saja).
Langkah manual di 2.1–2.5 tetap berlaku kalau mau setup sendiri.

### 2.1 Docker + Compose plugin

Ikuti panduan resmi Docker untuk distro kamu, atau:

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
newgrp docker
docker compose version
```

Pastikan user SSH bisa menjalankan `docker` tanpa sudo (workflow deploy
menjalankannya langsung).

### 2.2 Caddy (reverse proxy + TLS otomatis)

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
  | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
  | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
```

### 2.3 Firewall

Buka hanya SSH, HTTP, dan HTTPS (di firewall OS dan firewall panel VPS):

```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

Port `20128` **tidak** perlu dibuka — container hanya bind ke `127.0.0.1`.

### 2.4 Direktori aplikasi & `.env`

```bash
sudo mkdir -p /opt/aprouter
sudo chown "$USER":"$USER" /opt/aprouter
chmod 700 /opt/aprouter
```

Salin `.env.production.example` menjadi `/opt/aprouter/.env` lalu isi semua
placeholder. Generate secret dengan `openssl rand -hex 32`:

```bash
openssl rand -hex 32   # JWT_SECRET
openssl rand -hex 32   # API_KEY_SECRET
openssl rand -hex 32   # MACHINE_ID_SALT
```

Nilai penting:

- `INITIAL_PASSWORD` — password login dashboard; jangan biarkan default.
- `BASE_URL` dan `NEXT_PUBLIC_BASE_URL` — `https://router.domainkamu`.
- `AUTH_COOKIE_SECURE=false` kalau dashboard diakses lewat SSH tunnel
  (`http://localhost:20128`); lewat domain HTTPS cookie otomatis `Secure`
  karena Caddy mengirim `X-Forwarded-Proto: https`.

```bash
chmod 600 /opt/aprouter/.env
```

### 2.5 DNS & Caddy

1. Buat A record `router.domainkamu` → IP VPS (tambah AAAA jika ada IPv6).
2. Salin `Caddyfile` dari repo ke `/etc/caddy/Caddyfile`, ganti
   `router.example.com` dengan domainmu (dan email ACME).
3. Validasi & reload:

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
sudo journalctl -u caddy -f   # cek penerbitan sertifikat
```

Caddy hanya meneruskan `/v1`, `/v1/*`, `/v1beta`, `/v1beta/*` ke aplikasi;
path lain (dashboard, `/api/*`) dijawab `404`. Caddy juga menimpa
`X-Forwarded-For` dengan IP client asli (`{remote_host}`).

### 2.6 Akses GHCR dari VPS

Workflow deploy mem-push image ke GHCR. Pilih salah satu:

- **Public package** (paling simpel): GitHub → repo → Packages → package
  `aprouter` → Package settings → Change visibility → Public.
- **Private package**: buat GitHub PAT dengan scope `read:packages`, lalu di VPS:

  ```bash
  echo '<PAT>' | docker login ghcr.io -u <github-username> --password-stdin
  ```

## 3. GitHub Secrets (sekali saja)

Repo → Settings → Secrets and variables → Actions → **New repository secret**:

| Secret | Contoh | Keterangan |
| --- | --- | --- |
| `VPS_HOST` | `203.0.113.10` | IP atau hostname VPS |
| `VPS_USER` | `ubuntu` | User SSH (harus bisa `docker` tanpa sudo) |
| `VPS_SSH_KEY` | `-----BEGIN OPENSSH PRIVATE KEY-----...` | Private key SSH untuk deploy |
| `VPS_PORT` | `22` | Opsional, default `22` |

Buat key khusus deploy (di mesin lokal):

```bash
ssh-keygen -t ed25519 -C "github-actions-deploy" -f ~/.ssh/aprouter_deploy
# tambahkan isi aprouter_deploy.pub ke ~/.ssh/authorized_keys di VPS
# isi aprouter_deploy (private key) ke secret VPS_SSH_KEY
```

## 4. Deploy pertama

Setelah `development` siap, merge ke `master`. Workflow **Deploy to VPS** akan
otomatis:

1. build + push image `ghcr.io/agungdwipangestu/aprouter:<sha>` dan `:latest`;
2. salin `docker-compose.prod.yml` ke `/opt/aprouter/`;
3. pull image, jalankan container dengan `IMAGE_TAG=<sha>`;
4. health check.

Bisa juga dimicu manual: Actions → **Deploy to VPS** → Run workflow (pilih
branch `master`).

Cek di VPS:

```bash
cd /opt/aprouter
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f aprouter --tail=100
curl -fsS http://127.0.0.1:20128/api/health
```

## 5. Dashboard & membuat API key

Dashboard tidak diekspos ke internet. Buka lewat SSH tunnel dari laptop:

```bash
ssh -L 20128:127.0.0.1:20128 user@IP_VPS
# lalu buka http://localhost:20128 di browser lokal
```

Langkah di dashboard:

1. Login dengan `INITIAL_PASSWORD`.
2. Tambahkan kredensial provider upstream (API key / OAuth). Ini sumber
   "otak" model.
3. Opsional: buat **combo** untuk fallback antar model.
4. Buat **API key** di menu Endpoint/Keys — salin `sk-...`.
   `requireApiKey` aktif secara default; jangan dimatikan.
5. Jangan ganti `API_KEY_SECRET` / `MACHINE_ID_SALT` setelah key dibuat
   (key lama bisa invalid).

Tes dari luar (lewat domain):

```bash
curl -fsS https://router.domainkamu/v1/models \
  -H "Authorization: Bearer sk-..."
```

## 6. Konfigurasi Hermes

Di mesin tempat Hermes berjalan, isi `~/.hermes/config.yaml`:

```yaml
model:
  default: "provider/model"      # atau nama combo, ambil dari GET /v1/models
  provider: "custom"
  base_url: "https://router.domainkamu/v1"
  api_key: ${OPENAI_API_KEY}
```

Lalu di `~/.hermes/.env`:

```env
OPENAI_API_KEY=sk-...
```

Tes chat completion:

```bash
curl -fsS https://router.domainkamu/v1/chat/completions \
  -H "Authorization: Bearer sk-..." \
  -H "Content-Type: application/json" \
  -d '{"model":"provider/model","messages":[{"role":"user","content":"halo"}]}'
```

## 7. Operasional

### Update

Merge `development` → `master`. Workflow deploy berjalan otomatis.

### Rollback

Deploy ulang commit sebelumnya dengan tag SHA-nya (dari VPS):

```bash
cd /opt/aprouter
IMAGE_TAG=<sha-lama> docker compose -f docker-compose.prod.yml up -d
```

(`docker compose pull` hanya perlu kalau image SHA lama belum ada di VPS; image
`:latest` lokal juga tidak akan menimpa tag SHA.)

### Logs & restart

```bash
cd /opt/aprouter
docker compose -f docker-compose.prod.yml logs -f aprouter --tail=200
docker compose -f docker-compose.prod.yml restart aprouter
```

### Backup data

Semua state (SQLite, kredensial provider, API key) ada di volume
`aprouter-data` (`/app/data` di container, file DB di `db/data.sqlite`):

```bash
cd /opt/aprouter
docker run --rm -v aprouter-data:/data -v "$PWD":/backup alpine \
  tar czf "/backup/aprouter-data-$(date +%F).tar.gz" -C /data .
```

Simpan backup di tempat aman (berisi kredensial provider).

## 8. Checklist keamanan

- [ ] Semua secret di `.env` diganti random (`JWT_SECRET`, `API_KEY_SECRET`,
      `MACHINE_ID_SALT`), `INITIAL_PASSWORD` kuat.
- [ ] Port `20128` tidak terbuka di firewall; hanya 22/80/443.
- [ ] `docker-compose.prod.yml` bind `127.0.0.1:20128:20128`.
- [ ] Caddy hanya expose `/v1*` dan `/v1beta*`; dashboard lewat SSH tunnel.
- [ ] `requireApiKey` tetap aktif di dashboard.
- [ ] `.env` permission `600`, tidak pernah di-commit (`.env` ada di
      `.gitignore` dan `.dockerignore`).
- [ ] Backup volume `aprouter-data` terenkripsi/terlindungi.
- [ ] Update dependency/image rutin.

## 9. Catatan

- `.env.production.example` berisi placeholder — jangan menyimpan secret asli
  di repo.
- `REQUIRE_API_KEY` tidak dibaca kode; toggle yang dipakai adalah setting
  dashboard `requireApiKey`.
- CI belum menjalankan unit test karena suite repo punya fail yang memang
  expected; gate utama saat ini `npm run build`. Baseline test bisa ditambah
  nanti lewat `tests/__baseline__/verify-no-regression.mjs`.
- Workflow deploy default build `linux/amd64`. Kalau VPS ARM64, tambahkan
  `linux/arm64` di `platforms` pada `.github/workflows/deploy.yml`.
