import type { ImportErrorCode } from '@dinnershelf/shared';

export type ImportProblem = ImportErrorCode | 'offline' | 'no_recipe_images';

/** Copy for each way an import can fail, from the "Import failed" design. */
export const IMPORT_PROBLEMS: Record<ImportProblem, { tag: string; title: string; body: string; retry: boolean }> = {
  no_recipe: {
    tag: 'No recipe found',
    title: 'This post has no written recipe',
    body: 'We read the caption, listened to the video and looked at the text on screen, but found no ingredients. Creators often put the recipe in a comment or on their site: paste that link instead.',
    retry: false,
  },
  no_recipe_images: {
    tag: 'No recipe found',
    title: 'We couldn’t find a recipe here',
    body: 'Make sure the ingredient list is in the picture. For a video, screenshot the caption and the comment with the recipe.',
    retry: false,
  },
  private: {
    tag: 'Can’t open the link',
    title: 'This post is private or needs a login',
    body: 'We can only read public posts. If you can see it in the app, the creator may have limited who can view it.',
    retry: false,
  },
  not_found: {
    tag: 'Can’t open the link',
    title: 'This post was removed',
    body: 'The page no longer exists. Check that the link is complete, or find the recipe on the creator’s profile.',
    retry: false,
  },
  unsupported: {
    tag: 'Site not supported yet',
    title: 'We couldn’t read this page',
    body: 'The page needs a login or blocks apps from reading it. We logged the site so we can add support.',
    retry: false,
  },
  too_long: {
    tag: 'Video too long',
    title: 'This video is over 10 minutes',
    body: 'Long videos usually hold several recipes. If the creator has a website, paste that link instead.',
    retry: false,
  },
  invalid_link: {
    tag: 'Not a link',
    title: 'That doesn’t look like a link',
    body: 'Copy the link from the Share menu in TikTok, Instagram, YouTube or your browser, then paste it here.',
    retry: false,
  },
  failed: {
    tag: 'Something went wrong',
    title: 'We couldn’t finish reading this one',
    body: 'It’s on our side, not yours. Try again in a minute.',
    retry: true,
  },
  removed: {
    tag: 'Taken down',
    title: 'The creator asked us not to save this recipe',
    body: 'We respect their wish, so Dinner Shelf won’t read it. You can still watch it in the app it came from, or type your own version in.',
    retry: false,
  },
  limit: {
    tag: 'Free plan',
    title: 'That’s all your free AI uses this month',
    body: 'Your recipes, Meals, groceries and Discover stay free. Typing a recipe in never counts.',
    retry: false,
  },
  offline: {
    tag: 'You’re offline',
    title: 'Can’t reach Dinner Shelf right now',
    body: 'Reading a recipe needs a connection. Your saved recipes still work offline.',
    retry: true,
  },
};
