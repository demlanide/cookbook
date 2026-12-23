import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { SourcePlatform } from '@dinnershelf/shared';

import { Display, Italic, PrimaryButton, SecondaryButton, Sheet } from '@/components/ui';
import { OfflineError } from '@/lib/api';
import { hideCreator, REPORT_REASONS, reportRecipe, type ReportReason } from '@/lib/discover';
import { color, font, type } from '@/theme';

type Step = 'pick' | 'sent' | 'hidden';

/**
 * Report a Discover recipe (App Store guideline 1.2): pick a reason, add a note if you like, send.
 * Afterwards you can leave the creator's recipes out of Discover on this phone.
 */
export function ReportSheet({
  visible,
  onClose,
  recipe,
  onHidCreator,
}: {
  visible: boolean;
  onClose: () => void;
  recipe: { id: string; creator: string | null; platform: SourcePlatform };
  /** The creator is hidden now; runs once the sheet is gone (the screen can leave). */
  onHidCreator?: () => void;
}) {
  const db = useSQLiteContext();
  const [step, setStep] = useState<Step>('pick');
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hid = useRef(false);

  const close = () => onClose();
  const afterClose = () => {
    setStep('pick');
    setReason(null);
    setNote('');
    setError(null);
    if (hid.current) {
      hid.current = false;
      onHidCreator?.();
    }
  };

  const send = async () => {
    if (!reason) return;
    setBusy(true);
    setError(null);
    try {
      await reportRecipe(recipe.id, reason, note);
      setStep('sent');
    } catch (err) {
      setError(
        err instanceof OfflineError ? 'Can’t reach Dinner Shelf. Check your connection.' : (err as Error).message,
      );
    } finally {
      setBusy(false);
    }
  };

  const hide = async () => {
    if (!recipe.creator) return;
    await hideCreator(db, recipe.platform, recipe.creator);
    hid.current = true;
    setStep('hidden');
  };

  return (
    <Sheet visible={visible} onClose={close} afterClose={afterClose} label="Report this recipe">
      {step === 'pick' ? (
        <>
          <Display size={26}>
            Report this <Italic>recipe</Italic>
          </Display>
          <Text style={[type.small, { marginTop: -6 }]}>
            Tell us what’s wrong. We read every report, and nobody sees who sent it.
          </Text>
          <View accessibilityRole="radiogroup">
            {REPORT_REASONS.map(([key, label]) => {
              const on = reason === key;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => setReason(key)}
                  style={styles.row}
                >
                  <Text style={[type.bodyMedium, { flex: 1 }]}>{label}</Text>
                  <View style={[styles.radio, on && styles.radioOn]}>{on ? <View style={styles.dot} /> : null}</View>
                </Pressable>
              );
            })}
          </View>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Anything else? (optional)"
            placeholderTextColor={color.muted}
            accessibilityLabel="Note for the team"
            maxLength={500}
            multiline
            style={styles.input}
          />
          {error ? <Text style={[type.small, { color: color.accent }]}>{error}</Text> : null}
          <PrimaryButton
            label={busy ? 'Sending…' : 'Send report'}
            disabled={!reason || busy}
            style={!reason ? { opacity: 0.4 } : undefined}
            onPress={send}
          />
        </>
      ) : step === 'sent' ? (
        <>
          <Display size={26}>
            Report <Italic>sent</Italic>
          </Display>
          <Text style={[type.body, { color: color.muted, lineHeight: 21 }]}>
            Thanks. We’ll take a look within a day.
          </Text>
          {recipe.creator ? <SecondaryButton label={`Hide recipes from ${recipe.creator}`} onPress={hide} /> : null}
          <PrimaryButton label="Done" onPress={close} />
        </>
      ) : (
        <>
          <Display size={26}>
            Hidden from <Italic>Discover</Italic>
          </Display>
          <Text style={[type.body, { color: color.muted, lineHeight: 21 }]}>
            You won’t see recipes from {recipe.creator} in Discover on this phone.
          </Text>
          <PrimaryButton label="Done" onPress={close} />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: color.ink },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: color.mark },
  input: {
    minHeight: 50,
    maxHeight: 110,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: color.border,
    fontFamily: font.body,
    fontSize: 16,
    color: color.ink,
  },
});
