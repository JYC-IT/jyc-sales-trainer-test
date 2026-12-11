import { useLanguage } from '../i18n/LanguageContext';
import type { Translations } from '../i18n/translations';

/** Traduce una clave del quiz y reemplaza marcadores {nombre} por valores. */
export function useQuizText() {
  const { t, language } = useLanguage();
  const text = (key: keyof Translations, values: Record<string, string | number> = {}): string =>
    Object.entries(values).reduce((acc, [name, value]) => acc.split(`{${name}}`).join(String(value)), t(key));
  /** "1 día hábil" / "3 días hábiles" */
  const days = (n: number): string => (n === 1 ? t('quiz_day_one') : text('quiz_days', { n }));
  return { text, days, language };
}
