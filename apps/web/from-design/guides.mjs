// Copy for the guide pages that pages.mjs builds. Section bodies are HTML; FAQ answers are plain
// text, because the same string goes into the page and into its FAQPage data.

/** The sitemap's lastmod for the homepage and the guides: change it when their copy changes. */
export const UPDATED = '2026-12-13';

export const GUIDE_PAGES = [
  {
    slug: 'digital-recipe-book-app',
    key: 'digital_book',
    title: 'Digital Recipe Book App: Scan, Save, Cook | Dinner Shelf',
    description:
      'Turn cookbook pages, family recipe cards, screenshots and TikToks into one digital recipe book, with calories per serving and cook mode. Free on iPhone.',
    kicker: 'Digital recipe book app',
    h1: 'A digital recipe book for every recipe you own',
    lede: 'Cookbooks on the shelf, a recipe card in your grandmother’s handwriting, forty screenshots and a TikTok you watched twice. Dinner Shelf puts them in one digital cookbook on your iPhone, each written out as a clean recipe with calories per serving.',
    image: { src: 'cake.jpg', alt: 'A slice of raspberry layer cake, the kind of family recipe worth keeping in a digital recipe book' },
    related: ['recipe-organizer-app', 'save-tiktok-instagram-recipes', 'recipe-calorie-calculator'],
    sections: [
      [
        'Three ways in: scan it, import it or type it',
        `<p>Most digital recipe organizers are built for links. A real recipe box is messier than that, so Dinner Shelf takes recipes in three ways:</p>
<ul>
<li><b>Scan a cookbook page.</b> Point your camera at a printed recipe. Dinner Shelf reads the ingredients, amounts and steps and lays them out as a recipe you can edit.</li>
<li><b>Import a link or screenshots.</b> Share a TikTok, Instagram Reel, YouTube video or recipe site to the app, or combine up to 6 screenshots (the caption, the ingredient list, a comment with the steps) into one recipe. <a href="/save-tiktok-instagram-recipes/">How saving from social media works</a>.</li>
<li><b>Type a family recipe in.</b> For the card that only exists in one kitchen drawer. Typing is always free.</li>
</ul>
<p>Before anything is saved you see a review screen with the title, servings, ingredients and method, so you can fix a smudged amount or a step the scan misread.</p>`,
      ],
      [
        'How to make a digital recipe book in an afternoon',
        `<ol>
<li><b>Start with the recipes you cook most.</b> Ten favorites you actually make beat two hundred you might.</li>
<li><b>Make a few collections first,</b> like Weeknight, Baking and Family, so every recipe has somewhere to go.</li>
<li><b>Scan or type the paper recipes.</b> Add a note with who it came from and anything the card leaves out, like “Grandma used salted butter”.</li>
<li><b>Pull in saved videos and bookmarks next.</b> Share each one to Dinner Shelf, or paste the link.</li>
<li><b>Cook one recipe from the app this week.</b> <a href="/cook-mode-app/">Cook mode</a> shows one step at a time with timers, which is when a digital recipe book starts to beat the paper one.</li>
</ol>`,
      ],
      [
        'What every digital recipe card holds',
        `<p>Each recipe in your digital recipe box gets the same layout, wherever it came from: title, time, servings, ingredients with amounts, numbered steps, and estimated calories and macros per serving. Change the servings and the amounts scale with it. Recipes from social media keep the creator’s handle and a link to the original post, so the video is always one tap away.</p>
<p>Calories are worked out from the ingredients and amounts. They are estimates for everyday cooking, not medical advice. You can try the same math on any recipe with the <a href="/recipe-calorie-calculator/">recipe calorie calculator</a>.</p>`,
      ],
      [
        'Tips for scanning cookbook pages',
        `<ul>
<li><b>Lay the book flat in good light</b> and hold the phone straight above it, so there is no shadow across the ingredients.</li>
<li><b>Fill the frame with the recipe</b> and leave out the facing page.</li>
<li><b>Check the fractions on the review screen.</b> A ½ or ⅓ in small print is the easiest thing to misread.</li>
<li><b>For handwritten cards, type instead.</b> Write the amounts the way your family measures, then add a note with grams or cups if you know them.</li>
<li><b>Add the story.</b> A note like “Aunt Rose, every Christmas” is what turns a digital cookbook into a family one.</li>
</ul>`,
      ],
      [
        'What is free, and what is not',
        `<p>The app is free to download. Saved recipes, collections, cook mode, the week planner, grocery lists and Discover are all free. The free plan also includes 10 AI uses a month: each scan, link or screenshot import, and each calorie count for a recipe you typed, uses one. Typing the recipe itself never does. Premium makes AI unlimited for $8.99 a month or $39.99 a year, with a 7-day free trial.</p>
<p>Dinner Shelf is on iPhone now. The Android app is in testing on Google Play, and testers get their first month of Premium free.</p>`,
      ],
    ],
    faq: [
      ['What app can I use to scan my cookbooks?', 'Dinner Shelf scans printed cookbook pages with your iPhone camera and turns them into editable recipes with ingredients, steps and estimated calories per serving. You check the result on a review screen before it is saved. Each scan uses one of the free plan’s 10 AI uses a month.'],
      ['How do I make a digital recipe book?', 'Pick an app that takes recipes in every format you have, set up a few collections, then add your most-cooked recipes first: scan the printed ones, type the handwritten ones and share or paste the links. Add notes as you go, so the book holds what the original card leaves out.'],
      ['What are good digital recipe storage solutions?', 'A recipe app is the easiest, because it keeps every recipe in one format and lets you cook from your phone. Shared notes, cloud documents and photo albums work too, but they cannot scale servings, count calories or show one step at a time while you cook. Whatever you choose, keep everything in one place.'],
      ['Is there a free app where I can store my recipes?', 'Yes. Dinner Shelf is free to download and stores unlimited recipes on the free plan, with collections, cook mode and grocery lists included. Imports and scans use AI, and the free plan includes 10 AI uses a month. Typing a recipe in yourself is always free.'],
    ],
  },
  {
    slug: 'recipe-calorie-calculator',
    key: 'calculator',
    title: 'Recipe Calorie Calculator: Free, With Macros | Dinner Shelf',
    description:
      'Free recipe calorie calculator: add ingredients and servings to get calories, protein, carbs and fat per serving. Uses USDA figures for 200+ common ingredients.',
    kicker: 'Free recipe calorie calculator',
    h1: 'Recipe calorie calculator',
    lede: 'Add the ingredients and the number of servings, and see calories, protein, carbs and fat for the whole recipe and per serving. It runs in your browser, needs no account and knows {{COUNT}} common ingredients.',
    calculator: true,
    image: { src: 'penne.jpg', alt: 'Penne with meat sauce, a homemade dish to run through the recipe calorie calculator' },
    related: ['ai-calorie-tracker', 'grocery-list-from-recipes', 'digital-recipe-book-app'],
    sections: [
      [
        'How to calculate the nutritional value of a recipe',
        `<ol>
<li><b>List every ingredient with its amount,</b> including the oil for the pan and the sauce at the end. That is where hidden calories live.</li>
<li><b>Convert each amount to grams.</b> A cup of cooked rice weighs about 158 g, and a tablespoon of olive oil about 13.5 g.</li>
<li><b>Multiply</b> the grams by the ingredient’s nutrition per 100 g, then divide by 100.</li>
<li><b>Add the rows up</b> for the recipe total.</li>
<li><b>Divide by the number of servings.</b></li>
</ol>
<p>The calculator above does steps 2 to 5 for you. To check it by hand: 200 g of raw chicken breast is 240 kcal, 1 tablespoon of olive oil is about 119 kcal and 1 cup of cooked white rice is about 205 kcal. Together that is about 565 kcal, or about 282 kcal per serving if it serves two.</p>`,
      ],
      [
        'How to count calories in homemade meals without a food scale',
        `<p>You do not need to weigh every gram to get a useful number.</p>
<ul>
<li><b>Measure the dense ingredients.</b> Oil, butter, cheese, nuts and pasta move the total far more than vegetables do, so use spoons and cups for those.</li>
<li><b>Use package sizes.</b> A 15 oz can of beans or a 500 g bag of pasta tells you the amount without a scale.</li>
<li><b>Use pieces.</b> One large egg, one medium onion or one chicken breast is close enough for everyday tracking.</li>
<li><b>Split the pot honestly.</b> If the recipe says four servings but you ate a third of it, count a third.</li>
</ul>
<p>Use the raw or dry figure for pasta, rice, grains and meat unless the ingredient says cooked. Cooking changes their weight but not their calories.</p>`,
      ],
      [
        'Calories per serving, and why servings matter',
        `<p>A recipe that “serves 4” only gives you useful calories per serving if you really split it four ways. Two ways to get a fair number:</p>
<ul>
<li><b>Count the portions you actually serve.</b> If the pot fed three adults and a child, use 3.5 servings, not the 4 the recipe printed.</li>
<li><b>Weigh the finished dish.</b> If you have a scale, weigh the whole pot, divide the total calories by its weight to get calories per gram, then weigh your own portion. This is the most accurate way to handle soups, stews and casseroles.</li>
</ul>
<p>The same method works as a recipe macro calculator: protein, carbs and fat divide by servings exactly the way calories do.</p>`,
      ],
      [
        'Where the numbers come from',
        `<p>Figures are rounded from USDA FoodData Central values per 100 g for common, generic versions of each ingredient. Brands differ, especially for sauces, breads and plant milks, so check the label when you have one. Treat every result as an estimate for everyday cooking, not medical advice. Nothing you type here is saved or sent anywhere.</p>`,
      ],
      [
        'Let the app do this for every recipe you save',
        `{{FIGURE}}<p>Dinner Shelf does this for you. Save a recipe from TikTok, Instagram, YouTube or any recipe site, or scan a cookbook page, and it reads the ingredients and amounts and shows calories, protein, carbs and fat per serving. Change the servings and the numbers stay per serving.</p>
<p>Plan the recipe into a day of your week and it counts toward your daily calorie goal, next to meals you log from a photo with the <a href="/ai-calorie-tracker/">AI calorie tracker</a>. On the free plan, each import or calorie count uses one of 10 AI uses a month. Premium is unlimited for $8.99 a month or $39.99 a year.</p>`,
      ],
    ],
    faq: [
      ['How can I calculate the nutritional value of a recipe?', 'Measure each ingredient, look up its calories, protein, carbs and fat per 100 g, multiply by the grams you used and add everything up. Then divide the total by the number of servings. The calculator on this page does the lookups and the math for {{COUNT}} common ingredients.'],
      ['What is the best free recipe nutrition calculator?', 'Look for one that knows common ingredients, accepts cups and spoons as well as grams, and shows the result per serving. This calculator is free, needs no account and does all three. If you want it done for every recipe you save, the Dinner Shelf app counts calories and macros automatically.'],
      ['How do I calculate nutrients in homemade food?', 'Add up the nutrients of the raw ingredients, then divide by the number of portions you actually serve. Use raw or dry weights for meat, rice and pasta, since cooking changes their weight but not their calories. Without a scale, measure the high-calorie ingredients with spoons and count the rest in pieces.'],
      ['What is the 4 4 9 rule of nutrition?', 'It is the rule of thumb for calories in the three macronutrients: protein and carbohydrates have about 4 calories per gram, and fat has about 9. So 10 g of protein, 30 g of carbs and 10 g of fat add up to about 250 calories. Alcohol, at about 7 calories per gram, is the main exception.'],
    ],
  },
  {
    slug: 'save-tiktok-instagram-recipes',
    key: 'social_save',
    title: 'Save Recipes from TikTok and Instagram | Dinner Shelf',
    description:
      'Save recipes from TikTok and Instagram as clean recipes you can find again. Share the video and Dinner Shelf writes out the ingredients, steps and calories.',
    kicker: 'Recipe extractor for TikTok and Instagram',
    h1: 'Save recipes from TikTok and Instagram, and actually find them again',
    lede: 'The Saved tab keeps the video, not the recipe. Dinner Shelf turns a TikTok, an Instagram Reel or a YouTube video into a written recipe with ingredients, amounts, steps and calories per serving, in one library on your iPhone.',
    image: { src: 'beef.jpg', alt: 'Beef ragù pappardelle, a recipe saved from a TikTok video as ingredients and steps' },
    related: ['recipe-organizer-app', 'digital-recipe-book-app', 'cook-mode-app'],
    sections: [
      [
        'Why the Saved tab lets you down',
        `<p>Saving a video on TikTok or Instagram bookmarks the post. The recipe itself is often split across the caption, a comment and the voiceover, and three weeks later you are scrolling a grid of thumbnails at 6pm trying to remember which pasta it was. Screenshots are no better: they end up between holiday photos in your camera roll.</p>`,
      ],
      [
        'How to save recipes from TikTok',
        `<ol>
<li>Open the video and tap <b>Share</b>.</li>
<li>Choose <b>Dinner Shelf</b>. If you do not see it, scroll the row of apps to the end and tap More.</li>
<li>A small sheet reads the recipe while you keep scrolling. Pick a collection and it is saved.</li>
<li>Open it later to check the ingredients, amounts and steps.</li>
</ol>
<p>You can also copy the link in TikTok and paste it into the app.</p>`,
      ],
      [
        'How to save recipes from Instagram',
        `<p>Reels and posts work the same way: open the share options, choose Share to, and pick Dinner Shelf. Or copy the link and paste it in the app. A recipe someone sent you in Instagram messages works too: open it from the chat and share it from there.</p>`,
      ],
      [
        'What the recipe extractor reads',
        `<p>Dinner Shelf reads the caption, the spoken audio and the text on screen, and checks the creator’s website when the caption points there. It puts the pieces together into one recipe and works out calories per serving. If the recipe is spread across screenshots instead, add up to 6 and they are combined into one.</p>
<p>It cannot read what is not there. If a video shows the food with music and no amounts, the review screen shows what was found so you can fill in the gaps. Private videos cannot be read at all.</p>`,
      ],
      [
        'Find them again',
        `<ul>
<li>Every recipe lands in your library in the same clean format, with where it came from: TikTok, Instagram, YouTube or a website.</li>
<li>Sort recipes into collections like Weeknight or High protein. Smart collections such as Under 30 min and Cooked sort themselves. More in the <a href="/recipe-organizer-app/">recipe organizer guide</a>.</li>
<li>The creator’s handle and a link to the original post stay on the recipe.</li>
<li>Plan it into a day of the week and the ingredients go on your <a href="/grocery-list-from-recipes/">grocery list</a>.</li>
</ul>`,
      ],
      [
        'Tips for the tricky ones',
        `<ul>
<li><b>Recipe in the comments?</b> Screenshot the comment and the caption and add both. Up to 6 screenshots become one recipe.</li>
<li><b>“Full recipe on my website”?</b> Share the video anyway. When the caption points to the creator’s site, Dinner Shelf checks it.</li>
<li><b>Already saved it?</b> Dinner Shelf tells you when a recipe is already in your library, so you do not end up with three copies of the same pasta.</li>
<li><b>Save the recipe, not just the post.</b> Once a recipe is in your library, written out with its amounts, you do not need the Saved tab for it.</li>
</ul>`,
      ],
      [
        'Is it free?',
        `<p>Yes, within a monthly limit. The free plan keeps unlimited recipes and includes 10 AI uses a month, and each import from TikTok, Instagram, YouTube or a website uses one. Premium makes imports unlimited for $8.99 a month or $39.99 a year. Dinner Shelf is on iPhone now, and the Android app is in testing.</p>`,
      ],
    ],
    faq: [
      ['How do I save recipes from TikTok?', 'Tap Share on the TikTok video and choose Dinner Shelf, or copy the link and paste it in the app. Dinner Shelf reads the caption, the voiceover and the text on screen and saves a written recipe with ingredients, steps and calories per serving.'],
      ['What app can I use to organize recipes from Instagram?', 'Dinner Shelf saves Instagram Reels and posts as written recipes and sorts them into collections you make, next to recipes from TikTok, YouTube, websites and cookbooks. Each recipe keeps a link to the original post.'],
      ['Is there a free app to save recipes from TikTok?', 'Yes. Dinner Shelf is free to download, and the free plan includes 10 AI uses a month, so you can import 10 TikTok recipes a month without paying. Everything you save stays in your library, and Premium makes imports unlimited.'],
      ['How do I find a recipe that was sent to me on Instagram?', 'Open your Instagram messages, go to the chat with the person who sent it and scroll to the shared post. Once you find it, share it to Dinner Shelf, so it is saved as a recipe and you do not have to dig through messages again.'],
      ['Is there a free recipe saver app that can save recipes from Instagram?', 'Dinner Shelf is a free recipe saver app that imports Instagram Reels and posts. The free plan includes 10 AI uses a month for imports, and typing a recipe in yourself never counts.'],
    ],
  },
  {
    slug: 'recipe-organizer-app',
    key: 'organizer',
    title: 'Recipe Organizer App and Recipe Manager | Dinner Shelf',
    description:
      'A recipe organizer app for saved videos, websites, screenshots and family recipes, with collections, cook mode and a grocery list. Free on iPhone.',
    kicker: 'Recipe organizer app',
    h1: 'The recipe organizer app for everything you cook',
    lede: 'A recipe manager only works if every recipe goes into it. Dinner Shelf takes them from TikTok, Instagram, YouTube, recipe sites, screenshots, cookbook pages and your own typing, and keeps them in one tidy library with calories per serving.',
    image: { src: 'pancakes.jpg', alt: 'A stack of pancakes with syrup, a breakfast recipe sorted into a collection in a recipe organizer app' },
    related: ['save-tiktok-instagram-recipes', 'grocery-list-from-recipes', 'cook-mode-app'],
    sections: [
      [
        'How to organize your recipes',
        `<p>Whatever app you use, this system works:</p>
<ol>
<li><b>One inbox.</b> Send every recipe you like to one place, the day you find it. Not the Saved tab, not a screenshot, not a browser bookmark.</li>
<li><b>A few collections, named after when you cook.</b> Weeknight, Weekend project, Baking, Lunches. Folders named after cuisines get messy; folders named after occasions get used.</li>
<li><b>Tidy when you cook, not when you save.</b> The first time you make a recipe, fix the amounts, add a note and rate it. Recipes you never cook can stay unsorted.</li>
<li><b>Prune twice a year.</b> Delete what you saved but would never make. A smaller library is easier to cook from.</li>
<li><b>Plan from the library.</b> Once a week, pick dinners from your collections, so saving turns into cooking.</li>
</ol>`,
      ],
      [
        'What Dinner Shelf does for you',
        `<ul>
<li>Collections you make, like Weeknight, Protein, Meal prep and Desserts.</li>
<li>Smart collections such as Under 30 min and Cooked that sort themselves.</li>
<li>Every recipe in the same clean format: ingredients with amounts, numbered steps, time, servings and estimated calories and macros per serving.</li>
<li>The source and the creator stay on each recipe, with a link back to the original post.</li>
<li>Share a recipe or a whole collection as a link.</li>
<li>Diet and allergy warnings on recipes, based on what you told the app to avoid. Always check labels too.</li>
</ul>
<p>Getting recipes in is covered in <a href="/save-tiktok-instagram-recipes/">saving from TikTok and Instagram</a> and the <a href="/digital-recipe-book-app/">digital recipe book guide</a> for cookbooks and family recipes.</p>`,
      ],
      [
        'From organized to cooked',
        `<p>An organized library is the start. Pick a recipe for any day of the week and see the day’s calories add up; the ingredients go onto a grocery list that is merged and sorted by aisle. When it is time to cook, <a href="/cook-mode-app/">cook mode</a> shows one step at a time with timers, and the screen stays on.</p>`,
      ],
      [
        'What to look for in a recipe manager app',
        `<ul>
<li><b>Imports from where you find recipes.</b> Videos and screenshots, not only website links.</li>
<li><b>Editing.</b> Every amount and step should be yours to change, with room for notes.</li>
<li><b>One format for everything.</b> A recipe from a cookbook and one from a Reel should look the same, so you can cook from either.</li>
<li><b>A way to cook from it.</b> Big text, timers and a screen that stays on.</li>
<li><b>A way to shop from it.</b> If planning a week means copying ingredients by hand, the library will not get used.</li>
</ul>
<p>Dinner Shelf was built around that list, and adds calories per serving so the same library works for anyone tracking what they eat.</p>`,
      ],
      [
        'Free and Premium',
        `<p>Dinner Shelf is free to download, with unlimited saved recipes, collections, cook mode, the week planner and grocery lists. The free plan includes 10 AI uses a month for imports, scans, photo meal logs and calorie counts. Premium removes the limit for $8.99 a month or $39.99 a year, with 7 days free to try. It is on iPhone now, and the Android app is in testing.</p>`,
      ],
    ],
    faq: [
      ['Is there a free app to organize my recipes?', 'Yes. Dinner Shelf is free and lets you save and organize unlimited recipes into collections, with cook mode and grocery lists included. Importing from links, screenshots or cookbook scans uses AI, and the free plan includes 10 AI uses a month.'],
      ['Which is the best recipe keeper app?', 'The best recipe keeper is the one you will put every recipe into. Look for one that imports from where you find recipes (videos, websites, screenshots, cookbooks), lets you edit them and add notes, and helps you cook and shop from them. Dinner Shelf does all of that and adds calories per serving and a meal planner.'],
      ['How do I organize all my recipes?', 'Collect everything in one app, make a handful of collections named after when you cook (Weeknight, Baking, Lunches) and tidy each recipe the first time you make it. Prune what you will never cook, and plan your week from the library so saved recipes turn into dinners.'],
      ['What is the best app to save my own recipes?', 'For your own and family recipes, pick an app that lets you type or scan a recipe and edit every part of it. In Dinner Shelf, typing a recipe in is always free and never counts toward your AI uses, and you can scan a printed page with the camera.'],
    ],
  },
  {
    slug: 'grocery-list-from-recipes',
    key: 'grocery',
    title: 'Recipe to Grocery List: Meal Planner App | Dinner Shelf',
    description:
      'Plan the week from recipes you saved and get the grocery list built for you, merged across recipes and sorted by aisle. A free meal planning app for iPhone.',
    kicker: 'Meal planning app with grocery list',
    h1: 'From recipe to grocery list, without copying a single line',
    lede: 'Pick dinners for the week from recipes you already saved. Dinner Shelf adds up the ingredients, merges the duplicates and sorts the list by aisle, so the shop takes one pass through the store.',
    image: { src: 'ingredients.jpg', alt: 'Bowls of vegetables, beans and olives, the kind of ingredients a grocery list built from recipes covers' },
    related: ['recipe-calorie-calculator', 'recipe-organizer-app', 'ai-calorie-tracker'],
    sections: [
      [
        'How the grocery list is built',
        `<ol>
<li><b>Plan.</b> Choose a day and a meal (breakfast, lunch, snack or dinner) and pick from your saved recipes, or auto-fill the free days from a collection like Weeknight.</li>
<li><b>Set the servings.</b> Cooking for four, or making leftovers? Change the servings and the ingredient amounts scale.</li>
<li><b>Tap once.</b> The week turns into one grocery list, with ingredients from every planned meal merged and sorted by aisle.</li>
<li><b>Shop.</b> Tick items off in the store, or share the list with whoever does the shopping.</li>
</ol>`,
      ],
      [
        'How to make a grocery list from recipes by hand',
        `<p>No app? The same method works on paper:</p>
<ul>
<li>Write down the week’s recipes first, then copy every ingredient with its amount.</li>
<li>Combine duplicates: three recipes that use garlic become one line, “garlic, 1 head”.</li>
<li>Cross off what is already in your fridge and cupboard.</li>
<li>Group the rest by aisle: produce, meat and fish, dairy, dry goods, frozen.</li>
</ul>
<p>It takes about 20 minutes a week. Dinner Shelf does it in one tap.</p>`,
      ],
      [
        'A 20-minute Sunday meal planning routine',
        `<p>If you are new to meal planning, start here:</p>
<ol>
<li><b>Minutes 0 to 5: check the week.</b> Note the busy nights. Those get the quickest recipes or leftovers.</li>
<li><b>Minutes 5 to 12: pick five dinners.</b> Two favorites, two from your Weeknight collection and one new recipe you saved this week.</li>
<li><b>Minutes 12 to 15: reuse two lunches.</b> Cook a double batch of one dinner and plan it as lunch for the next two days.</li>
<li><b>Minutes 15 to 20: build the list.</b> Make the grocery list, delete what you already have and share it.</li>
</ol>
<p>If you track calories, look at each day’s total in the planner before you shop. Swapping a recipe on Sunday is easier than on Thursday. You can check any recipe first with the <a href="/recipe-calorie-calculator/">recipe calorie calculator</a>.</p>`,
      ],
      [
        'Shopping for one, two or a family',
        `<p>Servings do the heavy lifting. Cooking for one, set each recipe to one serving, or to two and plan the second portion as tomorrow’s lunch. Feeding a family of five, set the servings to five and the grocery list follows. Because the list is built from the plan, get the week right first: move dinners around or swap recipes in the planner, then make the list.</p>
<p>For a bigger shop, auto-fill the free days of the week from a collection like Weeknight, then change only the days you care about.</p>`,
      ],
      [
        'Free, with calories built in',
        `<p>The week planner and grocery lists are free in Dinner Shelf, with no limit on recipes. Each planned day shows calories against your goal, because every recipe has calories per serving, and meals you log with the <a href="/ai-calorie-tracker/">AI calorie tracker</a> count toward the same day. The free plan includes 10 AI uses a month for importing recipes and logging meals; Premium makes them unlimited for $8.99 a month or $39.99 a year. Dinner Shelf is on iPhone now, and the Android app is in testing.</p>`,
      ],
    ],
    faq: [
      ['What app can I use to convert my recipes to grocery lists?', 'Dinner Shelf turns planned recipes into one grocery list: plan a few meals from your saved recipes, tap once, and the ingredients are merged and sorted by aisle. You can share the list with whoever does the shopping.'],
      ['How do I make a grocery list from recipes?', 'List the recipes for the week, copy every ingredient with its amount, combine duplicates, cross off what you already have and group the rest by aisle. A meal planning app with a grocery list does all of this from the recipes you plan.'],
      ['Is there an app that plans meals based on what I have?', 'Dinner Shelf plans from the recipes you saved rather than from a pantry list. To cook from what you have, plan the recipes that use it, then delete those items from the grocery list before you shop.'],
      ['What is the 5 4 3 2 1 rule for groceries?', 'It is a simple shopping rule: five vegetables, four fruits, three proteins, two sauces or spreads and one grain. Some versions add one treat. It keeps a weekly shop balanced without planning every meal, and works well next to a few planned dinners.'],
    ],
  },
  {
    slug: 'ai-calorie-tracker',
    key: 'ai_tracker',
    title: 'AI Calorie Counter That Knows Your Recipes | Dinner Shelf',
    description:
      'Log meals from a photo or a few words and AI counts calories, protein, carbs and fat. Recipes you cook count automatically. A free AI calorie tracker for iPhone.',
    kicker: 'AI calorie tracker',
    h1: 'An AI calorie counter that already knows your recipes',
    lede: 'Most calorie trackers start with a search box. Dinner Shelf starts with the recipes you already cook, which come with calories per serving. When you eat something without a recipe, snap a photo or type a sentence and AI counts it.',
    image: { src: 'eggs.jpg', alt: 'Toast with boiled eggs and avocado, ready to log with the AI calorie counter' },
    related: ['recipe-calorie-calculator', 'grocery-list-from-recipes', 'save-tiktok-instagram-recipes'],
    sections: [
      [
        'Log a meal from a photo',
        `<ol>
<li>Take a photo of your plate.</li>
<li>AI finds each item and estimates the portion, with calories, protein, carbs and fat.</li>
<li>Tap any item to fix the portion, and the totals update.</li>
<li>Add it to breakfast, lunch, a snack or dinner.</li>
</ol>
<p>Prefer typing? Describe it like a text message: “chicken burrito bowl, no rice, iced latte”. Restaurant meals, snacks, drinks and water all count.</p>`,
      ],
      [
        'Why your recipes make tracking easier',
        `<p>Typing a home-cooked meal into a food diary app one ingredient at a time is where most tracking stops. In Dinner Shelf, every recipe you save from TikTok, Instagram, YouTube or a website, or scan from a cookbook, gets calories and macros per serving. Plan it into your week and you see the day add up before you cook; log it when you eat and it lands in the same daily ring as your photo-logged lunch.</p>
<p>One daily calorie and macro goal covers both. Set it yourself, or start from an estimate based on details like your height, weight and age. It is an estimate, not medical advice.</p>`,
      ],
      [
        'Does AI calorie counting really work?',
        `<p>It works for everyday tracking if you treat the numbers as estimates. A clear photo of a simple plate is easy. Mixed dishes, sauces and cooking oil are harder, because a camera cannot see how much butter went into the pan. Two habits help:</p>
<ul>
<li><b>Add what the photo cannot show,</b> like “cooked in olive oil” or “ranch on the side”.</li>
<li><b>Check the portion the first few times.</b> Changing “1 cup” to “2 cups” takes a second and matters more than anything else.</li>
</ul>
<p>Meals cooked from a recipe are counted from the ingredients and amounts instead, which is usually closer. The <a href="/recipe-calorie-calculator/">recipe calorie calculator</a> shows how that works.</p>`,
      ],
      [
        'A food diary without the database',
        `<p>There is no barcode scanner and no list of a million near-identical entries to search. Your food journal is the recipes you cook and the meals you snap or describe, one screen per day, with Home Screen and Lock Screen widgets that show the calories you have left.</p>`,
      ],
      [
        'What you can log',
        `<ul>
<li><b>Meals you cook from a saved recipe,</b> with calories per serving already worked out.</li>
<li><b>Restaurant meals and takeout,</b> from a photo of the plate or a short description.</li>
<li><b>Snacks, coffee and drinks.</b> Type “oat milk latte, large” and it is counted.</li>
<li><b>Water,</b> including from the Home Screen widget on iOS 17 or later, without opening the app.</li>
</ul>
<p>Everything lands in one daily view: calories eaten against your goal, plus protein, carbs and fat, so a big lunch out shows up before you decide on dinner.</p>`,
      ],
      [
        'Price',
        `<p>Logging a meal from a photo or a description is an AI use. The free plan includes 10 a month, shared with recipe imports and calorie counts, and typing calories in yourself never counts. Premium makes the AI food log unlimited for $8.99 a month or $39.99 a year, with a 7-day free trial. Dinner Shelf is on iPhone now, and the Android app is in testing.</p>`,
      ],
    ],
    faq: [
      ['Is the AI calorie counter free to use?', 'Yes, up to a limit. The free plan includes 10 AI uses a month, and each meal logged from a photo or a description uses one. Typing calories in yourself is always free. Premium makes it unlimited for $8.99 a month or $39.99 a year.'],
      ['Is there an app that tracks calories by taking a picture?', 'Dinner Shelf does. Take a photo of your plate and AI recognizes each item and estimates calories, protein, carbs and fat. Tap any item to adjust the portion, then add the meal to your day.'],
      ['Does the AI calorie tracker really work?', 'It gives useful estimates, not exact numbers. Clear photos of simple plates work best. Sauces, oils and mixed dishes are harder to see, so add them in words and check the portions. Meals cooked from a saved recipe are counted from the ingredients instead.'],
      ['What is the best food diary app?', 'The one you keep using, so pick an app that makes logging fast for the way you eat. If you cook from saved recipes and eat out sometimes, Dinner Shelf covers both: recipes come with calories per serving, and other meals are logged from a photo or a few words.'],
    ],
  },
  {
    slug: 'cook-mode-app',
    key: 'cook_mode',
    title: 'Cook Mode for iPhone: Recipes With Timers | Dinner Shelf',
    description:
      'Cook mode shows one recipe step at a time in big text, with the ingredients for each step and built-in timers, and keeps your iPhone screen on. Free in Dinner Shelf.',
    kicker: 'Cook mode',
    h1: 'Cook mode: one step at a time, with the screen on',
    lede: 'No scrolling past a long story to find the recipe, no floury finger to wake the screen. Dinner Shelf’s cook mode shows one step at a time in big text, with the ingredients that step needs and timers built in.',
    image: { src: 'cooking.jpg', alt: 'Two people cooking at the stove, following a recipe step by step in cook mode' },
    wakeLock: true,
    related: ['digital-recipe-book-app', 'grocery-list-from-recipes', 'recipe-organizer-app'],
    sections: [
      [
        'What is cook mode?',
        `<p>Cook mode is a way of reading a recipe that is made for the kitchen. Some recipe websites have a Cook Mode switch that keeps your screen from going dark. Dinner Shelf does more, for every recipe you save:</p>
<ul>
<li>One step per screen, in text you can read from the counter.</li>
<li>The ingredients and amounts for that step, right under it.</li>
<li>Timers built into steps like “simmer for 20 minutes”. They keep running when you move on to the next step, and show on the Lock Screen.</li>
<li>The screen stays on until you finish.</li>
<li>At the end, log the dish to your day so its calories count.</li>
</ul>`,
      ],
      [
        'Jump to the recipe, every time',
        `<p>Save a recipe from any website, TikTok, Instagram or YouTube and it opens as the recipe: ingredients, steps and calories per serving, without the long introduction and the pop-ups. Change the servings before you start and every amount in cook mode scales with it. Paper recipes work too: <a href="/digital-recipe-book-app/">scan a cookbook page or type it in</a>.</p>`,
      ],
      [
        'How to use cook mode on iPhone',
        `<ol>
<li>Save a recipe to Dinner Shelf, or open one you already have.</li>
<li>Start cook mode from the recipe.</li>
<li>Move to the next step when you are ready, and start a timer when a step has one.</li>
<li>When you finish, add a photo, rate the recipe and log it to your meals if you like.</li>
</ol>`,
      ],
      [
        'Keep your screen on while cooking, without an app',
        `<p>Cooking from a web page? You have two options on iPhone:</p>
<ul>
<li><b>Look for a Cook Mode switch</b> on the recipe card. Many recipe sites have one, and it keeps the screen awake while the page is open.</li>
<li><b>Turn off Auto-Lock</b> in Settings, then Display &amp; Brightness, then Auto-Lock, then Never. Switch it back afterwards, because it drains the battery.</li>
</ul>
{{WAKELOCK}}`,
      ],
      [
        'Cooking with allergies and diets',
        `<p>Tell Dinner Shelf what you avoid, like sesame, peanuts, gluten or dairy, and recipes that contain it are flagged on the recipe page and again in cook mode. On Premium you can swap an ingredient and the change is saved to your copy of the recipe. Warnings depend on the recipe’s ingredient list, so always check labels too.</p>`,
      ],
      [
        'Free in Dinner Shelf',
        `<p>Cook mode is free for every recipe you save or type in, along with collections, the week planner and the <a href="/grocery-list-from-recipes/">grocery list</a>. Importing recipes uses AI, and the free plan includes 10 AI uses a month; Premium makes them unlimited for $8.99 a month or $39.99 a year. Dinner Shelf is on iPhone now. The Android app is in testing, and testers get their first month of Premium free.</p>`,
      ],
    ],
    faq: [
      ['How do I use cook mode on my iPhone?', 'In Dinner Shelf, open any saved recipe and start cook mode. You get one step at a time in large text, the ingredients for each step and built-in timers, and the screen stays on until you finish. On a recipe website, look for a Cook Mode switch on the recipe card instead.'],
      ['How do I activate cook mode?', 'On a recipe website, turn on the Cook Mode switch near the top of the recipe card; it keeps your screen awake while the page is open. In the Dinner Shelf app, open a recipe and start cook mode from the recipe page.'],
      ['What is cook mode?', 'A view for following a recipe while you cook. At its simplest it stops the screen from going dark. In a recipe app like Dinner Shelf it also shows one step at a time, with the ingredients for that step and timers.'],
      ['How do I keep my screen on while cooking?', 'Use cook mode, either in a recipe app or with the switch on a recipe website. Or turn off Auto-Lock on iPhone in Settings, Display & Brightness, Auto-Lock, and choose Never. Switch it back when you are done.'],
    ],
  },
];

/** One line per guide for the "Keep reading" cards. */
export const BLURB = {
  'digital-recipe-book-app': 'Scan cookbooks, type family recipes and keep them all in one place.',
  'recipe-calorie-calculator': 'Calories and macros per serving for any recipe, free in your browser.',
  'save-tiktok-instagram-recipes': 'Turn saved videos into written recipes you can find again.',
  'recipe-organizer-app': 'A simple system for organizing recipes, and an app that keeps it.',
  'grocery-list-from-recipes': 'Plan the week and get one grocery list, sorted by aisle.',
  'ai-calorie-tracker': 'Log any meal from a photo or a few words.',
  'cook-mode-app': 'One step at a time, with timers and the screen on.',
};
