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
  // Japanese and Korean put the unit first: "大さじ2", "큰술 2", "約200g".
  const s = input
    .trim()
    .replace(/,/g, '.')
    .replace(/^(?:約|약)\s*(?=\d)/, '')
    .replace(
      /^([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+)\s*(\d[\d./]*|[¼½¾⅓⅔⅛⅜⅝⅞])$/u,
      '$2 $1',
    );
  const m = s.match(/^(\d+(?:\.\d+)?)?(?:\s*([¼½¾⅓⅔⅛⅜⅝⅞]))?(?:\s+(\d+)\/(\d+)|\/(\d+))?\s*(.*)$/);
  if (!m || (!m[1] && !m[2])) return { quantity: null, unit: s };
  let q = m[1] ? Number(m[1]) : 0;
  if (m[2]) q += UNICODE_FRACTIONS[m[2]];
  if (m[3] && m[4] && Number(m[4]) !== 0) q += Number(m[3]) / Number(m[4]);
  // "1/2 cup": the first number was the numerator.
  if (m[5] && m[1] && Number(m[5]) !== 0) q = Number(m[1]) / Number(m[5]);
  return q > 0 ? { quantity: q, unit: m[6].trim() } : { quantity: null, unit: s };
}

/** Time words in the languages recipes come in. The longer ones first, so "minutes" isn't read as "m". */
const TIME_WORDS: [seconds: number, words: string][] = [
  [
    3600,
    'hours?|hrs?|horas?|heures?|stunden?|std|ore|ora|uur|uren|timmar|timme|timer|time|tuntia|tunnin|tunti|godzin[ayę]?|godz|hodin[ayu]?|hod|saat|часов|часа|час|годин[аиу]?|год|時間|시간|小时|小時|h|ч',
  ],
  [
    60,
    'minutes?|mins?|minutos?|minuten?|minut[aeoiyu]?|minuter|minutter|minutt|minuuttia|minuutin|minuutti|minuti|dakika|dk|минут[аыу]?|мин|хвилин[аиу]?|хв|分钟|分鐘|分間|分|분|m',
  ],
  [
    1,
    'seconds?|secs?|segundos?|secondes?|sekunden?|sek|secondi|seconden|sekunder|sekuntia|sekund[ay]?|saniye|sn|секунд[аыу]?|сек|秒間|秒钟|秒鐘|秒|초|s',
  ],
];
const TIME = new RegExp(
  `(\\d+(?:[.,]\\d+)?)(?:\\s*(?:-|–|—|~|〜|to|bis|à|a|til|till|до)\\s*(\\d+(?:[.,]\\d+)?))?\\s*(?:${TIME_WORDS.map(([, w]) => `(${w})`).join('|')})(?!\\p{Script=Latin}|\\p{Script=Cyrillic})`,
  'iu',
);

/**
 * Finds a cooking time in a step so cook mode can offer a timer: "Bake for 20 minutes",
 * "simmer 10–12 min" (uses the upper bound), "варите 1 час", "20分煮る". Returns seconds or null.
 */
export function findStepTimer(text: string): number | null {
  const m = text.match(TIME);
  if (!m) return null;
  const n = Number((m[2] ?? m[1]).replace(',', '.'));
  const unit = TIME_WORDS.find((_, i) => m[3 + i]);
  if (!unit || !Number.isFinite(n) || n <= 0) return null;
  const seconds = Math.round(n * unit[0]);
  return seconds >= 30 ? seconds : null;
}
