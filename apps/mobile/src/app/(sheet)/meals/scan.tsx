import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { portionOf, productCode, type Product } from '@dinnershelf/shared';

import { ModalBar, ModalFooter, ModalScroll } from '@/components/modal';
import { Chip, Display, Eyebrow, Italic, PrimaryButton, SecondaryButton } from '@/components/ui';
import { findProduct } from '@/lib/api';
import { finishScan, openNewPack } from '@/lib/quick-start';
import { color, font, type } from '@/theme';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

type Phase =
  | { kind: 'scanning' }
  | { kind: 'looking' }
  | { kind: 'found'; product: Product }
  | { kind: 'unknown'; code: string; name?: string }
  | { kind: 'problem'; text: string };

/**
 * Point the camera at a pack, say how much of it was eaten, and it joins the meal. No AI and no
 * limit: the numbers are the label's. The digits can be typed in when the camera can't read them.
 */
export default function ScanScreen() {
  const [permission, request] = useCameraPermissions();
  const [phase, setPhase] = useState<Phase>({ kind: 'scanning' });
  const [digits, setDigits] = useState('');
  const [amount, setAmount] = useState('');
  const [foot, setFoot] = useState(100);
  // The camera reports the same code many times a second; one lookup at a time.
  const busy = useRef(false);
  const camera = useRef<CameraView>(null);
  /** The frame the code was read from: it stays in place of the live picture. */
  const [still, setStill] = useState<string | null>(null);

  const canAsk = permission?.status === 'undetermined';
  useEffect(() => {
    if (canAsk) void request();
  }, [canAsk, request]);

  const show = (product: Product) => {
    setAmount(String(product.serving ?? 100));
    setPhase({ kind: 'found', product });
  };
  const freeze = async () => {
    try {
      const shot = await camera.current?.takePictureAsync({ quality: 0.5, shutterSound: false });
      if (shot && busy.current) setStill(shot.uri);
    } catch {
      // Only a picture to look at: the lookup goes on without it.
    }
  };

  const look = async (text: string, kind?: string) => {
    const code = productCode(text, kind);
    if (!code || busy.current) return;
    busy.current = true;
    setPhase({ kind: 'looking' });
    // Only what the camera read has a frame worth keeping.
    const frozen = kind ? freeze() : Promise.resolve();
    const res = await findProduct(code);
    // The camera goes away with the answer, so the frame has to be there first; it isn't worth a long wait.
    if (!res.ok) await Promise.race([frozen, new Promise((done) => setTimeout(done, 1500))]);
    if (res.ok) {
      show(res.product);
    } else if (res.error === 'not_found' || res.error === 'no_nutrition') {
      setPhase({ kind: 'unknown', code, name: 'name' in res ? res.name : undefined });
    } else {
      setPhase({
        kind: 'problem',
        text:
          res.error === 'offline'
            ? 'You’re offline. Scan it again when you’re back.'
            : res.error === 'limit'
              ? 'That’s a lot of packs for one day. Try again tomorrow.'
              : 'Couldn’t look that one up. Try again in a moment.',
      });
    }
  };
  const again = () => {
    busy.current = false;
    setDigits('');
    setStill(null);
    setPhase({ kind: 'scanning' });
  };

  const live = phase.kind === 'scanning' || phase.kind === 'looking';
  const product = phase.kind === 'found' ? phase.product : null;
  const eaten = Number(amount.replace(',', '.'));
  const food = product && eaten > 0 && eaten <= 5000 ? portionOf(product, eaten) : null;
  const sizes: [string, number][] = product
    ? [
        ...(product.serving
          ? [[`1 serving · ${product.serving} ${product.unit}`, product.serving] as [string, number]]
          : []),
        ...(product.serving === 100 ? [] : [[`100 ${product.unit}`, 100] as [string, number]]),
        ...(product.pack && product.pack !== product.serving
          ? [[`Whole pack · ${product.pack} ${product.unit}`, product.pack] as [string, number]]
          : []),
      ]
    : [];

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <ModalBar title={product ? 'How much?' : 'Scan a barcode'} />
      {/* The padding for the keyboard doesn't move what's pinned to the bottom, so that is one level deeper. */}
      <View style={{ flex: 1 }}>
        <ModalScroll under={foot}>
          {product ? (
            <>
              <View style={{ gap: 6 }}>
                {product.brand && <Eyebrow>{product.brand}</Eyebrow>}
                <Display size={32}>{product.name}</Display>
              </View>
              <View style={styles.sizes}>
                {sizes.map(([label, n]) => (
                  <Chip
                    key={label}
                    size={40}
                    label={label}
                    selected={eaten === n}
                    onPress={() => setAmount(String(n))}
                  />
                ))}
              </View>
              <View style={styles.amount}>
                <TextInput
                  value={amount}
                  onChangeText={(t) => setAmount(t.replace(/[^\d.,]/g, '').slice(0, 6))}
                  keyboardType="decimal-pad"
                  selectTextOnFocus
                  accessibilityLabel={`Amount in ${product.unit === 'g' ? 'grams' : 'milliliters'}`}
                  style={styles.amountInput}
                />
                <Text style={[type.body, { color: color.muted }]}>{product.unit}</Text>
              </View>
              <View style={styles.totals}>
                <Text style={styles.kcal}>
                  {fmt(food?.kcal ?? 0)} <Text style={type.small}>kcal</Text>
                </Text>
                <Text style={type.small}>
                  Protein {food?.protein ?? 0} g · Carbs {food?.carbs ?? 0} g · Fat {food?.fat ?? 0} g
                </Text>
              </View>
              {product.source === 'label' ? (
                <Text style={type.small}>Added in Dinner Shelf from the pack’s label.</Text>
              ) : (
                <Text style={type.small}>
                  From{' '}
                  <Text
                    accessibilityRole="link"
                    style={{ textDecorationLine: 'underline' }}
                    onPress={() => Linking.openURL(`https://world.openfoodfacts.org/product/${product.code}`)}
                  >
                    Open Food Facts
                  </Text>
                  , filled in by its users.
                </Text>
              )}
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => openNewPack({ code: product.code, product, onSaved: show })}
                style={{ alignSelf: 'flex-start' }}
              >
                <Text style={type.link}>Not what the label says? Fix it</Text>
              </Pressable>
            </>
          ) : (
            <>
              {(live || still) && (
                <View style={styles.camera}>
                  {permission?.granted && live && (
                    <CameraView
                      ref={camera}
                      style={StyleSheet.absoluteFill}
                      facing="back"
                      barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
                      onBarcodeScanned={
                        phase.kind === 'scanning' ? ({ data, type: kind }) => void look(data, kind) : undefined
                      }
                    />
                  )}
                  {still && (
                    <Image
                      source={{ uri: still }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      accessibilityLabel="The barcode you scanned"
                    />
                  )}
                  {phase.kind === 'looking' ? (
                    <ActivityIndicator color={color.onInk} />
                  ) : phase.kind === 'scanning' && permission && !permission.granted && !canAsk ? (
                    <View style={styles.denied}>
                      <Text style={[type.body, { color: color.onInk, textAlign: 'center' }]}>
                        The camera is off for Dinner Shelf.
                      </Text>
                      <Pressable accessibilityRole="button" hitSlop={8} onPress={() => Linking.openSettings()}>
                        <Text style={[type.link, { color: color.onInk }]}>Turn it on in Settings</Text>
                      </Pressable>
                    </View>
                  ) : (
                    phase.kind === 'scanning' && <View pointerEvents="none" style={styles.window} />
                  )}
                </View>
              )}
              {phase.kind === 'unknown' ? (
                <View accessibilityLiveRegion="polite" style={{ gap: 10 }}>
                  <Display size={26}>
                    {phase.name ?? (
                      <>
                        Not one we <Italic>know</Italic>
                      </>
                    )}
                  </Display>
                  <Text style={[type.body, { color: color.body, lineHeight: 22 }]}>
                    {phase.name
                      ? 'Its calories aren’t in the database yet. Add them once and the next scan finds them.'
                      : 'This pack isn’t in the database yet. Add it once and the next scan finds it.'}
                  </Text>
                  <SecondaryButton label="Scan another" onPress={again} />
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => finishScan({ kind: 'own' })}
                    style={{ alignSelf: 'center', paddingVertical: 6 }}
                  >
                    <Text style={type.link}>Just log it this once</Text>
                  </Pressable>
                </View>
              ) : phase.kind === 'problem' ? (
                <Text accessibilityRole="alert" style={[type.body, { color: color.accent }]}>
                  {phase.text}
                </Text>
              ) : (
                <View style={{ gap: 8 }}>
                  <Text style={type.small}>Or type the digits under the bars</Text>
                  <TextInput
                    value={digits}
                    onChangeText={(t) => {
                      const next = t.replace(/\D/g, '').slice(0, 14);
                      setDigits(next);
                    }}
                    keyboardType="number-pad"
                    placeholder="0 12345 67890 5"
                    placeholderTextColor={color.muted}
                    accessibilityLabel="Barcode digits"
                    style={styles.digits}
                  />
                </View>
              )}
            </>
          )}
        </ModalScroll>
        <ModalFooter onHeight={setFoot}>
          {product ? (
            <>
              <PrimaryButton
                label={food ? `Add · ${fmt(food.kcal)} kcal` : 'Add'}
                disabled={!food}
                style={!food && { opacity: 0.4 }}
                onPress={() => {
                  if (food) finishScan({ kind: 'food', food });
                }}
              />
              <Pressable accessibilityRole="button" hitSlop={8} onPress={again} style={{ alignSelf: 'center' }}>
                <Text style={type.link}>Scan another instead</Text>
              </Pressable>
            </>
          ) : phase.kind === 'unknown' ? (
            <PrimaryButton
              label="Add this product"
              onPress={() => openNewPack({ code: phase.code, name: phase.name, onSaved: show })}
            />
          ) : phase.kind === 'problem' ? (
            <PrimaryButton label="Try again" onPress={again} />
          ) : (
            <PrimaryButton
              label={phase.kind === 'looking' ? 'Looking it up…' : 'Look it up'}
              disabled={phase.kind === 'looking' || !productCode(digits)}
              style={!productCode(digits) && { opacity: 0.4 }}
              onPress={() => void look(digits)}
            />
          )}
        </ModalFooter>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  camera: {
    height: 260,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  window: {
    width: '74%',
    height: 120,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.9)',
  },
  denied: { alignItems: 'center', gap: 10, padding: 24 },
  digits: {
    height: 52,
    paddingHorizontal: 18,
    borderRadius: 26,
    backgroundColor: color.surface,
    fontFamily: font.body,
    fontSize: 17,
    letterSpacing: 1,
    color: color.ink,
  },
  sizes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  amount: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 56,
    paddingHorizontal: 18,
    borderRadius: 28,
    backgroundColor: color.surface,
  },
  amountInput: { flex: 1, height: 56, fontFamily: font.semibold, fontSize: 20, color: color.ink },
  totals: { gap: 2 },
  kcal: { fontFamily: font.display, fontSize: 36, lineHeight: 48, color: color.ink },
});
