import { Directory, File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { widgetsDirectory } from 'expo-widgets';

/** Enough for the widest photo on a widget at 3x; widgets have little memory for more. */
const THUMB_WIDTH = 400;

/**
 * Small copies of recipe photos in the folder shared with the widgets, which can't see the app's
 * own files. Returns photo URI → copy URI; a photo that can't be read is left out. Copies no
 * longer needed are removed. iOS only.
 */
export async function widgetThumbs(photos: (string | null)[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!widgetsDirectory) return out;
  const folder = new Directory(widgetsDirectory);
  const keep = new Set<string>();
  for (const uri of new Set(photos)) {
    if (!uri) continue;
    try {
      const source = new File(uri);
      if (!source.exists) continue;
      // The size is in the name because a replaced cover can keep its file name.
      const name = `thumb-${source.size}-${source.name.replace(/\.\w+$/, '')}.jpg`;
      const target = new File(folder, name);
      if (!target.exists) {
        const image = await ImageManipulator.manipulate(uri).resize({ width: THUMB_WIDTH, height: null }).renderAsync();
        const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7 });
        await new File(saved.uri).move(target);
      }
      keep.add(name);
      out.set(uri, target.uri);
    } catch {
      // The widget shows the recipe's color instead.
    }
  }
  try {
    for (const f of folder.list()) {
      if (f instanceof File && f.name.startsWith('thumb-') && !keep.has(f.name)) f.delete();
    }
  } catch {
    // Leftovers are only a few KB; next time.
  }
  return out;
}
