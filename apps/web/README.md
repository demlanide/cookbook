# dinnershelf.com

The landing page: plain static files in `public/`, served by Caddy on the bare domain (see `deploy/`).

`public/index.html` is generated from the design canvas, where the page is drawn twice (desktop and
phone, `Landing.dc.html` and `LandingMobile.dc.html`, each holding every section). To regenerate after the
design changes, download those two files from the canvas and run:

```sh
node from-design/render.mjs Landing.dc.html LandingMobile.dc.html public/index.html
```

`from-design/shell.html` holds the `<head>`, the responsive rules (desktop vs phone header, first screen
and photo strip below 641px) and the small script for the rotating sources, week planner, food log card
and phone menu. New images from the canvas go in `public/img/` and need an entry in `render.mjs`'s `IMG`.

## Legal pages

`/terms`, `/privacy`, `/health-data`, `/creators`, `/cookies` and `/delete-account` are static pages
built from `legal/<slug>.html` (each document's body, copied word for word from the legal docs) by:

```sh
node from-design/legal.mjs
```

It writes `public/<slug>/index.html` in the site's style. Parts of the drafts still to fill in are
wrapped in `<mark class="todo">`, which shows them highlighted on the page.

## Guides, sitemap and the other SEO files

`render.mjs` passes the drawn page through `from-design/landing.mjs`, which leaves one h1 and single copies of sections that differ only in a picture, adds the copy the canvas does not have (Android in testing, the FAQ questions people search for, links to the guides), sizes the images and writes the structured data. The shared parts (store buttons, structured data, the guide and legal lists) are in `from-design/site.mjs`.

The guide pages (`/digital-recipe-book-app/`, `/recipe-calorie-calculator/` and the rest of `GUIDES` in `site.mjs`) are built from the copy in `from-design/guides.mjs`, and the calculator's ingredients are in `from-design/ingredients.mjs`. Run this after `render.mjs` and `legal.mjs`, because it reuses the homepage footer and the legal pages' dates:

```sh
node from-design/pages.mjs
```

It writes `public/<slug>/index.html`, `public/404.html`, `public/sitemap.xml`, `public/robots.txt` and `public/llms.txt`. Change `UPDATED` in `guides.mjs` when the homepage or guide copy changes, so the sitemap's dates stay honest.

The share image `public/img/og.jpg` is a 1200x630 screenshot of `from-design/og.html`. `public/a9abceda776dc8f49c5fb7c6af00f8dd.txt` is the IndexNow key.
