# App Review: Notes for Review

Paste the text between the lines into App Store Connect › App Review Information › Notes.
Replace `<6-digit code>` with `DS_REVIEW_CODE` from the server, and `<model>`, `<version>`, `<video link>` with the recording details.

---

Thank you for the review. Answers to each point:

1. SCREEN RECORDING
Recorded on iPhone 15 Pro Max, iOS 26.7.2: <video link>
It starts at launch and shows: creating an account and signing in by email (the demo account), Discover and an Edit, reporting a recipe and "Hide recipes from <creator>", saving from Discover, importing a recipe from a link (with the AI consent screen), cook mode with a timer, the meal planner and groceries, Premium (Manage subscription opens Stripe's customer portal; the paywall), Delete account, and signing in again.

2. PURPOSE AND AUDIENCE
Dinner Shelf is for home cooks who find recipes on TikTok, Instagram, YouTube and recipe sites and lose them in screenshots and bookmarks. It turns a link, screenshot or cookbook photo into a clean recipe (ingredients and steps, no ads), then helps cook it step by step with timers, plan the week's meals with calorie estimates, and shop with one combined grocery list.

3. SETUP AND ACCESS
Signing in is optional: "Not now, keep recipes on this iPhone" on the first screen opens the whole app. An account only backs up and syncs recipes.
Demo account, Premium already active:
- Profile › Sign in › Continue with email
- Email: review@dinnershelf.com
- Code: <6-digit code> (fixed code, no email is sent)
No sample files are needed. Things to try:
a. Library › paste https://natashaskitchen.com/soft-dinner-rolls-recipe/ › Import
b. Safari › any recipe page › Share › Dinner Shelf
c. Open a recipe › Start cooking
d. Meals › add a recipe to a day › Groceries
e. Meals › Quick add › describe a meal to log calories
f. Discover › open a recipe › scroll to Credit › Report (the same sheet has "Hide recipes from <creator>")
g. Profile › Delete account
Free and paid: everything without AI is free. AI features (importing, logging food from a photo or text, nutrition estimates, ingredient swaps) share 10 free uses a month. Premium ($39.99/year with a 7-day trial, or $8.99/month) makes them unlimited. It is sold through an external link to Stripe Checkout, as allowed on the United States storefront. Cancel: Profile › Cancel subscription (Stripe customer portal). Restore: sign in with the account that subscribed.

4. EXTERNAL SERVICES
- Anthropic Claude API: reads recipes from pages, captions, transcripts and photos, and estimates nutrition. The app asks for permission before anything is first sent; Anthropic does not train on this data.
- Stripe: Premium checkout and subscription management.
- Sign in with Apple: sign-in.
- Amazon SES: emails sign-in codes.
- Our own server (api.dinnershelf.com): accounts, sync and Discover. It also downloads the public post a user imports and transcribes its audio itself (yt-dlp, whisper.cpp), without a third-party service.

5. REGIONAL DIFFERENCES
The app is offered only on the United States storefront, because Premium uses an external purchase link allowed there. Features and content are the same for every user.

6. REGULATION AND THIRD-PARTY MATERIAL
Not a regulated industry and not a medical device: calories and macros are labelled as estimates. Users save recipes for personal use, like bookmarks. Discover shows recipes from public posts and recipe sites, saved by users or picked by our editors, each credited to its creator with a link to the original. Creators can claim a recipe, fix the credit or have it removed ("Is this your recipe?" on every Discover recipe). Anyone can report a recipe or hide a creator; reports are reviewed within 24 hours, and removed recipes cannot be imported again.

Contact: hello@dinnershelf.com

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
