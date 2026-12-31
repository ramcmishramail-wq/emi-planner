import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { axisMoney, inr, pct } from '../state/format.ts';
import { valueTicks, type Tick } from './ticks.ts';

/** How values are written beside the chart and in the tooltip. */
const UNITS = {
  money: { axis: axisMoney, value: inr },
  percent: { axis: pct, value: pct },
  days: { axis: String, value: (days: number) => `${days} day${days === 1 ? '' : 's'}` },
};

/** Room for one label under the chart, in pixels. */
const LABEL_WIDTH = 62;
const PAD = { top: 12, right: 28, bottom: 26, left: 46 };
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

interface FrameProps {
  label: string;
  series: readonly Series[];
  unit?: keyof typeof UNITS;
  count: number;
  xLabel: (index: number) => string;
  /** Labels under the chart, given how many fit. */
  xTicks: (most: number) => Tick[];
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
  const unit = UNITS[props.unit ?? 'money'];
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
  const labels = props.xTicks(Math.floor(inner / LABEL_WIDTH));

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
                {unit.axis(t)}
              </text>
            </g>
          ))}
          {labels.map(({ index, text }) => (
            <text key={index} className="tick" x={x(index)} y={HEIGHT - 8} textAnchor="middle">
              {text}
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
                <b>{unit.value(s.values[active] ?? 0)}</b> {s.name}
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
  /** Money is drawn from zero. A percentage is drawn over its own range. */
  unit?: keyof typeof UNITS;
  xLabel: (index: number) => string;
  /** Labels under the chart, given how many fit. */
  xTicks: (most: number) => Tick[];
}

export function LineChart({
  series,
  stepped = false,
  ...rest
}: ChartProps & {
  /** Draw each value as a level stretch, for figures that jump, such as an interest rate. */
  stepped?: boolean;
}) {
  const count = Math.max(2, ...series.map((s) => s.values.length));
  const all = series.flatMap((s) => s.values);
  if (rest.unit !== 'percent') all.push(0);
  return (
    <Frame
      {...rest}
      series={series}
      count={count}
      mark="line"
      yTicks={valueTicks(Math.min(...all), Math.max(...all))}
      x={(i, w) => (stepped ? (i + 0.5) / count : i / (count - 1)) * w}
      indexAt={(px, w) =>
        stepped ? Math.floor((px / w) * count) : Math.round((px / w) * (count - 1))
      }
    >
      {({ x, y, active }) =>
        series.map((s) => {
          const color = `var(--series-${s.slot})`;
          const at = active === null ? undefined : s.values[active];
          const point = (i: number, v: number): string => `${x(i).toFixed(1)},${y(v).toFixed(1)}`;
          return (
            <g key={s.name}>
              <polyline
                fill="none"
                stroke={color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={s.values
                  .map((v, i) =>
                    stepped ? `${point(i - 0.5, v)} ${point(i + 0.5, v)}` : point(i, v),
                  )
                  .join(' ')}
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
      yTicks={valueTicks(0, Math.max(1, ...totals))}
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
