import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';

import { t } from '@/i18n';

export const MAX_SCREENSHOTS = 6;

export type PickedImage = { uri: string; width: number; height: number };

/** System photo picker, several at once, no permission prompt needed. */
export async function pickScreenshots(limit = MAX_SCREENSHOTS): Promise<PickedImage[]> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: limit,
    orderedSelection: true,
    quality: 1,
  });
  return res.canceled ? [] : res.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height }));
}

/**
 * The photo comes back while the camera is still sliding away, and iOS can't cleanly open a sheet
 * over that. So whatever opens next waits until it's gone.
 */
const settled = () => new Promise<void>((done) => setTimeout(done, 500));

/** One photo, for a recipe cover. */
export async function pickPhoto(): Promise<PickedImage | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  await settled();
  return res.canceled ? null : { uri: res.assets[0].uri, width: res.assets[0].width, height: res.assets[0].height };
}

/** The camera (a cookbook page, the finished dish). Falls back to the library where there is no camera. */
export async function takePhoto(): Promise<PickedImage | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    const library = await new Promise<boolean>((answer) =>
      Alert.alert(
        t('Camera is off for Dinner Shelf'),
        t('Allow camera access in Settings to take photos in Dinner Shelf, or pick one from your library instead.'),
        [
          { text: t('Choose from library'), onPress: () => answer(true) },
          { text: t('Cancel'), style: 'cancel', onPress: () => answer(false) },
        ],
        { onDismiss: () => answer(false) },
      ),
    );
    return library ? pickPhoto() : null;
  }
  try {
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
    await settled();
    return res.canceled ? null : { uri: res.assets[0].uri, width: res.assets[0].width, height: res.assets[0].height };
  } catch {
    // The simulator has no camera.
    return pickPhoto();
  }
}

/**
 * Shrinks a photo for the server: text stays readable at 1280px and the upload and
 * model input stay small. Smaller images are re-encoded but not enlarged.
 */
export async function toUploadJpeg(img: PickedImage, maxSide = 1280): Promise<string> {
  const ctx = ImageManipulator.manipulate(img.uri);
  if (!img.width || !img.height) {
    // Size unknown (shared from another app): screenshots are portrait, cap the height.
    ctx.resize({ width: null, height: maxSide });
  } else if (Math.max(img.width, img.height) > maxSide) {
    if (img.width >= img.height) ctx.resize({ width: maxSide, height: null });
    else ctx.resize({ width: null, height: maxSide });
  }
  const rendered = await ctx.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.75, base64: true });
  if (!saved.base64) throw new Error('Could not read the image');
  return saved.base64;
}
