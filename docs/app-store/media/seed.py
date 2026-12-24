#!/usr/bin/env python3
"""Fills a simulator's Dinner Shelf with the demo kitchen for store pictures, in one language.

  seed.py <simulator udid> <language>

Only for a simulator made for this: everything in the app there is replaced. The words are in
strings/<language>.json (English text -> translation); English needs none.
"""
import datetime as dt, json, pathlib, shutil, sqlite3, subprocess, sys

HERE = pathlib.Path(__file__).parent
PHOTOS = HERE / '../../../apps/web/public/img'
udid, lang = sys.argv[1:3]
words = {} if lang == 'en' else json.loads((HERE / f'strings/{lang}.json').read_text())['app']
missing = set()


def t(s):
    if lang != 'en' and s not in words:
        missing.add(s)
    return words.get(s, s)


# name, metric amount and unit, US amount and unit
def ing(name, q=None, u='', uq=None, uu=None):
    if lang == 'en' and uu is not None:
        q, u = uq, uu
    out = {'name': t(name), 'quantity': q, 'unit': t(u) if u else ''}
    if lang != 'en':
        out['en'] = name
    return out


def step(text, secs=None, label=None):
    return {'text': t(text), 'timerSeconds': secs, 'timerLabel': t(label) if label else None}


SOY, OIL = ing('Soy sauce', 2, 'tbsp'), ing('Olive oil', 1, 'tbsp')
# id: title, minutes, servings, (kcal, protein, carbs, fat), colour, cooked, ingredients, steps
RECIPES = {
    'salmon': ('Gochujang Tofu Rice Bowls', 25, 2, (540, 28, 58, 20), '#C98F6B', 3, [
        ing('Firm tofu', 400, 'g', 14, 'oz'), ing('Gochujang', 2, 'tbsp'), ing('Honey', 1, 'tbsp'), SOY,
        ing('Jasmine rice', 180, 'g', 1, 'cup'), ing('Eggs', 2), ing('Edamame', 150, 'g', 1, 'cup'),
        ing('Sweet corn', 150, 'g', 1, 'cup'), ing('Cherry tomatoes', 150, 'g', 1, 'cup'), ing('Cucumber', 1),
        ing('Red cabbage', 100, 'g', 1, 'cup')], [
        step('Rinse the rice and put it on to cook.', 900, 'Rice'),
        step('Stir the gochujang, honey and soy sauce together. Toss the tofu in half of it.'),
        step('Bake the tofu until crisp, then brush on the rest of the glaze.', 1200, 'Tofu'),
        step('Soft-boil the eggs and slice the vegetables.', 390, 'Eggs'),
        step('Fill the bowls with rice, tofu, eggs and vegetables.')]),
    'beef': ('Creamy Beef Tagliatelle', 30, 2, (620, 38, 56, 26), '#B7A27C', 2, [
        ing('Tagliatelle', 200, 'g', 7, 'oz'), ing('Beef sirloin', 300, 'g', 10, 'oz'), ing('Heavy cream', 150, 'ml', 0.67, 'cup'),
        ing('Sun-dried tomatoes', 60, 'g', 0.5, 'cup'), ing('Baby spinach', 100, 'g', 3, 'cup'), OIL], []),
    'buddha': ('Chickpea & Avocado Bowl', 20, 2, (480, 17, 52, 23), '#8E9A7E', 1, [
        ing('Chickpeas', 240, 'g', 1, 'can'), ing('Avocado', 1), ing('Sweet potato', 1), ing('Cherry tomatoes', 200, 'g', 1, 'cup'),
        ing('Red cabbage', 100, 'g', 1, 'cup'), ing('Lettuce', 1), OIL], []),
    'cake': ('Raspberry Cream Cake', 70, 8, (390, 6, 44, 21), '#C9A08C', 0, [
        ing('Raspberries', 300, 'g', 2, 'cup'), ing('Heavy cream', 400, 'ml', 1.75, 'cup'), ing('Eggs', 4)], []),
    'eggs': ('Egg & Avocado Toast', 10, 1, (360, 18, 27, 20), '#8E9A7E', 6, [
        ing('Eggs', 2), ing('Avocado', 0.5), ing('Sourdough bread', 2), ing('Baby spinach', 30, 'g', 1, 'cup')], []),
    'pancakes': ('Fluffy Banana Pancakes', 20, 2, (410, 13, 62, 12), '#B7A27C', 4, [
        ing('Bananas', 2), ing('Eggs', 2), ing('Milk', 200, 'ml', 0.75, 'cup'), ing('Oat flour', 150, 'g', 1.5, 'cup'),
        ing('Maple syrup', 2, 'tbsp')], []),
    'penne': ('Creamy Tomato Penne', 25, 2, (540, 19, 78, 17), '#C98F6B', 5, [
        ing('Penne', 200, 'g', 7, 'oz'), ing('Canned tomatoes', 400, 'g', 1, 'can'), ing('Parmesan', 50, 'g', 0.5, 'cup'),
        ing('Basil', 1), OIL], []),
    'quinoa': ('Quinoa & Green Bean Bowl', 25, 2, (430, 16, 58, 15), '#8E9A7E', 0, [
        ing('Quinoa', 150, 'g', 0.75, 'cup'), ing('Green beans', 200, 'g', 7, 'oz'), ing('Cherry tomatoes', 200, 'g', 1, 'cup'), OIL], []),
    'ramen': ('Shrimp Miso Ramen', 30, 2, (510, 32, 61, 15), '#B7A27C', 2, [
        ing('Shrimp', 250, 'g', 9, 'oz'), ing('Ramen noodles', 180, 'g', 6, 'oz'), ing('Miso paste', 2, 'tbsp'), ing('Eggs', 2),
        ing('Snow peas', 100, 'g', 1, 'cup'), SOY], []),
    'soup': ('Roasted Pumpkin Soup', 40, 4, (260, 6, 33, 12), '#C98F6B', 1, [
        ing('Pumpkin', 1000, 'g', 2, 'lb'), ing('Onion', 1), ing('Carrots', 3), ing('Heavy cream', 100, 'ml', 0.5, 'cup'),
        ing('Pumpkin seeds', 2, 'tbsp')], []),
    'table': ('Soft Eggs & Greens Plate', 15, 1, (390, 18, 24, 25), '#8E9A7E', 1, [
        ing('Eggs', 2), ing('Kale', 100, 'g', 2, 'cup'), ing('Avocado', 0.5), ing('Radishes', 4)], []),
}
ORDER = ['salmon', 'penne', 'ramen', 'buddha', 'pancakes', 'beef', 'soup', 'quinoa', 'eggs', 'cake', 'table']
COLLECTIONS = [('Weeknight', '#C98F6B', ['salmon', 'penne', 'ramen', 'beef']), ('Favorites', '#8E9A7E', ORDER),
               ('Breakfasts', '#B7A27C', ['pancakes', 'eggs', 'table']), ('Desserts', '#C9A08C', ['cake'])]
# From Monday to today; the days after it are left for "Plan my week" to fill.
WEEK = [('eggs', 'soup', 'penne'), ('table', 'quinoa', 'ramen'), ('pancakes', 'buddha', 'salmon'), ('eggs', 'soup', 'beef'),
        ('table', 'buddha', 'penne'), ('pancakes', 'quinoa', 'ramen'), ('pancakes', 'soup', 'beef')]
# Today's quick add: name, portion, kcal, protein, carbs, fat
SNACK = ('Soft eggs with greens', [('Soft-boiled eggs', '2', 156, 13, 1, 11), ('Kale salad', '80 g', 70, 3, 5, 4),
                                   ('Watermelon radish', '40 g', 8, 0, 2, 0), ('Olive oil', '5 ml', 40, 0, 0, 5)])
# Where each recipe came from; the rest are from websites.
FROM = {'salmon': 'tiktok', 'penne': 'instagram', 'ramen': 'tiktok', 'buddha': 'instagram', 'pancakes': 'youtube'}
CHECKED = ['cherry tomato', 'cucumber', 'egg', 'avocado']

run = lambda *a: subprocess.run(['xcrun', 'simctl', *a], capture_output=True, text=True).stdout.strip()
data = pathlib.Path(run('get_app_container', udid, 'com.dinnershelf.app', 'data'))
run('terminate', udid, 'com.dinnershelf.app')
images = data / 'Documents/recipe-images'
images.mkdir(exist_ok=True)
db = sqlite3.connect(data / 'Documents/SQLite/dinnershelf.db')
now = dt.datetime.now(dt.timezone.utc)
iso = lambda d: d.strftime('%Y-%m-%dT%H:%M:%S.000Z')
today = dt.date.today()
monday = today - dt.timedelta(days=today.weekday())
with db:
    db.execute('UPDATE sync_state SET applying = 1')  # nothing here is to be synced
    for table in ('grocery_marks', 'grocery_items', 'grocery_sources', 'meal_entries', 'cook_log', 'recipe_collections',
                  'collections', 'recipes', 'settings'):
        db.execute(f'DELETE FROM {table}')
    for i, rid in enumerate(ORDER):
        title, mins, serves, (kcal, p, c, f), tone, cooked, ings, steps = RECIPES[rid]
        shutil.copy(PHOTOS / f'{rid}.jpg', images / f'{rid}.jpg')
        at = iso(now - dt.timedelta(hours=5 * i + 1))
        db.execute('INSERT INTO recipes (id,title,source_platform,source_url,source_author,total_minutes,servings,ingredients,steps,'
                   'nutrition,tone,image_uri,cooked_count,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                   (rid, t(title), FROM.get(rid, 'website'), f'https://dinnershelf.com/{rid}', 'Dinner Shelf', mins, serves, json.dumps(ings),
                    json.dumps(steps or [step('Fill the bowls with rice, tofu, eggs and vegetables.')]),
                    json.dumps({'kcal': kcal, 'protein': p, 'carbs': c, 'fat': f, 'fiber': None, 'sodium': None}), tone,
                    f'file:///x/recipe-images/{rid}.jpg', cooked, at, at))
    for i, (name, tone, ids) in enumerate(COLLECTIONS):
        db.execute('INSERT INTO collections VALUES (?,?,?,0,?)', (f'c{i}', t(name), tone, iso(now - dt.timedelta(days=9 - i))))
        for r in ids:
            db.execute('INSERT INTO recipe_collections VALUES (?,?,?)', (r, f'c{i}', iso(now)))
    for d, meals in enumerate(WEEK):
        day = monday + dt.timedelta(days=d)
        if day > today:
            break
        for slot, rid in zip(('breakfast', 'lunch', 'dinner'), meals):
            title, _, serves, (kcal, p, c, f), *_rest = RECIPES[rid]
            eaten = day < today or (day == today and slot != 'dinner')
            mid = f'{day}-{slot}'
            db.execute('INSERT INTO meal_entries (id,day,slot,recipe_id,title,servings,kcal,protein,carbs,fat,logged_at,created_at)'
                       ' VALUES (?,?,?,?,?,1,?,?,?,?,?,?)',
                       (mid, str(day), slot, rid, t(title), kcal, p, c, f, iso(now) if eaten else None, iso(now)))
    items = [{'name': t(n), 'portion': ' '.join(t(w) if w in ('g', 'ml') else w for w in q.split()), 'kcal': k, 'protein': p, 'carbs': c, 'fat': f} for n, q, k, p, c, f in SNACK[1]]
    total = [sum(i[x] for i in items) for x in ('kcal', 'protein', 'carbs', 'fat')]
    db.execute('INSERT INTO meal_entries (id,day,slot,title,servings,kcal,protein,carbs,fat,logged_at,created_at,items)'
               " VALUES ('snack',?,'snack',?,1,?,?,?,?,?,?,?)", (str(today), t(SNACK[0]), *total, iso(now), iso(now), json.dumps(items)))
    for rid in ('salmon', 'penne', 'ramen', 'soup', 'pancakes'):
        db.execute('INSERT INTO grocery_sources VALUES (?,?,NULL,?,?,?,?,?)',
                   (f'g-{rid}', rid, t(RECIPES[rid][0]), json.dumps(RECIPES[rid][6]), RECIPES[rid][2], RECIPES[rid][2],
                    iso(now - dt.timedelta(hours=2))))
    for key in CHECKED:
        db.execute('INSERT INTO grocery_marks VALUES (?,?,?)', (key, 'checked', iso(now)))
    for k, v in {'onboarded': True, 'tracking': True, 'kcalGoal': 2100, 'trackWater': True, 'waterGoal': 8, 'water': {str(today): 5},
                 'healthConsentAt': iso(now), 'planSlots': ['breakfast', 'lunch', 'dinner'], 'shareImports': False,
                 'units': 'us' if lang == 'en' else 'metric'}.items():
        db.execute('INSERT INTO settings VALUES (?,?)', (k, json.dumps(v)))
    db.execute('DELETE FROM sync_outbox')
    db.execute('UPDATE sync_state SET applying = 0')
db.close()
if missing:
    print('no translation:', *sorted(missing), sep='\n  ')
    sys.exit(1)
