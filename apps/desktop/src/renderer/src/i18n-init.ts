import { getLang, isLang, pickLang, setLang, type Lang } from '@sim/core';

const STORAGE_KEY = 'sim-lang';

// Runs before any other renderer module so module-level labels are built in the chosen language.
const saved = localStorage.getItem(STORAGE_KEY);
setLang(isLang(saved) ? saved : pickLang(window.api?.systemLocales ?? navigator.languages ?? []));
document.documentElement.lang = getLang(); // CSS uppercase follows it (Turkish turns i into İ)
window.api?.setLang(getLang());

/** Stores the choice and reloads, so every label (including module-level tables) is rebuilt in the new language. */
export function changeLanguage(lang: Lang): void {
  localStorage.setItem(STORAGE_KEY, lang);
  location.reload();
}
