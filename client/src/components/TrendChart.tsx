import { X } from 'lucide';
import { computed, signal, type Context } from 'underreact';
import { Icon } from 'underreact/x/icon';

import { store } from '../store';
import type { TrendBucket, TrendDays } from '../types';
import Segmented from './Segmented';

const PLOT_H = 96;
const PAD_TOP = 6;
const PAD_LEFT = 24; // room for the y labels
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

// Round the y ceiling up to 1/2/5×10^k so the top gridline carries a plain number.
export function niceMax(n: number): number {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  for (const m of [1, 2, 5, 10]) if (m * p >= n) return m * p;
  return 10 * p;
}

// Trailing 7-day mean, defined only where a full week of data exists and never
// for the last bucket: today is still in progress, and folding its partial count
// in would bend every curve down at the right edge.
export function movingAverage(counts: number[], window = 7): (number | null)[] {
  return counts.map((_, i) => {
    if (i < window - 1 || i === counts.length - 1) return null;
    let sum = 0;
    for (let j = i - window + 1; j <= i; j++) sum += counts[j];
    return sum / window;
  });
}

function parseDay(date: string): { m: number; d: number; wd: number } {
  const [y, m, d] = date.split('-').map(Number);
  return { m, d, wd: new Date(y, m - 1, d).getDay() };
}

function shortLabel(date: string): string {
  const { m, d } = parseDay(date);
  return `${m}/${d}`;
}

function longLabel(date: string): string {
  const { m, d, wd } = parseDay(date);
  return `${m}月${d}日 周${WEEKDAYS[wd]}`;
}

// A bar with only its data end rounded, anchored flat on the baseline.
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  const base = y + h;
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`;
}

export default function TrendChart(_props: Record<string, never>, ctx: Context) {
  let wrapEl: HTMLDivElement | null = null;
  const width = signal(0);
  const hover = signal<number | null>(null);

  ctx.onMount(() => {
    if (!wrapEl) return;
    width.set(wrapEl.clientWidth);
    const ro = new ResizeObserver(() => {
      if (wrapEl) width.set(wrapEl.clientWidth);
    });
    ro.observe(wrapEl);
    ctx.defer(() => ro.disconnect());
  });

  const days = computed<TrendDays>(() => store.selectedView.get().days ?? 30);

  const chart = computed(() => {
    const view = store.selectedView.get();
    const trend = store.trend.get();
    const w = width.get();
    const d = days.get();
    const buckets: TrendBucket[] = trend?.buckets ?? [];
    const n = buckets.length;
    const counts = buckets.map((b) => b.count);
    const yMax = niceMax(Math.max(0, ...counts));
    const avg = d >= 30 ? movingAverage(counts) : [];
    const hasAvg = avg.some((v) => v !== null);
    const plotW = Math.max(0, w - PAD_LEFT);
    const slot = n ? plotW / n : 0;
    const gap = slot >= 6 ? 2 : 1;
    const barW = Math.max(1, slot - gap);
    const yOf = (v: number) => PAD_TOP + PLOT_H - (v / yMax) * PLOT_H;
    const xOf = (i: number) => PAD_LEFT + i * slot;
    const selectedIdx = view.day ? buckets.findIndex((b) => b.date === view.day) : -1;
    const avgPath = avg
      .map((v, i) => (v === null ? null : `${xOf(i) + slot / 2},${yOf(v)}`))
      .reduce<string>((acc, p) => (p === null ? acc : acc + (acc ? 'L' : 'M') + p), '');

    return {
      view,
      trend,
      w,
      d,
      buckets,
      n,
      yMax,
      avg,
      hasAvg,
      slot,
      gap,
      barW,
      yOf,
      xOf,
      selectedIdx,
      avgPath,
    };
  });

  const indexAt = (clientX: number, svg: SVGSVGElement) => {
    const c = chart.peek();
    const x = clientX - svg.getBoundingClientRect().left - PAD_LEFT;
    if (x < 0 || !c.slot) return null;
    return Math.min(c.n - 1, Math.floor(x / c.slot));
  };

  return (
    <div
      style={{
        padding: '10px 16px 8px',
        borderBottom: '1px solid var(--border-light)',
        flexShrink: 0,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '8px',
        }}
      >
        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
          {() => {
            const t = store.trend.get();
            return `近 ${days.get()} 天${t ? ` · ${t.matched} 篇` : ''}`;
          }}
        </span>
        <Segmented<TrendDays>
          value={days}
          onSet={store.setTrendDays}
          options={[
            { value: 7, label: '7天' },
            { value: 30, label: '30天' },
            { value: 90, label: '90天' },
          ]}
        />
      </div>

      <div
        ref={(el) => (wrapEl = el as HTMLDivElement | null)}
        style={{ position: 'relative', height: `${PAD_TOP + PLOT_H + 16}px` }}
      >
        {() => {
          const c = chart.get();
          const focusIdx = hover.get();
          if (!c.trend) {
            return (
              <div
                className="skeleton-bar"
                style={{
                  position: 'absolute',
                  left: `${PAD_LEFT}px`,
                  right: 0,
                  top: `${PAD_TOP}px`,
                  height: `${PLOT_H}px`,
                }}
              />
            );
          }
          if (c.w <= 0) return null;

          return (
            <svg
              width={c.w}
              height={PAD_TOP + PLOT_H + 16}
              role="img"
              aria-label={`${c.trend.query} 近 ${c.d} 天每日文章数，共 ${c.trend.matched} 篇`}
              style={{ display: 'block', touchAction: 'pan-y', cursor: 'pointer' }}
              onPointerMove={(e) =>
                hover.set(indexAt((e as PointerEvent).clientX, e.currentTarget as SVGSVGElement))
              }
              onPointerLeave={() => hover.set(null)}
              onClick={(e) => {
                const i = indexAt((e as MouseEvent).clientX, e.currentTarget as SVGSVGElement);
                if (i === null) return;
                const date = c.buckets[i].date;
                store.setTrendDay(c.view.day === date ? null : date);
              }}
            >
              <line
                x1={PAD_LEFT}
                x2={c.w}
                y1={c.yOf(c.yMax)}
                y2={c.yOf(c.yMax)}
                stroke="var(--border-light)"
                stroke-dasharray="2 3"
              />
              <line x1={PAD_LEFT} x2={c.w} y1={c.yOf(0)} y2={c.yOf(0)} stroke="var(--border)" />
              <text
                x={PAD_LEFT - 6}
                y={c.yOf(c.yMax) + 3}
                text-anchor="end"
                font-size={10}
                fill="var(--text-tertiary)"
              >
                {c.yMax}
              </text>
              <text
                x={PAD_LEFT - 6}
                y={c.yOf(0) + 3}
                text-anchor="end"
                font-size={10}
                fill="var(--text-tertiary)"
              >
                0
              </text>

              {c.buckets.map((b, i) => {
                if (!b.count) return null;
                const y = c.yOf(b.count);
                const dimmed = c.selectedIdx >= 0 && i !== c.selectedIdx;
                const strong = i === focusIdx || i === c.selectedIdx;
                const today = i === c.n - 1;
                return (
                  <path
                    d={barPath(c.xOf(i) + c.gap / 2, y, c.barW, c.yOf(0) - y)}
                    fill={strong ? 'var(--accent)' : 'var(--accent-light)'}
                    fill-opacity={strong ? 1 : dimmed ? 0.18 : today ? 0.25 : 0.45}
                  />
                );
              })}

              {c.hasAvg && (
                <path
                  d={c.avgPath}
                  fill="none"
                  stroke="var(--accent)"
                  stroke-width={2}
                  stroke-linejoin="round"
                  stroke-linecap="round"
                  opacity={c.selectedIdx >= 0 ? 0.35 : 1}
                  pointer-events="none"
                />
              )}

              {c.n > 0 &&
                [0, Math.floor((c.n - 1) / 2), c.n - 1].map((i, k) => (
                  <text
                    x={k === 0 ? PAD_LEFT : k === 2 ? c.w : c.xOf(i) + c.slot / 2}
                    y={PAD_TOP + PLOT_H + 13}
                    text-anchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}
                    font-size={10}
                    fill="var(--text-tertiary)"
                  >
                    {k === 2 ? '今天' : shortLabel(c.buckets[i].date)}
                  </text>
                ))}
            </svg>
          );
        }}

        {() => {
          const c = chart.get();
          const focusIdx = hover.get();
          const focus = focusIdx !== null ? c.buckets[focusIdx] : null;
          if (!focus || focusIdx === null) return null;
          const left = Math.min(
            Math.max(0, c.xOf(focusIdx) + c.slot / 2 - 80),
            Math.max(0, c.w - 160),
          );
          return (
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: `${left}px`,
                width: '160px',
                padding: '6px 8px',
                background: 'var(--bg-reader)',
                border: '1px solid var(--border-light)',
                borderRadius: 'var(--radius-sm)',
                boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
                fontSize: 'var(--text-xs)',
                lineHeight: 1.5,
                color: 'var(--text-secondary)',
                pointerEvents: 'none',
                zIndex: 1,
              }}
            >
              <div style={{ color: 'var(--text-primary)', fontWeight: 'var(--weight-semibold)' }}>
                {longLabel(focus.date)}
                {focusIdx === c.n - 1 && (
                  <span
                    style={{ color: 'var(--text-tertiary)', fontWeight: 'var(--weight-regular)' }}
                  >
                    {' '}
                    · 进行中
                  </span>
                )}
              </div>
              <div>
                {focus.count} 篇
                {focus.total > 0 && ` · 占当日 ${((focus.count / focus.total) * 100).toFixed(1)}%`}
              </div>
              {c.avg[focusIdx] != null && <div>7 日均值 {c.avg[focusIdx]!.toFixed(1)}</div>}
            </div>
          );
        }}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          minHeight: '20px',
          marginTop: '2px',
          fontSize: 'var(--text-xs)',
          color: 'var(--text-tertiary)',
        }}
      >
        {() => {
          const c = chart.get();
          return (
            <>
              {c.hasAvg && (
                <>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span
                      style={{
                        width: '8px',
                        height: '8px',
                        borderRadius: 'var(--radius-xs)',
                        background: 'var(--accent-light)',
                        opacity: 0.45,
                      }}
                    />
                    每日篇数
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span
                      style={{
                        width: '12px',
                        height: '2px',
                        borderRadius: 'var(--radius-xs)',
                        background: 'var(--accent)',
                      }}
                    />
                    7 日均值
                  </span>
                </>
              )}
              {c.selectedIdx >= 0 && (
                <button
                  onClick={() => store.setTrendDay(null)}
                  title="显示全部日期"
                  style={{
                    marginLeft: 'auto',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: 'var(--text-xs)',
                    color: 'var(--accent)',
                    background: 'var(--bg-selected)',
                    border: 'none',
                    borderRadius: 'var(--radius-sm)',
                    padding: '2px 6px',
                    cursor: 'pointer',
                  }}
                >
                  {longLabel(c.buckets[c.selectedIdx].date)} · {c.buckets[c.selectedIdx].count} 篇
                  <Icon icon={X} size={11} />
                </button>
              )}
            </>
          );
        }}
      </div>
    </div>
  );
}
