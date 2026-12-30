import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { axisMoney, inr } from '../state/format.ts';

const PAD = { top: 12, right: 12, bottom: 26, left: 46 };
const HEIGHT = 240;

export interface Series {
  name: string;
  /** Names a --series-N colour. The colour stays with the series, whatever else is drawn. */
  slot: 1 | 2;
  values: readonly number[];
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(240, entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Round tick values covering [min, max]. */
export function ticks(min: number, max: number, count = 4): number[] {
  if (max <= min) return [min];
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  const start = Math.floor(min / step);
  const end = Math.ceil(max / step);
  return Array.from({ length: end - start + 1 }, (_, i) => (start + i) * step);
}

interface FrameProps {
  label: string;
  series: readonly Series[];
  count: number;
  xLabel: (index: number) => string;
  xTick: (index: number) => string;
  yTicks: readonly number[];
  mark: 'line' | 'bar';
  x: (index: number, width: number) => number;
  indexAt: (px: number, width: number) => number;
  children: (scale: {
    x: (i: number) => number;
    y: (v: number) => number;
    active: number | null;
  }) => ReactNode;
}

/** Shared axes, legend, crosshair and tooltip. Arrow keys move the crosshair as the pointer does. */
function Frame(props: FrameProps) {
  const { series, count, yTicks } = props;
  const [ref, width] = useWidth();
  const [chosen, setActive] = useState<number | null>(null);
  const active = chosen === null ? null : Math.min(chosen, count - 1);
  const inner = width - PAD.left - PAD.right;
  const low = yTicks[0] ?? 0;
  const high = yTicks.at(-1) ?? 1;
  const y = (v: number): number =>
    PAD.top + (1 - (v - low) / (high - low || 1)) * (HEIGHT - PAD.top - PAD.bottom);
  const x = (i: number): number => PAD.left + props.x(i, inner);

  const onPointer = (e: PointerEvent<SVGSVGElement>): void => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left - PAD.left;
    setActive(Math.max(0, Math.min(count - 1, props.indexAt(px, inner))));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>): void => {
    const step = { ArrowRight: 1, ArrowLeft: -1, PageDown: 12, PageUp: -12 }[e.key];
    if (e.key === 'Escape') setActive(null);
    if (!step) return;
    e.preventDefault();
    setActive(Math.max(0, Math.min(count - 1, (active ?? (step > 0 ? -1 : count)) + step)));
  };
  const fit = Math.max(1, Math.ceil(count / Math.max(2, Math.floor(inner / 70))));
  // Lines run month by month, so their labels land on whole years once a year fits.
  const labelEvery = props.mark === 'line' && fit > 6 ? Math.ceil(fit / 12) * 12 : fit;

  return (
    <div className="chart" ref={ref}>
      {series.length > 1 && (
        <ul className="legend">
          {series.map((s) => (
            <li key={s.name}>
              <i
                className={`key ${props.mark}`}
                style={{ background: `var(--series-${s.slot})` }}
              />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <div className="plot">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`${props.label}. Use the left and right arrow keys to read values.`}
          tabIndex={0}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
          onKeyDown={onKey}
        >
          {yTicks.map((t) => (
            <g key={t}>
              <line
                className={t === 0 ? 'axis' : 'grid'}
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(t)}
                y2={y(t)}
              />
              <text className="tick" x={PAD.left - 6} y={y(t) + 4} textAnchor="end">
                {axisMoney(t)}
              </text>
            </g>
          ))}
          {Array.from({ length: count }, (_, i) => i)
            .filter((i) => i % labelEvery === 0)
            .map((i) => (
              <text key={i} className="tick" x={x(i)} y={HEIGHT - 8} textAnchor="middle">
                {props.xTick(i)}
              </text>
            ))}
          {props.mark === 'line' && active !== null && (
            <line
              className="cross"
              x1={x(active)}
              x2={x(active)}
              y1={PAD.top}
              y2={HEIGHT - PAD.bottom}
            />
          )}
          {props.children({ x, y, active })}
        </svg>
        {active !== null && (
          <div
            className="tip"
            role="status"
            style={
              x(active) < width / 2 ? { left: x(active) + 12 } : { right: width - x(active) + 12 }
            }
          >
            <span className="note">{props.xLabel(active)}</span>
            {series.map((s) => (
              <span key={s.name} className="tiprow">
                <i style={{ background: `var(--series-${s.slot})` }} />
                <b>{inr(s.values[active] ?? 0)}</b> {s.name}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface ChartProps {
  label: string;
  series: readonly Series[];
  xLabel: (index: number) => string;
  xTick: (index: number) => string;
}

export function LineChart({ series, ...rest }: ChartProps) {
  const count = Math.max(2, ...series.map((s) => s.values.length));
  const all = series.flatMap((s) => s.values);
  return (
    <Frame
      {...rest}
      series={series}
      count={count}
      mark="line"
      yTicks={ticks(Math.min(0, ...all), Math.max(0, ...all))}
      x={(i, w) => (i / (count - 1)) * w}
      indexAt={(px, w) => Math.round((px / w) * (count - 1))}
    >
      {({ x, y, active }) =>
        series.map((s) => {
          const color = `var(--series-${s.slot})`;
          const at = active === null ? undefined : s.values[active];
          return (
            <g key={s.name}>
              <polyline
                fill="none"
                stroke={color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}
              />
              {active !== null && at !== undefined && (
                <circle className="dot" cx={x(active)} cy={y(at)} r={5} fill={color} />
              )}
            </g>
          );
        })
      }
    </Frame>
  );
}

/** Stacked columns. The first series sits on the baseline. */
export function StackedBars({ series, ...rest }: ChartProps) {
  const count = Math.max(1, ...series.map((s) => s.values.length));
  const totals = Array.from({ length: count }, (_, i) =>
    series.reduce((t, s) => t + (s.values[i] ?? 0), 0),
  );
  return (
    <Frame
      {...rest}
      series={series}
      count={count}
      mark="bar"
      yTicks={ticks(0, Math.max(1, ...totals))}
      x={(i, w) => ((i + 0.5) / count) * w}
      indexAt={(px, w) => Math.floor((px / w) * count)}
    >
      {({ x, y, active }) => {
        const band = count > 1 ? x(1) - x(0) : 48;
        const size = Math.max(2, Math.min(24, band - 2));
        return totals.map((_, i) => {
          let base = 0;
          return (
            <g key={i} opacity={active === null || active === i ? 1 : 0.55}>
              {series.map((s, k) => {
                const value = s.values[i] ?? 0;
                const bottom = y(base) - (k > 0 && base > 0 ? 2 : 0);
                base += value;
                const height = bottom - y(base);
                if (height <= 0) return null;
                const last = series.slice(k + 1).every((n) => !(n.values[i] ?? 0));
                const r = last ? Math.min(4, size / 2, height) : 0;
                const left = x(i) - size / 2;
                return (
                  <path
                    key={s.name}
                    fill={`var(--series-${s.slot})`}
                    d={`M${left},${bottom}v${r - height}q0,${-r} ${r},${-r}h${size - 2 * r}q${r},0 ${r},${r}v${height - r}z`}
                  />
                );
              })}
            </g>
          );
        });
      }}
    </Frame>
  );
}
