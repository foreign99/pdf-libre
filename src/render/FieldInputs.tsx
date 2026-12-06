import React from 'react';
import type { FieldInfo, FieldValue } from '../state/doc-state';
import { pdfRectToViewport, type ViewportLike } from '../geometry';

interface FieldInputsProps {
  fields: FieldInfo[];
  sourcePageIndex: number;
  viewport: ViewportLike;
  values: Record<string, FieldValue>;
  interactive: boolean;
  onChange: (fieldName: string, value: FieldValue) => void;
}

export const FieldInputs: React.FC<FieldInputsProps> = ({
  fields,
  sourcePageIndex,
  viewport,
  values,
  interactive,
  onChange,
}) => {
  const widgetsOnPage = fields.flatMap((field) =>
    field.widgets
      .filter((w) => w.pageIndex === sourcePageIndex)
      .map((widget, idx) => ({ field, widget, idx })),
  );

  if (widgetsOnPage.length === 0) return null;

  return (
    <div
      className="absolute inset-0"
      style={{ pointerEvents: interactive ? 'auto' : 'none' }}
    >
      {widgetsOnPage.map(({ field, widget, idx }) => {
        const box = pdfRectToViewport(viewport, widget.rect);
        const value = Object.hasOwn(values, field.name)
          ? values[field.name]
          : field.initialValue;
        const baseStyle: React.CSSProperties = {
          position: 'absolute',
          left: box.left,
          top: box.top,
          width: Math.max(12, box.width),
          height: Math.max(12, box.height),
        };

        const key = `${field.name}:${idx}`;

        if (field.kind === 'text') {
          const strVal = typeof value === 'string' ? value : '';
          const fontSize = Math.max(10, Math.min(16, field.multiline ? 12 : box.height * 0.62));
          if (field.multiline) {
            return (
              <textarea
                key={key}
                aria-label={field.name}
                value={strVal}
                onChange={(e) => onChange(field.name, e.target.value)}
                style={{ ...baseStyle, fontSize }}
                className="resize-none rounded-[2px] border border-[oklch(41%_0.11_190_/_0.30)] bg-[var(--patina-tint)] px-1.5 py-1 text-[var(--ink)] outline-none transition-colors hover:bg-[var(--patina-tint-hover)] focus:border-[var(--patina-ink)] focus:bg-white focus:ring-2 focus:ring-[oklch(41%_0.11_190_/_0.18)]"
              />
            );
          }
          return (
            <input
              key={key}
              type="text"
              aria-label={field.name}
              value={strVal}
              onChange={(e) => onChange(field.name, e.target.value)}
              style={{ ...baseStyle, fontSize }}
              className="rounded-[2px] border border-[oklch(41%_0.11_190_/_0.30)] bg-[var(--patina-tint)] px-1.5 text-[var(--ink)] outline-none transition-colors hover:bg-[var(--patina-tint-hover)] focus:border-[var(--patina-ink)] focus:bg-white focus:ring-2 focus:ring-[oklch(41%_0.11_190_/_0.18)]"
            />
          );
        }

        if (field.kind === 'checkbox') {
          const checked = Boolean(value);
          return (
            <label
              key={key}
              style={baseStyle}
              className="flex cursor-pointer items-center justify-center rounded-[2px] border border-[oklch(41%_0.11_190_/_0.35)] bg-[var(--patina-tint)] transition-colors hover:bg-[var(--patina-tint-hover)]"
            >
              <input
                type="checkbox"
                aria-label={field.name}
                checked={checked}
                onChange={(e) => onChange(field.name, e.target.checked)}
                className="h-3/4 w-3/4 cursor-pointer accent-[var(--ink)]"
              />
            </label>
          );
        }

        if (field.kind === 'radio') {
          const optionVal = widget.exportValue ?? field.options?.[idx] ?? '';
          const checked = value === optionVal;
          return (
            <label
              key={key}
              style={baseStyle}
              className="flex cursor-pointer items-center justify-center rounded-full border border-[oklch(41%_0.11_190_/_0.35)] bg-[var(--patina-tint)] transition-colors hover:bg-[var(--patina-tint-hover)]"
            >
              <input
                type="radio"
                name={`radio:${field.name}`}
                aria-label={`${field.name} ${optionVal}`}
                checked={checked}
                onChange={() => onChange(field.name, optionVal)}
                className="h-3/4 w-3/4 cursor-pointer accent-[var(--ink)]"
              />
            </label>
          );
        }

        if (field.kind === 'dropdown') {
          const strVal = typeof value === 'string' ? value : '';
          const fontSize = Math.max(10, Math.min(14, box.height * 0.58));
          return (
            <select
              key={key}
              aria-label={field.name}
              value={strVal}
              onChange={(e) => onChange(field.name, e.target.value)}
              style={{ ...baseStyle, fontSize }}
              className="cursor-pointer rounded-[2px] border border-[oklch(41%_0.11_190_/_0.30)] bg-[var(--patina-tint)] px-1 text-[var(--ink)] outline-none transition-colors hover:bg-[var(--patina-tint-hover)] focus:border-[var(--patina-ink)] focus:bg-white focus:ring-2 focus:ring-[oklch(41%_0.11_190_/_0.18)]"
            >
              <option value="">—</option>
              {(field.options ?? []).map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          );
        }

        return null;
      })}
    </div>
  );
};
