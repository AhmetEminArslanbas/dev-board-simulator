import { useMemo, useState } from 'react';
import { getLang, t } from '@sim/core';
import { PaletteCategory, VISUALS } from './visuals';
import './panels.css';

const CATEGORIES: PaletteCategory[] = ['Kartlar', 'Temel', 'Giriş', 'Sensör', 'Çıkış', 'Ekran', 'Kablosuz'];

const CATEGORY_LABELS: Record<PaletteCategory, string> = {
  Kartlar: t('Kartlar', 'Boards'),
  Temel: t('Temel', 'Basic'),
  Giriş: t('Giriş', 'Input'),
  Sensör: t('Sensör', 'Sensors'),
  Çıkış: t('Çıkış', 'Output'),
  Ekran: t('Ekran', 'Displays'),
  Kablosuz: t('Kablosuz', 'Wireless'),
};

const fold = (s: string) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');

export function Palette({ disabled, onAdd }: { disabled: boolean; onAdd(type: string): void }) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<PaletteCategory>>(new Set());
  const q = fold(query.trim());

  const groups = useMemo(
    () =>
      CATEGORIES.map((category) => ({
        category,
        items: Object.entries(VISUALS)
          .filter(([type, v]) => v.category === category && (!q || fold(`${v.label} ${type}`).includes(q)))
          .sort(([, a], [, b]) => (category === 'Kartlar' ? 0 : a.label.localeCompare(b.label, getLang()))),
      })).filter((g) => g.items.length > 0),
    [q],
  );

  const toggle = (c: PaletteCategory) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });

  const first = groups[0]?.items[0]?.[0];
  return (
    <aside className={`palette ${disabled ? 'disabled' : ''}`} title={disabled ? t('Parça eklemek için simülasyonu durdur', 'Stop simulation to add parts') : ''}>
      <div className="palette-search">
        <input
          type="search"
          placeholder={t('Parça ara…', 'Search parts…')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && first && !disabled) onAdd(first);
            if (e.key === 'Escape') setQuery('');
          }}
        />
      </div>
      {groups.length === 0 && <div className="palette-empty">{t(`“${query}” bulunamadı`, `“${query}” not found`)}</div>}
      {groups.map(({ category, items }) => {
        const closed = !q && collapsed.has(category);
        return (
          <div key={category} className="palette-group">
            <button type="button" className="palette-title palette-toggle" onClick={() => toggle(category)}>
              <span>{closed ? '▸' : '▾'} {CATEGORY_LABELS[category]}</span>
              <span className="palette-count">{items.length}</span>
            </button>
            {!closed &&
              items.map(([type, v]) => (
                <button key={type} disabled={disabled} onClick={() => onAdd(type)} title={t(`${v.label} ekle`, `Add ${v.label}`)}>
                  {v.label}
                </button>
              ))}
          </div>
        );
      })}
    </aside>
  );
}
