import type { RecipeDraft } from './recipe';
import type { FoodEstimate } from './goals';
import type { MealSlot } from './week';

/** One earlier line of the chat, sent along so "make it spicier" makes sense. */
export type AssistantTurn = { role: 'user' | 'assistant'; text: string };

/**
 * What "Ask anything" answers with: a short reply and things the app does or offers. The app looks
 * things up in the library and the food log itself; neither is sent to the server.
 */
export type AssistantAnswer = {
  reply: string;
  /** Eaten or drunk, ready for the log. `daysAgo` 0 is today; no slot means "by the time of day". */
  food: (FoodEstimate & { slot: MealSlot | null; daysAgo: number }) | null;
  /** Glasses of water to add. */
  water: number;
  /** Items for the grocery list. */
  groceries: string[];
  /** A recipe written for this person, to look at and save. */
  recipe: RecipeDraft | null;
  /** English words to look for among their recipes and in Discover. */
  search: string | null;
  /** They want meals planned: opens the week planner. */
  planWeek: boolean;
  /** They asked how the day is going: the app shows calories and water from the phone. */
  showDay: boolean;
};

/** "water", "a glass of water", "2 glasses of water": known without asking the AI. Null when it isn't that. */
export function parseWater(text: string): number | null {
  const m =
    /^(?:(?:add|log|drank|i drank)\s+)?(?:\+?\s*(\d{1,2}|a|one|two|three|four)\s+)?(?:(?:glass(?:es)?|cups?)(?:\s+of)?\s+)?water[.!]?$/i.exec(
      text.trim(),
    );
  if (!m) return null;
  const words: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4 };
  const n = m[1] ? (words[m[1].toLowerCase()] ?? Number(m[1])) : 1;
  return n >= 1 && n <= 12 ? n : null;
}
