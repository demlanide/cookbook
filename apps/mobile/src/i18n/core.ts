import type { Lang } from './languages';
import { pluralForm, pluralForms } from './plural';

/** English text → its translation; for texts with a count, one per plural form. */
export type Catalog = Record<string, string | string[]>;
export type Vars = Record<string, string | number>;

const fill = (text: string, vars?: Vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all)) : text;

/** The translator for one language. A text the catalog doesn't have stays English. */
export function translator(lang: Lang, catalog: Catalog) {
  /** t('Save {name}', { name }) */
  const t = (text: string, vars?: Vars): string => {
    const found = catalog[text];
    return fill(typeof found === 'string' && found ? found : text, vars);
  };
  /** tn(3, '{n} recipe', '{n} recipes'): the right form for the count, with {n} written the local way. */
  const tn = (n: number, one: string, many: string, vars?: Vars): string => {
    const forms = catalog[many];
    const at = Array.isArray(forms) ? forms[pluralForms(lang).indexOf(pluralForm(lang, n))] : undefined;
    return fill(at || (n === 1 ? one : many), { n: n.toLocaleString(lang), ...vars });
  };
  return { t, tn };
}
