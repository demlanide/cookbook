import type { Lang } from './languages';

/** Short names of a thousand and a million. Hermes ignores Intl's own `notation: 'compact'` on iOS. */
const SHORT: Partial<Record<Lang, [thousand: string, million: string]>> = {
  es: [' mil', ' M'],
  'pt-BR': [' mil', ' mi'],
  fr: [' k', ' M'],
  de: [' Tsd.', ' Mio.'],
  it: ['mila', ' Mln'],
  nl: ['K', ' mln.'],
  sv: [' tn', ' mn'],
  da: [' t', ' mio.'],
  nb: ['k', ' mill.'],
  fi: [' t.', ' milj.'],
  pl: [' tys.', ' mln'],
  cs: [' tis.', ' mil.'],
  tr: [' B', ' Mn'],
  ru: [' тыс.', ' млн'],
  uk: [' тис.', ' млн'],
};
/** Counted in ten thousands. */
const MYRIAD: Partial<Record<Lang, string>> = { ja: '万', ko: '만', 'zh-Hans': '万', 'zh-Hant': '萬' };

/** 1,100,000 as "1.1M", "1,1 млн" or "110万"; one decimal below ten. `null` for numbers short enough already. */
export function shortCount(n: number, lang: Lang): string | null {
  const write = (x: number) =>
    (x < 10 ? Math.floor(x * 10) / 10 : Math.floor(x)).toLocaleString(lang, { maximumFractionDigits: 1 });
  const myriad = MYRIAD[lang];
  if (myriad) return n >= 10_000 ? write(n / 10_000) + myriad : null;
  const [thousand, million] = SHORT[lang] ?? ['K', 'M'];
  if (n >= 1_000_000) return write(n / 1_000_000) + million;
  return n >= 1_000 ? write(n / 1_000) + thousand : null;
}
