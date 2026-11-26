import { afterEach, describe, expect, it } from 'vitest';
import { getLang, isLang, pickLang, setLang, t } from '../src/i18n';

describe('i18n', () => {
  afterEach(() => setLang('tr'));

  it('picks Turkish for a Turkish language or Turkey region, English otherwise', () => {
    expect(pickLang(['tr-TR'])).toBe('tr');
    expect(pickLang(['tr'])).toBe('tr');
    expect(pickLang(['en-US', 'en-TR'])).toBe('tr');
    expect(pickLang(['en-US', 'de-DE'])).toBe('en');
    expect(pickLang([])).toBe('en');
    expect(pickLang(['trk'])).toBe('en');
  });

  it('t() follows the active language', () => {
    expect(t('merhaba', 'hello')).toBe('merhaba');
    setLang('en');
    expect(getLang()).toBe('en');
    expect(t('merhaba', 'hello')).toBe('hello');
  });

  it('isLang accepts only supported codes', () => {
    expect(isLang('tr')).toBe(true);
    expect(isLang('en')).toBe(true);
    expect(isLang('de')).toBe(false);
    expect(isLang(null)).toBe(false);
  });
});
