import type { ImportErrorCode } from '@dinnershelf/shared';

import { t } from '@/i18n';

export type ImportProblem = ImportErrorCode | 'offline' | 'no_recipe_images';

/** Copy for each way an import can fail, from the "Import failed" design. */
export const IMPORT_PROBLEMS: Record<ImportProblem, { tag: string; title: string; body: string; retry: boolean }> = {
  no_recipe: {
    tag: t('No recipe found'),
    title: t('This post has no written recipe'),
    body: t(
      'We couldn’t find ingredients in the caption or the video. Creators often put the recipe in a comment or on their site: paste that link, or a screenshot of the recipe, instead.',
    ),
    retry: false,
  },
  no_recipe_images: {
    tag: t('No recipe found'),
    title: t('We couldn’t find a recipe here'),
    body: t(
      'Make sure the ingredient list is in the picture. For a video, screenshot the caption and the comment with the recipe.',
    ),
    retry: false,
  },
  private: {
    tag: t('Can’t open the link'),
    title: t('This post is private or needs a login'),
    body: t(
      'We can only read public posts. If you can see it in the app, the creator may have limited who can view it.',
    ),
    retry: false,
  },
  not_found: {
    tag: t('Can’t open the link'),
    title: t('This post was removed'),
    body: t('The page no longer exists. Check that the link is complete, or find the recipe on the creator’s profile.'),
    retry: false,
  },
  unsupported: {
    tag: t('Site not supported yet'),
    title: t('We couldn’t read this page'),
    body: t('The page needs a login or blocks apps from reading it. We logged the site so we can add support.'),
    retry: false,
  },
  too_long: {
    tag: t('Video too long'),
    title: t('This video is over 10 minutes'),
    body: t('Long videos usually hold several recipes. If the creator has a website, paste that link instead.'),
    retry: false,
  },
  invalid_link: {
    tag: t('Not a link'),
    title: t('That doesn’t look like a link'),
    body: t('Copy the link from the Share menu in TikTok, Instagram, YouTube or your browser, then paste it here.'),
    retry: false,
  },
  failed: {
    tag: t('Something went wrong'),
    title: t('We couldn’t finish reading this one'),
    body: t('It’s on our side, not yours. Try again in a minute.'),
    retry: true,
  },
  removed: {
    tag: t('Taken down'),
    title: t('The creator asked us not to save this recipe'),
    body: t(
      'We respect their wish, so Dinner Shelf won’t read it. You can still watch it in the app it came from, or type your own version in.',
    ),
    retry: false,
  },
  limit: {
    tag: t('Free plan'),
    title: t('That’s all your free AI uses this month'),
    body: t('Your recipes, Meals, groceries and Discover stay free. Typing a recipe in never counts.'),
    retry: false,
  },
  offline: {
    tag: t('You’re offline'),
    title: t('Can’t reach Dinner Shelf right now'),
    body: t('Reading a recipe needs a connection. Your saved recipes still work offline.'),
    retry: true,
  },
};
