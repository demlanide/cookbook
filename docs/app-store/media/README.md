# Store pictures and App Preview for iPhone Duo

Ten pictures (2853 × 2007) and one video (1920 × 886) per language, in `../duo/<language>/`.

1. A simulator of its own (iPhone Duo) with the app installed, status bar set to 9:41, Metro running.
2. `git apply docs/app-store/media/demo.patch`: the app can show itself around. Never commit it; `git apply -R` after filming.
3. `seed.py <udid> <language>`, then `open.sh <udid> <language> <locale>`.
4. `capture.sh` for the stills: phone open (display 3) `library recipe cook plan groceries meals have`, folded (display 1)
   `c-recipe c-quick c-groceries`. `film.sh` for the recording, phone open.
5. `render.sh <captures> <language>…` makes the pictures, `VIDEO=1 render.sh …` the video, both on the Mac mini.

The words are in `strings/<language>.json`: `shots` are the headlines (*italic half*) and the lines under them, `app` the
demo recipes.
