import { Directory, File, Paths } from 'expo-file-system';

/**
 * Whether the person allowed Dinner Shelf to send what they share (links, screenshots, photos,
 * food descriptions, recipe text) to the AI that reads it (App Store guideline 5.1.2(i)).
 *
 * One small file, ai-consent.json, in the app group folder the Share menu extension also reads
 * and writes, so allowing it in either place counts in both. Without the app group (not iOS),
 * the same file lives in the app's own documents.
 */
export type AiConsent = { allowed: boolean; at: string };

const GROUP = 'group.com.dinnershelf.app';
const NAME = 'ai-consent.json';
/** The chat also sends questions, diet and allergies, so it is asked about on its own, once. */
const ASK_NAME = 'ask-consent.json';

function consentFile(name = NAME): File {
  const container = Paths.appleSharedContainers?.[GROUP];
  const folder = container ? new Directory(container, 'share') : new Directory(Paths.document);
  if (!folder.exists) folder.create({ idempotent: true, intermediates: true });
  return new File(folder, name);
}

/** The recorded answer, or null when the person hasn't been asked yet. */
export function readAiConsent(): AiConsent | null {
  try {
    const file = consentFile();
    if (!file.exists) return null;
    const parsed = JSON.parse(file.textSync()) as Partial<AiConsent>;
    return typeof parsed.allowed === 'boolean' ? { allowed: parsed.allowed, at: String(parsed.at ?? '') } : null;
  } catch {
    return null;
  }
}

export function hasAiConsent(): boolean {
  return readAiConsent()?.allowed === true;
}

/** Records the answer. Turning it off in Profile writes `false`; nothing is sent until it's on again. */
export function setAiConsent(allowed: boolean) {
  const file = consentFile();
  if (!file.exists) file.create();
  file.write(JSON.stringify({ allowed, at: new Date().toISOString() } satisfies AiConsent));
  for (const l of listeners) l(allowed);
}

/** The chat needs both: AI allowed at all, and what the chat sends. */
export function hasAskConsent(): boolean {
  try {
    return hasAiConsent() && consentFile(ASK_NAME).exists;
  } catch {
    return false;
  }
}

export function allowAsk() {
  setAiConsent(true);
  const file = consentFile(ASK_NAME);
  if (!file.exists) file.create();
  file.write(JSON.stringify({ allowed: true, at: new Date().toISOString() } satisfies AiConsent));
}

const listeners = new Set<(allowed: boolean) => void>();

/** Hears changes made in this app (the Profile row stays current). */
export function onAiConsentChange(listener: (allowed: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
