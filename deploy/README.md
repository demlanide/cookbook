# Running the Dinner Shelf server on Hetzner

> **How it deploys now.** The server runs under Dokploy (project **dinnershelf**, compose service
> `dinnershelf`, http://2.29.100.23:3000). Every push to **dev** that touches `apps/server`, `apps/web`,
> `packages`, `deploy` or the root `package.json`/`pnpm-lock.yaml` rebuilds and restarts it; app-only
> commits don't. Settings that used to be in `deploy/.env` live in the service's **Environment** tab.
> The database stays in the `dinnershelf_dinnershelf-data` volume. The steps below are for a fresh server.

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

## 4. Email

Everything goes through **Amazon SES** in **US East (Ohio) `us-east-2`** (`AWS_REGION`), account 294699500953:

- **Sending**: sign-in codes and creator-request emails from `hello@`; replies from the admin inbox from the
  address they were written to. Without AWS keys the server prints sign-in codes to its log instead.
- **Receiving**: mail to the addresses the legal pages name — `support@`, `privacy@`, `creators@`, `dmca@`,
  `legal@`, `hello@` — lands in the admin's **Inbox** (Owner and Support). SES stores each message in S3; the
  server takes it from there every minute and deletes it from S3.

What's set up in AWS (redo only for a new account):

- SES identity `dinnershelf.com` with Easy DKIM (RSA 2048). The account has production access.
- S3 bucket `dinnershelf-inbound-mail-294699500953`: private, only SES may write to `inbound/`, objects expire
  after 30 days (a safety net; the server deletes them as it takes them).
- Receipt rule set `dinnershelf` (active): one rule per address, spam/virus scan on, storing to
  `inbound/<mailbox>/` — so the server knows the mailbox even when we were only Bcc'd.
- IAM user `dinnershelf-ses` (the server's key) with this inline policy:

  ```json
  {
    "Version": "2012-10-17",
    "Statement": [
      {
        "Effect": "Allow",
        "Action": "ses:SendEmail",
        "Resource": "*",
        "Condition": { "StringEquals": { "ses:FromAddress": [
          "hello@dinnershelf.com", "support@dinnershelf.com", "privacy@dinnershelf.com",
          "legal@dinnershelf.com", "creators@dinnershelf.com", "dmca@dinnershelf.com"
        ] } }
      },
      { "Effect": "Allow", "Action": ["ses:GetAccount", "ses:GetEmailIdentity"], "Resource": "*" },
      { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::dinnershelf-inbound-mail-294699500953",
        "Condition": { "StringLike": { "s3:prefix": "inbound/*" } } },
      { "Effect": "Allow", "Action": ["s3:GetObject", "s3:DeleteObject"],
        "Resource": "arn:aws:s3:::dinnershelf-inbound-mail-294699500953/inbound/*" }
    ]
  }
  ```

DNS at Namecheap (Advanced DNS; Namecheap adds `.dinnershelf.com` to every host itself):

| Type  | Host                      | Value                                         |
| ----- | ------------------------- | --------------------------------------------- |
| CNAME | `<token>._domainkey` (×3) | `<token>.dkim.amazonses.com` (tokens from SES) |
| TXT   | `_dmarc`                  | `v=DMARC1; p=none;`                           |
| TXT   | `@`                       | `v=spf1 include:amazonses.com ~all`           |
| MX    | `@` (priority 10)         | `inbound-smtp.us-east-2.amazonaws.com`        |

Mail Settings is **Custom MX** (not Namecheap's Email Forwarding, which would take the MX record).

On the server, in `.env`: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (the `dinnershelf-ses` key),
`AWS_REGION=us-east-2`, `DS_INBOUND_BUCKET=dinnershelf-inbound-mail-294699500953`, and `DS_ADMIN_EMAIL` (new
creator requests are announced there). Restart, then check, sending a test code to yourself:

```sh
docker compose -f docker-compose.dokploy.yml -p dinnershelf up -d
docker compose -f docker-compose.dokploy.yml -p dinnershelf exec server node --import tsx scripts/ses-check.ts you@gmail.com
```

Locally the same check is `pnpm --filter @dinnershelf/server ses:check you@gmail.com`. Then write to
`support@dinnershelf.com` from any address: it shows up in Admin › Inbox within a minute (or press
“Check for new mail”). Received mail and attachments are kept in the data volume under `mail/`.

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
