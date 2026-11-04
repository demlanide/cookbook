import { Directory, File, Paths } from 'expo-file-system';

const dir = () => new Directory(Paths.document, 'recipe-images');

/** File name of a stored cover, e.g. "1b2c….jpg". */
export function imageFileName(uri: string | null): string | null {
  const m = uri?.match(/recipe-images\/([^/?#]+)$/);
  return m ? m[1] : null;
}

/**
 * Where a stored cover is now. iOS can move the app's folder between updates, so covers are
 * found by file name in today's folder rather than by the path saved at the time.
 */
export function resolveImageUri(stored: string | null): string | null {
  const name = imageFileName(stored);
  if (!name) return stored;
  try {
    return new File(dir(), name).uri;
  } catch {
    return stored;
  }
}

export function localImageFile(name: string): File {
  const folder = dir();
  folder.create({ idempotent: true, intermediates: true });
  return new File(folder, name);
}

/**
 * Keeps a copy of a recipe's cover on the phone. Social CDN links expire within hours,
 * so the remote URL can't be stored. Returns null when the download fails; the recipe
 * then shows its placeholder color.
 */
export async function saveCoverImage(remoteUrl: string | null, recipeId: string): Promise<string | null> {
  if (!remoteUrl) return null;
  try {
    const folder = dir();
    folder.create({ idempotent: true, intermediates: true });
    const target = new File(folder, `${recipeId}.jpg`);
    if (target.exists) target.delete();
    const res = await fetch(remoteUrl);
    if (!res.ok) return null;
    await target.write(new Uint8Array(await res.arrayBuffer()));
    return target.uri;
  } catch {
    return null;
  }
}

/** Copies a photo picked on the phone (screenshot, cookbook page, new cover) into the app's own folder. */
export function saveLocalCover(localUri: string | null, recipeId: string): string | null {
  if (!localUri) return null;
  try {
    const folder = dir();
    folder.create({ idempotent: true, intermediates: true });
    const target = new File(folder, `${recipeId}-${Date.now()}.jpg`);
    new File(localUri).copy(target);
    return target.uri;
  } catch {
    return null;
  }
}

export function deleteCoverImage(uri: string | null) {
  if (!uri) return;
  try {
    const f = new File(resolveImageUri(uri)!);
    if (f.exists) f.delete();
  } catch {
    // already gone
  }
}
