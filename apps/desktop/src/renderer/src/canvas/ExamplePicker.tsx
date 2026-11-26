import { useEffect, useMemo, useRef, useState } from 'react';
import { getLang, t } from '@sim/core';
import type { ExampleInfo } from '../../../shared/api';

const ORDER = ['Başlangıç', 'Sensörler', 'Ekranlar', 'Motorlar', 'Kablosuz', 'Haberleşme', 'ESP32', 'Pico'];

const CATEGORY_LABELS: Record<string, string> = {
  Başlangıç: t('Başlangıç', 'Getting Started'),
  Sensörler: t('Sensörler', 'Sensors'),
  Ekranlar: t('Ekranlar', 'Displays'),
  Motorlar: t('Motorlar', 'Motors'),
  Kablosuz: t('Kablosuz', 'Wireless'),
  Haberleşme: t('Haberleşme', 'Communication'),
};

const DIFFICULTY_LABELS: Record<string, string> = {
  Başlangıç: t('Başlangıç', 'Beginner'),
  Kolay: t('Kolay', 'Easy'),
  Orta: t('Orta', 'Medium'),
  İleri: t('İleri', 'Advanced'),
  Zor: t('Zor', 'Hard'),
};

const fold = (s: string) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
const rank = (c: string) => (ORDER.includes(c) ? ORDER.indexOf(c) : ORDER.length);

export function ExamplePicker({ examples, onPick }: { examples: ExampleInfo[]; onPick(id: string): void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const root = useRef<HTMLDivElement>(null);
  const q = fold(query.trim());

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const groups = useMemo(() => {
    const map = new Map<string, ExampleInfo[]>();
    for (const ex of examples) {
      if (q && !fold(`${ex.title} ${ex.id} ${ex.category} ${CATEGORY_LABELS[ex.category] ?? ''}`).includes(q)) continue;
      map.set(ex.category, [...(map.get(ex.category) ?? []), ex]);
    }
    return [...map.entries()].sort(([a], [b]) => rank(a) - rank(b) || (CATEGORY_LABELS[a] ?? a).localeCompare(CATEGORY_LABELS[b] ?? b, getLang()));
  }, [examples, q]);

  const toggle = (c: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });

  const pick = (id: string) => {
    setOpen(false);
    setQuery('');
    onPick(id);
  };

  const first = groups[0]?.[1][0]?.id;
  return (
    <div className="example-picker" ref={root}>
      <button type="button" className="example-trigger" onClick={() => setOpen((o) => !o)}>
        {t('Örnekler… ▾', 'Examples… ▾')}
      </button>
      {open && (
        <div className="example-popover">
          <input
            autoFocus
            type="search"
            placeholder={t('Örnek ara…', 'Search examples…')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && first) pick(first);
              if (e.key === 'Escape') setOpen(false);
            }}
          />
          <div className="example-list">
            {groups.length === 0 && <div className="palette-empty">{t(`“${query}” bulunamadı`, `“${query}” not found`)}</div>}
            {groups.map(([category, items]) => {
              const closed = !q && collapsed.has(category);
              return (
                <div key={category}>
                  <button type="button" className="palette-title palette-toggle example-cat" onClick={() => toggle(category)}>
                    <span>{closed ? '▸' : '▾'} {CATEGORY_LABELS[category] ?? category}</span>
                    <span className="palette-count">{items.length}</span>
                  </button>
                  {!closed &&
                    items.map((ex) => (
                      <button key={ex.id} type="button" className="example-item" onClick={() => pick(ex.id)} title={ex.id}>
                        <span className="example-title">{ex.title}</span>
                        {ex.difficulty && <span className={`diff-badge diff-${fold(ex.difficulty)}`}>{DIFFICULTY_LABELS[ex.difficulty] ?? ex.difficulty}</span>}
                      </button>
                    ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
