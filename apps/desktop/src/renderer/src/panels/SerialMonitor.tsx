import { useEffect, useRef, useState } from 'react';
import { t } from '@sim/core';
import { MONITOR_BAUDS } from './serial-format';

const LINE_ENDINGS = [
  { label: t('Satır sonu yok', 'No line ending'), value: '' },
  { label: t('Satır başı (\\r)', 'Carriage return (\\r)'), value: '\r' },
  { label: t('Yeni satır (\\n)', 'Newline (\\n)'), value: '\n' },
  { label: 'CR + LF (\\r\\n)', value: '\r\n' },
];

interface Props {
  boards: string[];
  output: Record<string, string>;
  onSend(boardId: string, text: string): void;
  onClear(): void;
  /** 0 = follow the sketch's Serial.begin() rate. */
  baud: number;
  onBaudChange(baud: number): void;
  /** Rate the sketch configured (0 = not begun / unknown). */
  sketchBaud: number;
  timestamps: boolean;
  onTimestampsChange(on: boolean): void;
}

export function SerialMonitor({ boards, output, onSend, onClear, baud, onBaudChange, sketchBaud, timestamps, onTimestampsChange }: Props) {
  const [board, setBoard] = useState(boards[0] ?? '');
  const [input, setInput] = useState('');
  const [ending, setEnding] = useState('\n');
  const [autoScroll, setAutoScroll] = useState(true);
  const pre = useRef<HTMLPreElement>(null);
  const current = boards.includes(board) ? board : boards[0] ?? '';
  const text = output[current] ?? '';

  useEffect(() => {
    if (autoScroll && pre.current) pre.current.scrollTop = pre.current.scrollHeight;
  }, [text, autoScroll]);

  const submit = () => {
    if (!current) return;
    onSend(current, input + ending);
    setInput('');
  };

  const mismatch = baud !== 0 && sketchBaud !== 0 && baud !== sketchBaud;

  return (
    <div className="serial">
      {mismatch && (
        <div className="serial-warn">
          {t(
            `Monitör ${baud} baud, çizim Serial.begin(${sketchBaud}) kullanıyor → okunaksız karakterler. Hızı ${sketchBaud} yap ya da "Otomatik" seç.`,
            `Monitor is ${baud} baud, sketch uses Serial.begin(${sketchBaud}) → garbled output. Set rate to ${sketchBaud} or select "Auto".`,
          )}
        </div>
      )}
      <pre ref={pre} className="serial-output">
        {text.replace(/\r\n/g, '\n')}
      </pre>
      <div className="serial-input">
        {boards.length > 1 && (
          <select value={current} onChange={(e) => setBoard(e.target.value)}>
            {boards.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        )}
        <input
          value={input}
          placeholder={t('Karta gönderilecek metin (Enter)', 'Text to send to board (Enter)')}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        <select value={ending} onChange={(e) => setEnding(e.target.value)}>
          {LINE_ENDINGS.map((l) => (
            <option key={l.label} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)} /> {t('Otomatik kaydır', 'Auto-scroll')}
        </label>
        <select value={baud} title={t('Monitör baud hızı', 'Monitor baud rate')} onChange={(e) => onBaudChange(Number(e.target.value))}>
          <option value={0}>{t('Otomatik', 'Auto')}{sketchBaud ? ` (${sketchBaud} baud)` : ''}</option>
          {MONITOR_BAUDS.map((b) => (
            <option key={b} value={b}>
              {b} baud
            </option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={timestamps} onChange={(e) => onTimestampsChange(e.target.checked)} /> {t('Zaman damgası', 'Timestamps')}
        </label>
        <button onClick={onClear}>{t('Temizle', 'Clear')}</button>
      </div>
    </div>
  );
}
