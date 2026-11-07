# App Review: Notes for Review

Paste the text between the lines into App Store Connect › App Review Information › Notes.
Replace `<6-digit code>` with the value of `DS_REVIEW_CODE` on the server.

---

Dinner Shelf saves recipes from anywhere (TikTok, Instagram, YouTube, recipe sites, screenshots, cookbook pages) into a clean, cookable format, then helps you cook them step by step, plan the week's meals with calories, and shop with a grocery list.

SIGNING IN (optional)
Signing in is optional. On the first screen, "Not now, keep recipes on this iPhone" uses the whole app without an account. An account only backs up and syncs recipes.
Demo account with Premium:
- Profile › Sign in › Continue with email
- Email: review@dinnershelf.com
- Code: <6-digit code> (no email is sent to this address; enter the code directly)

FREE PLAN AND PREMIUM
Everything that doesn't use AI is free: library, collections, cook mode, meal planner, groceries, Discover, typing a recipe or calories yourself. AI features share 10 free uses a month: importing a recipe from a link/screenshot/photo, logging food from a photo or text, estimating a recipe's nutrition, and ingredient swaps. Premium makes AI unlimited. The demo account already has Premium.

PAYMENTS
Premium ($39.99/year with a 7-day free trial, or $8.99/month) is sold through an external link to Stripe Checkout, as permitted in the United States storefront following the 2025 US court ruling. The app is available in the United States only. Subscribers cancel in the app: Profile › Cancel subscription (opens Stripe's customer portal). Restore: sign in with the account that subscribed. Account deletion: Profile › Delete account.

AI AND PRIVACY
Recipe reading and nutrition estimates use Anthropic's Claude API. Before anything is sent for the first time, the app explains this and asks for permission; nothing is sent without it, and manual entry always works without AI. Anthropic does not train on this data.

DISCOVER
Discover shows recipes that people saved from public posts and recipe sites. Every recipe is credited to its creator with a link to the original post. Creators can claim a recipe, fix the credit, or have it removed ("Is this your recipe?" on any Discover recipe). Anyone can report a recipe (Report in the ⋯ menu) or hide a creator. Reports are reviewed within 24 hours, and removed recipes cannot be imported again.

THINGS TO TRY
1. Library › + › Paste a link, e.g. https://www.allrecipes.com/recipe/24074/alysias-basic-meat-lasagna/ — the recipe is read and saved.
2. In Safari, open any recipe page, tap Share › Dinner Shelf — the recipe is saved without leaving Safari.
3. Open a recipe › Start cooking — step-by-step cook mode with timers.
4. Meals › plan the week from a collection, then Groceries for the shopping list.
5. Meals › Quick add › describe a meal or take a photo to log calories.
6. Discover › open a recipe › Save, or ⋯ › Report.

Contact: <name>, <phone>, hello@dinnershelf.com

---

## App Store Connect fields

- **Support URL:** https://dinnershelf.com
- **Marketing URL:** https://dinnershelf.com
- **Privacy Policy URL:** https://dinnershelf.com/privacy
- **Terms (EULA), in the description or as a custom EULA:** https://dinnershelf.com/terms
- **App Review contact:** first and last name, phone number, email (hello@dinnershelf.com)
- **Sign-in required:** yes, demo account above (email review@dinnershelf.com, code `<6-digit code>`)
- **Availability:** United States only (external purchase link)

Before submitting, set `DS_REVIEW_EMAIL=review@dinnershelf.com` and a 6-digit `DS_REVIEW_CODE` in the server's `.env`, restart the server, and sign in once on a phone to check.
