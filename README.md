# Ladle

An iPhone app for saving recipes from TikTok, Instagram, YouTube and recipe sites: library and collections, cook mode, meal plan with calories, groceries and Discover.

Design: the "Recipe Saver iPhone App" canvas on claude.ai.

## Layout

| Path | What |
| --- | --- |
| `apps/mobile` | Expo (SDK 58) app, Expo Router, recipes stored on the phone in SQLite |
| `apps/server` | Node + Hono API: AI import, accounts, sync, Discover |
| `packages/shared` | Recipe model (zod) and helpers shared by both, such as serving scaling |

## Run

```sh
pnpm install

# iPhone simulator (first run builds the native app, a few minutes)
cd apps/mobile && npx expo run:ios

# API on http://localhost:8787
pnpm server

pnpm test        # unit tests
pnpm typecheck   # all packages
```

In development, a fresh install fills the library with sample recipes (see `apps/mobile/src/db/seed.ts`). To start over, delete the app from the simulator.

## Build plan

1. Foundation: monorepo, design tokens, Library and Recipe on local SQLite, server skeleton. **Done.**
2. Import by link through the server (Claude reads the post), review, duplicate, error and limit screens, Share → Ladle.
3. Screenshots, cookbook scan, typing a recipe in, editing.
4. Cook mode with timers, including on the Lock Screen.
5. Meals and calories, groceries, onboarding.
6. Accounts (Apple, email), sync, Discover with creator credit and the claim/remove flow.
7. Paywall, polish, TestFlight.
