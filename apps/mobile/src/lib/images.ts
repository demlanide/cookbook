import { Directory, File, Paths } from 'expo-file-system';

const dir = () => new Directory(Paths.document, 'recipe-images');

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
    target.write(new Uint8Array(await res.arrayBuffer()));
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
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // already gone
  }
}
