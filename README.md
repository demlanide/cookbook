# Dinner Shelf

An iPhone app for saving recipes from TikTok, Instagram, YouTube and recipe sites: library and collections, cook mode, meal plan with calories, groceries and Discover.

Design: the "Recipe Saver iPhone App" canvas on claude.ai.

## Layout

| Path | What |
| --- | --- |
| `apps/mobile` | Expo (SDK 58) app, Expo Router, recipes stored on the phone in SQLite |
| `apps/server` | Node + Hono API: AI import, accounts, sync, Discover |
| `packages/shared` | Recipe model (zod) and helpers shared by both, such as serving scaling |

## Server setup (once)

The server reads posts with yt-dlp, transcribes videos with whisper.cpp and structures recipes with Claude Haiku 5.5.

```sh
brew install yt-dlp whisper-cpp ffmpeg
mkdir -p apps/server/models
curl -L -o apps/server/models/ggml-base.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin
cp apps/server/.env.example apps/server/.env   # then add ANTHROPIC_API_KEY
```

How a link is read, cheapest first:

1. Websites: the schema.org recipe in the page.
2. TikTok, Instagram, YouTube: the caption (yt-dlp, no download).
3. A link to the creator's site in the caption.
4. The video: speech through Whisper plus 8 frames for on-screen text.

## Run

```sh
pnpm install

# iPhone simulator: a development build (Xcode 26.4+), first run takes a few minutes.
# Expo Go is not enough: Share → Dinner Shelf and the Lock Screen timer are native.
cd apps/mobile && npx expo run:ios

# API on http://localhost:8787
pnpm server

pnpm test        # unit tests
pnpm typecheck   # all packages
```

In development, a fresh install fills the library with sample recipes (see `apps/mobile/src/db/seed.ts`). To start over, delete the app from the simulator.

## Accounts and Discover

- **Sign-in**: Sign in with Apple, or a 6-digit code by email. Emails go through Amazon SES; without `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` the code is printed in the server log. On a real iPhone, Sign in with Apple needs a paid Apple Developer membership.
- **Data**: the server keeps accounts, Discover and synced libraries in SQLite at `apps/server/data/dinnershelf.db`, and synced photos in `apps/server/data/files/` (neither committed).
- **Sync**: on the phone, triggers note every change in `sync_outbox`; a sync pushes those and pulls what's newer. When the same thing changed on two devices, the later edit wins. Signing in merges the phone's library into the account; signing out keeps the recipes on the phone.
- **Discover** only shows recipes people saved from public links. The server keeps what it read itself, credits the creator and links to the original post. Saving from a link publishes it anonymously; people can turn that off in Profile.
- **Creators** ask to remove, fix the credit or claim from "Is this your recipe?". You confirm it is them by DM with the code from the request, then apply it. Set `DS_ADMIN_TOKEN` in `apps/server/.env` (and `DS_ADMIN_EMAIL` to get an email per request):

```sh
T=your-admin-token
curl -H "Authorization: Bearer $T" localhost:8787/admin/creator-requests
curl -H "Authorization: Bearer $T" -H 'content-type: application/json' \
  -d '{"approve":true}' localhost:8787/admin/creator-requests/<id>
```

- **The Edit**: create one from Discover recipe ids (`GET /admin/discover` lists them):

```sh
curl -H "Authorization: Bearer $T" -H 'content-type: application/json' \
  -d '{"title":"Cozy soups, under 500 kcal","blurb":"…","recipeIds":["…","…"]}' localhost:8787/admin/edits
```


## Premium (Stripe)

Free: 10 imports a month (links, screenshots, cookbook photos), counted on the server per account, or per phone when signed out. Typing a recipe in never counts. Premium ($39.99 a year, 7 days free once per account) removes the limit; everything else is free.

Payment is Stripe Checkout on the web, opened from the app. That is allowed in the US App Store only, so the app ships in the US first.

1. In Stripe: a product "Dinner Shelf Premium" with a yearly price of $39.99. Turn on the customer portal (Settings › Billing › Customer portal) so people can cancel.
2. A webhook to `https://<server>/billing/webhook` for `checkout.session.completed` and `customer.subscription.created/updated/deleted`.
3. In `apps/server/.env`: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`, `DS_PUBLIC_URL`.

Locally, `stripe listen --forward-to localhost:8787/billing/webhook` prints a webhook secret to use.

## Deploy

- Server: Docker + Caddy on a Hetzner VPS, step by step in [`deploy/README.md`](deploy/README.md).
- App: EAS Build. `eas.json` points production builds at `https://api.dinnershelf.com`.

```sh
cd apps/mobile
npx eas-cli@latest login
npx eas-cli@latest build -p ios --profile production    # asks for the Apple account once
npx eas-cli@latest submit -p ios --latest               # uploads to App Store Connect → TestFlight
```

## Build plan

1. Foundation: monorepo, design tokens, Library and Recipe on local SQLite, server skeleton. **Done.**
2. Import by link through the server (Claude reads the post), review, duplicate, error and limit screens, Share → Dinner Shelf. **Done: link import verified live; Share → Dinner Shelf extension builds and installs.**
3. Screenshots, cookbook scan, typing a recipe in, editing. **Done.**
4. Cook mode with timers, including on the Lock Screen. **Done: notifications when a timer ends and a Live Activity on the Lock Screen.**
5. Meals and calories, groceries, onboarding. **Done: week plan with the calorie ring, quick add, plan from a collection, a merged grocery list by aisle, diet and allergy warnings, Profile.**
6. Accounts (Apple, email), sync, Discover with creator credit and the claim/remove flow. **Done: sign-in, Discover, creator requests, and library sync across devices (later edit wins, photos included).**
7. Paywall, polish, TestFlight. Also: swapping an allergen, metric/US units. **Done: free import limit, Stripe Premium, allergen swap, units, the Dinner Shelf name and icon, server deployment files (see `deploy/README.md`). Left: deploy to Hetzner, TestFlight.**
