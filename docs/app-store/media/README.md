# Store pictures and App Previews

Ten pictures (2853 × 2007) and one video (1920 × 886) per language, in `../duo/<language>/`.

1. A simulator of its own (iPhone Duo) with the app installed, status bar set to 9:41, Metro running.
2. `git apply docs/app-store/media/demo.patch`: the app can show itself around. Never commit it; `git apply -R` after filming.
3. `seed.py <udid> <language>`, then `open.sh <udid> <language> <locale>`.
4. `capture.sh` for the stills: phone open (display 3) `library recipe cook plan groceries meals have`, folded (display 1)
   `c-recipe c-quick c-groceries`. `film.sh` for the recording, phone open.
   All of a language at once: `shoot.sh <udid> open <captures> <language>…`, then fold the phone and `… folded …`.
   Look at the captures before rendering: a film under 5 MB is a still screen. Metro misses changes in `packages/shared`:
   restart it with `--clear` after one.
5. `render.sh <captures> <language>…` makes the pictures, `VIDEO=1 render.sh …` the video, both on the Mac mini.
6. `node frames.mjs <language>…` on the mini: ten moments of each video on a sheet, to see that the words fit.

Only the English videos are in git: the others (21 MB each) stay on the MacBook, in the same folders.

The words are in `strings/<language>.json`: `shots` are the headlines (*italic half*) and the lines under them, `app` the
demo recipes.

The video is motion design (`remotion/src/Motion.tsx`): its words are `motion` in `strings/<lang>.json`, its screens the same captures as the pictures plus two moments of the filmed tour.

## An ordinary iPhone

The same with `KIND=iphone render.sh …`: pictures 1206 × 2622 and a video 886 × 1920, in `../iphone/<language>/`
(`remotion/src/PhoneShot.tsx`, `PhoneMotion.tsx`). A simulator of an iPhone 18 Pro, display 0 for `capture.sh` and `film.sh`,
stills `library recipe penne quick meals cook plan groceries have`. `iphone` in the strings replaces the two headlines about folding.
All of it at once: `shoot.sh <udid> phone <captures> <language>…`.

`PLACE=1 KIND=iphone render.sh …` makes the product page header (`header.png`, 3840 × 1646, PNG only) and the search results
picture (`search.jpg`, 3840 × 2560) from the same captures (`remotion/src/Placement.tsx`). App Store Connect has a tab for the two.

The text of the product page is in `../<language>.txt`; `PROMO` is the promotional text.
