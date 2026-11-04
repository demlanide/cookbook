const UNICODE_FRACTIONS: Record<string, number> = {
  '¼': 0.25,
  '½': 0.5,
  '¾': 0.75,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875,
};

/**
 * Reads the amount field of the recipe editor: "2", "1½ cup", "1 1/2 cups", "0.5 kg",
 * "2 × 150 g". Text without a leading number ("to taste", "a pinch") has no quantity.
 */
export function parseAmount(input: string): { quantity: number | null; unit: string } {
  const s = input.trim().replace(/,/g, '.');
  const m = s.match(/^(\d+(?:\.\d+)?)?(?:\s*([¼½¾⅓⅔⅛⅜⅝⅞]))?(?:\s+(\d+)\/(\d+)|\/(\d+))?\s*(.*)$/);
  if (!m || (!m[1] && !m[2])) return { quantity: null, unit: s };
  let q = m[1] ? Number(m[1]) : 0;
  if (m[2]) q += UNICODE_FRACTIONS[m[2]];
  if (m[3] && m[4] && Number(m[4]) !== 0) q += Number(m[3]) / Number(m[4]);
  // "1/2 cup": the first number was the numerator.
  if (m[5] && m[1] && Number(m[5]) !== 0) q = Number(m[1]) / Number(m[5]);
  return q > 0 ? { quantity: q, unit: m[6].trim() } : { quantity: null, unit: s };
}

const UNIT_SECONDS: [RegExp, number][] = [
  [/^h(ou)?rs?$|^h$/i, 3600],
  [/^min(ute)?s?$|^m$/i, 60],
  [/^sec(ond)?s?$|^s$/i, 1],
];

/**
 * Finds a cooking time in a step so cook mode can offer a timer: "Bake for 20 minutes",
 * "simmer 10–12 min" (uses the upper bound), "rest 1 hour". Returns seconds or null.
 */
export function findStepTimer(text: string): number | null {
  const m = text.match(
    /(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:[.,]\d+)?))?\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/i,
  );
  if (!m) return null;
  const n = Number((m[2] ?? m[1]).replace(',', '.'));
  const unit = UNIT_SECONDS.find(([re]) => re.test(m[3]));
  if (!unit || !Number.isFinite(n) || n <= 0) return null;
  const seconds = Math.round(n * unit[1]);
  return seconds >= 30 ? seconds : null;
}
