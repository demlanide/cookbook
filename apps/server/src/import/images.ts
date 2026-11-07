import type { ImportResponse } from '@dinnershelf/shared';

import { toDraftParts } from './extract';
import type { ImportDeps } from './pipeline';

export type ImageImportKind = 'screenshots' | 'cookbook';

export const MAX_IMAGES = 6;

/** Reads a recipe from screenshots of a post or photos of a cookbook page. */
export async function importFromImages(
  kind: ImageImportKind,
  images: string[],
  deps: Pick<ImportDeps, 'extract'>,
): Promise<ImportResponse> {
  if (images.length === 0) return { ok: false, error: 'no_recipe', message: 'No images' };
  try {
    const x = await deps.extract({
      sourceLabel: kind === 'cookbook' ? 'Photo of a cookbook page' : 'Screenshots from a social media app',
      texts: [],
      frames: images.slice(0, MAX_IMAGES),
      imagesAre: kind === 'cookbook' ? 'cookbook_photo' : 'screenshots',
    });
    if (x.status !== 'recipe') return { ok: false, error: 'no_recipe', message: 'No recipe in these images' };
    return {
      ok: true,
      via: 'images',
      thumbnailUrl: null,
      draft: {
        ...toDraftParts(x),
        source: {
          platform: kind === 'cookbook' ? 'cookbook' : 'screenshot',
          url: null,
          author: x.creditedTo?.trim() || null,
        },
      },
    };
  } catch (err) {
    return { ok: false, error: 'failed', message: err instanceof Error ? err.message : String(err) };
  }
}
