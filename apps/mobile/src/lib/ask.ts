import { useSyncExternalStore } from 'react';

import { parseRecipeUrl, parseWater, type AssistantTurn, type MealSlot, type RecipeDraft } from '@dinnershelf/shared';

import type { PickedImage } from '@/lib/photos';

/** Something done or offered under an answer. */
export type AskCard =
  | { kind: 'food'; mealId: string; title: string; kcal: number; day: string; slot: MealSlot; undone?: boolean }
  | { kind: 'water'; glasses: number; day: string; undone?: boolean }
  | { kind: 'groceries'; items: string[] }
  | { kind: 'recipe'; draft: RecipeDraft; savedId?: string }
  | { kind: 'search'; q: string }
  | { kind: 'plan' }
  | { kind: 'day' };

export type AskMessage = {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  photoUri?: string;
  cards?: AskCard[];
  /** 'failed' answers can be tried again and aren't sent along as history. */
  status?: 'thinking' | 'failed';
};

export type AskRequest = { text: string; photo: PickedImage | null };

/** The chat, kept while the app runs so closing it loses nothing. Never stored or synced. */
let messages: AskMessage[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = (next: AskMessage[]) => {
  messages = next;
  for (const l of listeners) l();
};

export const useAskMessages = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => messages,
  );

export function addMessage(m: Omit<AskMessage, 'id'>): number {
  const id = nextId++;
  emit([...messages, { ...m, id }]);
  return id;
}
export const updateMessage = (id: number, patch: Partial<AskMessage>) =>
  emit(messages.map((m) => (m.id === id ? { ...m, ...patch } : m)));
export const updateCard = (id: number, index: number, patch: Partial<AskCard>) =>
  emit(
    messages.map((m) =>
      m.id === id ? { ...m, cards: m.cards?.map((c, i) => (i === index ? ({ ...c, ...patch } as AskCard) : c)) } : m,
    ),
  );
export const removeMessages = (ids: number[]) => emit(messages.filter((m) => !ids.includes(m.id)));
export const clearMessages = () => emit([]);

/** The last few turns, so "make it spicier" makes sense. Starts with something the person said. */
export function historyFor(list: AskMessage[]): AssistantTurn[] {
  const turns = list
    .filter((m, i) => !m.status && list[i + 1]?.status !== 'failed')
    .map((m): AssistantTurn => {
      const recipe = m.cards?.find((c) => c.kind === 'recipe');
      const detail =
        recipe?.kind === 'recipe'
          ? `\n[Recipe: ${recipe.draft.title}, serves ${recipe.draft.servings}. ${recipe.draft.ingredients
              .map((i) => [i.quantity, i.unit, i.name].filter(Boolean).join(' '))
              .join('; ')}. Steps: ${recipe.draft.steps.map((s) => s.text).join(' ')}]`
          : '';
      return { role: m.role, text: ((m.text || '(photo)') + detail).slice(0, 3900) };
    })
    .slice(-8);
  while (turns[0]?.role === 'assistant') turns.shift();
  return turns;
}

/** What the tab's field was sent with, picked up by the chat screen as it opens. */
let pending: AskRequest | null = null;
export const handOver = (r: AskRequest) => {
  pending = r;
};
export const takeOver = () => {
  const r = pending;
  pending = null;
  return r;
};

export type LocalIntent = { kind: 'water'; glasses: number } | { kind: 'link'; url: string } | { kind: 'plan' };

/** What needs no AI to understand, so it's free and instant: water, a pasted link, "plan my week". */
export function localIntent(text: string): LocalIntent | null {
  const t = text.trim();
  const glasses = parseWater(t);
  if (glasses) return { kind: 'water', glasses };
  if (/^(please )?(plan|fill)( me)?( my| the| a)? week( for me)?[.!]?$/i.test(t)) return { kind: 'plan' };
  // A link alone, or the text TikTok and others share around one. A bare "site.com/x" counts, "e.g." doesn't.
  if (/https?:\/\/\S+/i.test(t) || /^[\w-]+(\.[\w-]+)+\/\S+$/.test(t)) {
    try {
      return { kind: 'link', url: parseRecipeUrl(t).toString() };
    } catch {
      return null;
    }
  }
  return null;
}
