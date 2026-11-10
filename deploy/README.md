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

## 4. Email

Two separate paths:

- **Sending** (sign-in codes, creator-request emails) goes through **Amazon SES**, from `hello@dinnershelf.com`.
  Without AWS keys the server prints sign-in codes to its log, so nobody outside can sign in.
- **Receiving** at the addresses the legal pages name (hello@, support@, privacy@, legal@, creators@, dmca@)
  is **Namecheap's email forwarding**: the domain's MX records already point there. SES doesn't receive anything.

### Sending: Amazon SES

All in region **US East (Ohio) `us-east-2`** (`AWS_REGION`); SES settings don't carry across regions.

1. SES › Identities › **Create identity** › Domain `dinnershelf.com`. Easy DKIM, RSA 2048, leave "Publish to Route 53"
   off and leave custom MAIL FROM off (with Namecheap forwarding the MX records can't be shared; DKIM alone passes DMARC).
2. Namecheap › Domain List › dinnershelf.com › **Advanced DNS** › add the three CNAME records SES shows.
   Namecheap adds the domain itself, so the host is only the part before `.dinnershelf.com`:
   `abc123._domainkey` → `abc123.dkim.amazonses.com`. Also add a TXT record, host `_dmarc`, value `v=DMARC1; p=none;`
   (Gmail and Yahoo want one). Leave the existing SPF record and the eforward MX records as they are.
   SES shows the domain as Verified within minutes to a few hours.
3. SES › Account dashboard › **Request production access**: mail type Transactional, website `https://dinnershelf.com`,
   use case along the lines of "One-time sign-in codes for our recipe app and replies to creator requests people send us.
   Only to people who typed their own address; no marketing. Bounces and complaints are watched in the SES console."
   Until it's granted (usually within a day) SES only delivers to addresses verified in SES.
4. IAM › Users › Create user `dinnershelf-ses` (no console access) with this inline policy, then
   Security credentials › Create access key (Application running outside AWS):

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": "ses:SendEmail",
         "Resource": "*",
         "Condition": { "StringEquals": { "ses:FromAddress": "hello@dinnershelf.com" } }
       },
       { "Effect": "Allow", "Action": ["ses:GetAccount", "ses:GetEmailIdentity"], "Resource": "*" }
     ]
   }
   ```

   (The second statement is read-only and only lets the check below show the account and domain status.)
5. In the server's `.env`: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION=us-east-2`, and `DS_ADMIN_EMAIL`
   (new creator requests are announced there). Restart, then check, sending a test code to yourself:

   ```sh
   docker compose -f docker-compose.dokploy.yml -p dinnershelf up -d
   docker compose -f docker-compose.dokploy.yml -p dinnershelf exec server node --import tsx scripts/ses-check.ts you@gmail.com
   ```

   Locally the same check is `pnpm --filter @dinnershelf/server ses:check you@gmail.com`.

### Receiving: Namecheap forwarding

Namecheap › Domain List › dinnershelf.com › **Redirect Email** (Mail Settings in Advanced DNS must stay on "Email
Forwarding") › add each alias with the inbox it goes to: `hello`, `support`, `privacy`, `legal`, `creators`, `dmca`.
Then send a message to each from another address and check it arrives.

Creator-request emails ask people to reply; their replies go to `creators@` (`DS_CREATORS_EMAIL`), and the
new-request alert to `DS_ADMIN_EMAIL` replies straight to the person who sent it.

To answer *as* support@ and the others from Gmail: SES › SMTP settings › **Create SMTP credentials**, then in Gmail ›
Settings › Accounts › Send mail as › add the address with server `email-smtp.us-east-2.amazonaws.com`, port 587, TLS,
and those SMTP credentials. Gmail's confirmation code reaches you through the forwarding. Needs production access first.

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
