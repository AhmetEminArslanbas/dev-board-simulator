/** UI / diagnostic language. Chosen once at startup; a change reloads the app, so plain module state is enough. */
export type Lang = 'tr' | 'en';

let current: Lang = 'tr';

export function setLang(lang: Lang): void {
  current = lang;
}

export function getLang(): Lang {
  return current;
}

/** Returns the text for the active language; both variants are written inline at the call site. */
export function t(tr: string, en: string): string {
  return current === 'en' ? en : tr;
}

/** Turkish when any OS language is Turkish or the region is Turkey (e.g. "tr", "tr-TR", "en-TR"); English otherwise. */
export function pickLang(locales: readonly string[]): Lang {
  return locales.some((l) => /^tr\b/i.test(l) || /[-_]tr$/i.test(l)) ? 'tr' : 'en';
}

export function isLang(value: unknown): value is Lang {
  return value === 'tr' || value === 'en';
}
