# Running the Dinner Shelf server on Hetzner

One small VPS runs the API (Node, yt-dlp, ffmpeg, whisper.cpp, SQLite) behind Caddy, which gets HTTPS certificates by itself.

## 1. The server (once)

1. In Hetzner Cloud, create a server in **Helsinki** (the privacy policy names it): **Ubuntu 24.04**, type **CX22** (2 vCPU, 4 GB RAM) or larger, with your SSH key. Note its IPv4 address.
2. At your DNS provider, add **A records** for `api.dinnershelf.com`, `dinnershelf.com` and `www.dinnershelf.com` → that IPv4 address. The bare domain serves the landing page (`apps/web/public`, set by `DS_SITE_DOMAIN`, default `dinnershelf.com`); `www` redirects to it.
3. Log in and install Docker:

```sh
ssh root@<server-ip>
curl -fsSL https://get.docker.com | sh
adduser --disabled-password --gecos "" dinnershelf && usermod -aG docker dinnershelf
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

## 2. The code and settings

```sh
su - dinnershelf
git clone <your repo url> dinner-shelf && cd dinner-shelf/deploy
cp .env.example .env && nano .env      # fill in the keys
docker compose up -d --build           # first build takes ~10 minutes (whisper.cpp)
curl https://api.dinnershelf.com/health   # {"ok":true}
```

## 3. Stripe

In the Stripe dashboard (live mode once you're ready, test mode first):

- Product **Dinner Shelf Premium** with two prices: yearly **$39.99** (its id in `STRIPE_PRICE_ID`) and monthly **$8.99** (`STRIPE_PRICE_MONTHLY_ID`).
- Coupon for the landing page's welcome offer: **50% off, duration once**, applying to Premium; its id in `STRIPE_LANDING_COUPON_ID`.
- Webhook endpoint `https://api.dinnershelf.com/billing/webhook` with events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`; put its signing secret in `STRIPE_WEBHOOK_SECRET`.
- Settings › Billing › Customer portal: turn on cancelling.

## On a server that already runs Dokploy

Dokploy's Traefik owns ports 80/443 and issues the certificates, so use `docker-compose.dokploy.yml`
instead: no Caddy of our own, the containers join `dokploy-network` and Traefik routes
`api.` and `admin.dinnershelf.com` to the server and `dinnershelf.com` (and `www`) to the landing page.
Our current server (2.29.100.23) is set up this way, with the code in `/opt/dinnershelf`.

```sh
# From the Mac, in the repo: send the committed code and update
git archive --format=tar HEAD | ssh root@2.29.100.23 'tar -x -C /opt/dinnershelf'
ssh root@2.29.100.23 'cd /opt/dinnershelf/deploy && docker compose -f docker-compose.dokploy.yml -p dinnershelf up -d --build'
```

The settings are in `/opt/dinnershelf/deploy/.env` on the server.

## Updating

```sh
cd ~/dinner-shelf && git pull && cd deploy && docker compose up -d --build
```

yt-dlp updates itself each time the server starts. When TikTok or Instagram imports start failing, `docker compose restart server` usually fixes it.

## Backups

Everything lives in the `dinnershelf-data` volume (`/data/dinnershelf.db` and synced photos). A nightly copy:

```sh
docker compose exec server sh -c 'cd /data && tar czf - dinnershelf.db* files' > ~/backup-$(date +%F).tgz
```

Copy those off the server (for example to Hetzner Storage Box).

## Known limit

TikTok, Instagram and YouTube sometimes refuse downloads from data-centre addresses. Captions and recipe sites keep working; reading a video may fail more often than from a home connection. If that happens a lot, yt-dlp supports a residential proxy (`--proxy`), which we can add.
