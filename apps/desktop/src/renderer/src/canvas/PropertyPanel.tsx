import { useEffect, useState } from 'react';
import { getLang, t } from '@sim/core';
import type { PartDef, WireDef } from '@sim/project';
import type { Selection } from './CircuitCanvas';
import type { StateBus } from '../sim/state-bus';
import { PART_DOCS } from './part-docs';
import { PART_DOCS_EN } from './part-docs-en';
import { visualFor } from './visuals';
import './panels.css';

const WIRE_COLORS = ['#3fa34d', '#2f6fde', '#e8a33d', '#9b59b6', '#d9534f', '#16a2b8', '#d62828', '#222222', '#ffffff'];

interface Props {
  selection: Selection;
  /** Running-simulation state frames (used by parts that list live data, e.g. SD card files). */
  bus: StateBus;
  parts: PartDef[];
  wires: WireDef[];
  editable: boolean;
  /** `commit: false` while a slider is being dragged (one undo step per drag). */
  onPropChange(id: string, key: string, value: unknown, commit?: boolean): void;
  /** A live field changed: forward it to the running simulation. */
  onLiveChange(id: string, key: string, value: number): void;
  /** A send box was submitted: forward the text to the running simulation. */
  onTextSend(id: string, key: string, text: string): void;
  onWireColor(index: number, color: string): void;
  onRotate(id: string): void;
  /** Returns false when the new id is invalid or already used. */
  onRename(id: string, newId: string): boolean;
  onDelete(): void;
  onClose(): void;
}

const CloseButton = ({ onClose }: { onClose(): void }) => (
  <button className="pp-close" title={t('Kapat', 'Close')} onClick={onClose}>
    ×
  </button>
);

function SendBox({ disabled, onSend }: { disabled: boolean; onSend(text: string): void }) {
  const [text, setText] = useState('');
  const send = () => text && onSend(text);
  return (
    <span className="pp-text">
      <input
        type="text"
        value={text}
        placeholder={disabled ? t('Önce çalıştır', 'Run first') : ''}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && send()}
      />
      <button type="button" disabled={disabled} onClick={send}>
        {t('Gönder', 'Send')}
      </button>
    </span>
  );
}

/** "Ne işe yarar / Nasıl bağlanır / Örnek kod / Dikkat" for the selected part (collapsed by default). */
function PartDocView({ type }: { type: string }) {
  const doc = (getLang() === 'en' ? PART_DOCS_EN : PART_DOCS)[type] ?? PART_DOCS[type];
  if (!doc) return null;
  return (
    <details className="part-doc">
      <summary>{t('ℹ Bilgi: ne işe yarar, nasıl bağlanır', 'ℹ Info: purpose & wiring')}</summary>
      <h4>{t('Ne işe yarar', 'What it does')}</h4>
      <p>{doc.purpose}</p>
      {doc.wiring.length > 0 && (
        <>
          <h4>{t('Nasıl bağlanır', 'How to wire')}</h4>
          <table>
            <tbody>
              {doc.wiring.map((w) => (
                <tr key={w.pin}>
                  <td>
                    <b>{w.pin}</b>
                  </td>
                  <td>{w.connect}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <h4 className="doc-code-title">
        {t('Örnek kod', 'Example code')}
        <CopyButton text={doc.code} />
      </h4>
      <pre>{doc.code}</pre>
      {doc.caution.length > 0 && (
        <>
          <h4>{t('Dikkat', 'Caution')}</h4>
          <ul>
            {doc.caution.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}

interface SdFile {
  name: string;
  size: number;
}

function SdFileList({ partId, bus }: { partId: string; bus: StateBus }) {
  const [files, setFiles] = useState<SdFile[]>([]);
  useEffect(
    () =>
      bus.subscribe((frame) => {
        const next = frame.parts[partId]?.files as SdFile[] | undefined;
        if (next) setFiles((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      }),
    [bus, partId],
  );
  return (
    <div className="pp-row" style={{ display: 'block' }}>
      <div>{t('Kök dizindeki dosyalar', 'Files in root directory')}</div>
      {files.length === 0 ? (
        <div className="muted">{t('Dosya yok (simülasyon çalışırken güncellenir)', 'No files (updates while running)')}</div>
      ) : (
        <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
          {files.map((f) => (
            <li key={f.name}>
              {f.name} <span className="muted">{f.size} B</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const decimalsOf = (step: number) => {
  const text = String(step);
  return text.includes('.') ? text.length - text.indexOf('.') - 1 : 0;
};

/** Slider plus a typed number box, -/+ nudges (Shift = 10 steps) and reset; clamps to the part's real range. */
function RangeField({
  value,
  min,
  max,
  step,
  fallback,
  unit,
  log,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  fallback: number;
  unit?: string;
  log?: boolean;
  onChange(v: number, commit: boolean): void;
}) {
  const decimals = decimalsOf(step);
  const clamp = (v: number) => Math.min(max, Math.max(min, Number((Math.round(v / step) * step).toFixed(decimals))));
  // Log sliders map 0..1000 onto log(1 + v - min) so both small and huge values are reachable.
  const span = Math.log1p(max - min);
  const toSlider = (v: number) => (log ? Math.round((Math.log1p(Math.max(0, v - min)) / span) * 1000) : v);
  const fromSlider = (p: number) => (log ? clamp(min + Math.expm1((p / 1000) * span)) : p);
  const [draft, setDraft] = useState<string | null>(null);
  const nudge = (dir: number, big: boolean) => onChange(clamp(value + dir * step * (big ? 10 : 1)), true);
  const commitDraft = () => {
    if (draft === null) return;
    const n = Number(draft.replace(',', '.'));
    setDraft(null);
    if (Number.isFinite(n)) onChange(clamp(n), true);
  };
  return (
    <span className="pp-range" onClick={(e) => e.preventDefault()}>
      <input
        type="range"
        min={log ? 0 : min}
        max={log ? 1000 : max}
        step={log ? 1 : step}
        value={toSlider(value)}
        title={t(`${min} … ${max} ${unit ?? ''} (çift tık: varsayılan)`, `${min} … ${max} ${unit ?? ''} (double-click: default)`)}
        onChange={(e) => onChange(fromSlider(Number(e.target.value)), false)}
        onPointerUp={(e) => onChange(fromSlider(Number((e.target as HTMLInputElement).value)), true)}
        onKeyUp={(e) => onChange(fromSlider(Number((e.target as HTMLInputElement).value)), true)}
        onDoubleClick={() => onChange(clamp(fallback), true)}
      />
      <span className="pp-fine">
        <button type="button" tabIndex={-1} title={t('Azalt (Shift: ×10)', 'Decrease (Shift: ×10)')} onClick={(e) => nudge(-1, e.shiftKey)}>
          −
        </button>
        <input
          type="text"
          inputMode="decimal"
          value={draft ?? value.toFixed(decimals)}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') setDraft(null);
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              setDraft(null);
              nudge(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
            }
          }}
        />
        <button type="button" tabIndex={-1} title={t('Artır (Shift: ×10)', 'Increase (Shift: ×10)')} onClick={(e) => nudge(1, e.shiftKey)}>
          +
        </button>
      </span>
      <span className="pp-unit">{unit}</span>
    </span>
  );
}

export function PropertyPanel({
  selection,
  bus,
  parts,
  wires,
  editable,
  onPropChange,
  onLiveChange,
  onTextSend,
  onWireColor,
  onRotate,
  onRename,
  onDelete,
  onClose,
}: Props) {
  if (selection.kind === 'wire') {
    const wire = wires[selection.index];
    if (!wire) return null;
    return (
      <div className="property-panel">
        <CloseButton onClose={onClose} />
        <div className="pp-title">{t('Tel', 'Wire')}</div>
        <div className="pp-row muted">
          {wire.from} ↔ {wire.to}
        </div>
        <div className="pp-row swatches">
          {WIRE_COLORS.map((c) => (
            <button
              key={c}
              className={`swatch ${wire.color === c ? 'active' : ''}`}
              style={{ background: c }}
              disabled={!editable}
              onClick={() => onWireColor(selection.index, c)}
            />
          ))}
        </div>
        <button className="danger" disabled={!editable} onClick={onDelete}>
          {t('Teli sil', 'Delete wire')}
        </button>
      </div>
    );
  }

  const part = parts.find((p) => p.id === selection.id);
  if (!part) return null;
  const visual = visualFor(part);
  const values = part.props ?? {};
  return (
    <div className="property-panel">
      <CloseButton onClose={onClose} />
      <div className="pp-title">
        {visual?.label ?? part.type} <span className="muted">({part.id})</span>
      </div>
      <label className="pp-row">
        <span title={t('Kodda ve tellerde kullanılan ad; kartlarda sketch dosyasının adı da olur (tx → tx.ino)', 'Name used in wires and code; for boards also the sketch file name (tx → tx.ino)')}>
          {t('Ad (ID)', 'Name (ID)')}
        </span>
        <span className="pp-text">
          <input
            type="text"
            disabled={!editable}
            defaultValue={part.id}
            key={'id.' + part.id}
            onBlur={(e) => {
              const next = e.target.value.trim();
              if (next !== part.id && !onRename(part.id, next)) {
                e.target.value = part.id;
                window.alert(t('Ad harfle başlamalı, yalnız harf/rakam/_/- içermeli ve başka parçada kullanılmamalı.', 'The name must start with a letter, contain only letters/digits/_/- and be unique.'));
              }
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </span>
      </label>
      {visual?.fields?.map((field) => {
        const value = values[field.key] ?? field.default;
        const disabled = !editable && !field.live;
        const setLive = (v: number | boolean, commit: boolean) => {
          onPropChange(part.id, field.key, v, commit);
          if (field.live) onLiveChange(part.id, field.key, Number(v));
        };
        return (
          <label key={field.key} className="pp-row">
            <span>{field.label}</span>
            {field.kind === 'range' && (
              <RangeField
                value={Number(value)}
                min={field.min ?? 0}
                max={field.max ?? 100}
                step={field.step ?? 1}
                fallback={Number(field.default)}
                unit={field.unit}
                log={field.log}
                onChange={setLive}
              />
            )}
            {field.kind === 'select' && (
              <select disabled={disabled} value={String(value)} onChange={(e) => onPropChange(part.id, field.key, e.target.value)}>
                {field.options!.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            )}
            {field.kind === 'number' && (
              <span className="pp-number">
                <input
                  type="number"
                  min={0}
                  disabled={disabled}
                  defaultValue={Number(value)}
                  key={`${part.id}.${field.key}.${value}`}
                  onBlur={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n > 0 && n !== value) onPropChange(part.id, field.key, n);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
                {field.unit}
              </span>
            )}
            {field.kind === 'text' &&
              (field.live ? (
                <SendBox disabled={editable} onSend={(text) => onTextSend(part.id, field.key, text)} />
              ) : (
                <span className="pp-text">
                  <input
                    type="text"
                    disabled={disabled}
                    defaultValue={String(value)}
                    key={`${part.id}.${field.key}.${value}`}
                    onBlur={(e) => e.target.value !== value && onPropChange(part.id, field.key, e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                  />
                </span>
              ))}
            {field.kind === 'checkbox' && (
              <input
                type="checkbox"
                disabled={disabled}
                checked={Boolean(value)}
                onChange={(e) => setLive(e.target.checked, true)}
              />
            )}
          </label>
        );
      })}
      {part.type === 'sd-card' && <SdFileList partId={part.id} bus={bus} />}
      <PartDocView type={part.type} />
      <div className="pp-actions">
        <button disabled={!editable} onClick={() => onRotate(part.id)}>
          {t('⟳ Döndür (R)', '⟳ Rotate (R)')}
        </button>
        <button className="danger" disabled={!editable} onClick={onDelete}>
          {t('Sil (Del)', 'Delete (Del)')}
        </button>
      </div>
      {!editable && (
        <div className="pp-row muted">
          {visual?.fields?.some((f) => f.live) ? t('Kaydırıcılar çalışırken de değişir; diğer ayarlar için durdur.', 'Sliders work while running; stop to change other settings.') : t('Düzenlemek için simülasyonu durdur.', 'Stop simulation to edit.')}
        </div>
      )}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void window.api.copyText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <button type="button" className="copy-code" onClick={copy} title={t('Örnek kodu panoya kopyala', 'Copy example code to clipboard')}>
      {copied ? t('✓ Kopyalandı', '✓ Copied') : t('📋 Kopyala', '📋 Copy')}
    </button>
  );
}
