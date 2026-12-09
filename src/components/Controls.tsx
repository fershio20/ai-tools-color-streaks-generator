import { memo } from 'react';
import { adjustedHsl, hslCss } from '../engine/color';
import { PALETTES, SCHEMA, type Control, type Params } from '../params';

interface Props {
  params: Params;
  onChange: (key: keyof Params, value: number | string) => void;
}

function fmt(c: Extract<Control, { kind: 'range' }>, v: number) {
  const digits = c.step >= 1 ? 0 : c.step >= 0.1 ? 1 : c.step >= 0.01 ? 2 : 3;
  return v.toFixed(digits) + (c.unit ?? '');
}

export const Controls = memo(function Controls({ params, onChange }: Props) {
  return (
    <div>
      {SCHEMA.map(([group, items]) => (
        <details key={group} open>
          <summary>{group}</summary>
          {items.map((c) => {
            const id = 'c-' + c.key;
            if (c.kind === 'select') {
              return (
                <div key={c.key}>
                  <div className="row">
                    <label htmlFor={id}>{c.label}</label>
                    <select id={id} value={String(params[c.key])} onChange={(e) => onChange(c.key, e.target.value)}>
                      {c.options.map((o) => <option key={o}>{o}</option>)}
                    </select>
                  </div>
                  {c.key === 'palette' && (
                    <div className="sw" aria-hidden="true">
                      {PALETTES[params.palette].map((_, i) => <i key={i} style={{ background: hslCss(adjustedHsl(params, i)) }} />)}
                    </div>
                  )}
                </div>
              );
            }
            const v = params[c.key] as number;
            const pct = ((v - c.min) / (c.max - c.min)) * 100;
            return (
              <div className="row" key={c.key}>
                <label htmlFor={id}>{c.label}</label>
                <input
                  id={id} type="range" min={c.min} max={c.max} step={c.step} value={v}
                  style={{ '--p': pct + '%' } as React.CSSProperties}
                  onChange={(e) => onChange(c.key, +e.target.value)}
                />
                <output htmlFor={id}>{fmt(c, v)}</output>
              </div>
            );
          })}
        </details>
      ))}
    </div>
  );
});
