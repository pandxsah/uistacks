"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const noSubscribe = () => () => {};
function useReduce() {
  const prefers = useReducedMotion();
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  return hydrated && Boolean(prefers);
}

export interface CalendarCategory {
  id: string;
  label: string;
  /** Any CSS colour. Used for the legend dot and the event's left edge. */
  color: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: Date;
  end: Date;
  categoryId?: string;
}

export interface WeekCalendarProps {
  events?: CalendarEvent[];
  defaultEvents?: CalendarEvent[];
  onEventsChange?: (events: CalendarEvent[]) => void;
  /** Called after a drag or keyboard move with the event's new times. */
  onEventMove?: (event: CalendarEvent) => void;
  onEventOpen?: (event: CalendarEvent) => void;
  categories?: CalendarCategory[];
  /** Any day in the week to show first. Defaults to today. */
  defaultWeek?: Date;
  onWeekChange?: (weekStart: Date) => void;
  /** First and last hour on the grid (0–24). */
  startHour?: number;
  endHour?: number;
  /** Height of one hour in px. */
  hourHeight?: number;
  /** Minutes a drag snaps to. */
  snap?: number;
  /** Override "now" (for demos and tests). */
  now?: Date;
  className?: string;
}

const DAY = 86_400_000;
const spring = { type: "spring", stiffness: 520, damping: 40 } as const;
const ring =
  "outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg)]";

function startOfWeek(d: Date) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const wd = (x.getDay() + 6) % 7; // Monday first
  x.setDate(x.getDate() - wd);
  return x;
}
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 || h === 24 ? "AM" : "PM"}`;
function timeLabel(d: Date, withPeriod = true) {
  const h = d.getHours();
  const m = d.getMinutes();
  const t = `${h % 12 || 12}${m ? ":" + String(m).padStart(2, "0") : ""}`;
  return withPeriod ? `${t} ${h < 12 ? "AM" : "PM"}` : t;
}
function rangeLabel(a: Date, b: Date) {
  const samePeriod = a.getHours() < 12 === b.getHours() < 12;
  return `${timeLabel(a, !samePeriod)} – ${timeLabel(b)}`;
}

/** Places overlapping events side by side: each gets a lane and the lane count of its cluster. */
function layout(events: CalendarEvent[]) {
  const sorted = [...events].sort((a, b) => +a.start - +b.start || +b.end - +a.end);
  const out = new Map<string, { lane: number; lanes: number }>();
  let cluster: CalendarEvent[] = [];
  let lanesEnd: number[] = [];
  let clusterEnd = 0;
  const flush = () => {
    for (const e of cluster) out.get(e.id)!.lanes = lanesEnd.length;
    cluster = [];
    lanesEnd = [];
  };
  for (const e of sorted) {
    if (cluster.length && +e.start >= clusterEnd) flush();
    let lane = lanesEnd.findIndex((end) => end <= +e.start);
    if (lane === -1) lane = lanesEnd.push(0) - 1;
    lanesEnd[lane] = +e.end;
    out.set(e.id, { lane, lanes: 1 });
    cluster.push(e);
    clusterEnd = Math.max(clusterEnd, +e.end);
  }
  flush();
  return out;
}

interface Drag {
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  dayShift: number;
  minShift: number;
  active: boolean;
}

export function WeekCalendar({
  events,
  defaultEvents = [],
  onEventsChange,
  onEventMove,
  onEventOpen,
  categories = [],
  defaultWeek,
  onWeekChange,
  startHour = 8,
  endHour = 18,
  hourHeight = 52,
  snap = 15,
  now: nowProp,
  className = "",
}: WeekCalendarProps) {
  const reduce = useReduce();
  const [inner, setInner] = useState(defaultEvents);
  const all = events ?? inner;
  const [week, setWeek] = useState(() => startOfWeek(defaultWeek ?? nowProp ?? new Date()));
  const [drag, setDrag] = useState<Drag | null>(null);
  const [announce, setAnnounce] = useState("");
  const gridRef = useRef<HTMLDivElement>(null);
  const [clock, setClock] = useState<Date | null>(null);

  useEffect(() => {
    if (nowProp) return setClock(nowProp);
    setClock(new Date());
    const t = setInterval(() => setClock(new Date()), 30_000);
    return () => clearInterval(t);
  }, [nowProp]);

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week]);
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  const cat = (id?: string) => categories.find((c) => c.id === id);

  function shifted(e: CalendarEvent, dayShift: number, minShift: number): CalendarEvent {
    const dur = +e.end - +e.start;
    // Keep wall-clock time across DST and clamp inside the visible hours.
    const start = new Date(addDays(e.start, dayShift).setHours(e.start.getHours(), e.start.getMinutes() + minShift));
    const min = new Date(start).setHours(startHour, 0, 0, 0);
    const max = new Date(start).setHours(endHour, 0, 0, 0) - dur;
    const clamped = new Date(Math.min(Math.max(+start, min), Math.max(min, max)));
    return { ...e, start: clamped, end: new Date(+clamped + dur) };
  }

  function commit(next: CalendarEvent) {
    const list = all.map((e) => (e.id === next.id ? next : e));
    if (!events) setInner(list);
    onEventsChange?.(list);
    onEventMove?.(next);
    setAnnounce(
      `${next.title} moved to ${next.start.toLocaleDateString("en-US", { weekday: "long" })}, ${rangeLabel(next.start, next.end)}.`,
    );
  }

  function onPointerDown(e: ReactPointerEvent<HTMLElement>, ev: CalendarEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    setDrag({ id: ev.id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, dayShift: 0, minShift: 0, active: false });
  }

  // Move and up are read from the window so a fast drag never loses the pointer.
  const latest = useRef({ drag, all, days });
  latest.current = { drag, all, days };
  const dragId = drag?.id;
  useEffect(() => {
    if (!dragId) return;
    const move = (e: PointerEvent) => {
      const { drag: d, all: list, days: wk } = latest.current;
      if (!d || d.pointerId !== e.pointerId) return;
      const ev = list.find((x) => x.id === d.id)!;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (!d.active && Math.hypot(dx, dy) <= 4) return;
      const colW = gridRef.current!.getBoundingClientRect().width / 7;
      const wd = wk.findIndex((x) => sameDay(x, ev.start));
      const dayShift = Math.max(-wd, Math.min(6 - wd, Math.round(dx / colW)));
      const minShift = Math.round(((dy / hourHeight) * 60) / snap) * snap;
      setDrag({ ...d, dayShift, minShift, active: true });
    };
    const up = (e: PointerEvent) => {
      const { drag: d, all: list } = latest.current;
      if (!d || d.pointerId !== e.pointerId) return;
      const ev = list.find((x) => x.id === d.id)!;
      if (d.active && (d.dayShift || d.minShift)) commit(shifted(ev, d.dayShift, d.minShift));
      else if (!d.active) onEventOpen?.(ev);
      setDrag(null);
    };
    const cancel = () => setDrag(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragId]);

  function onKeyDown(e: KeyboardEvent<HTMLElement>, ev: CalendarEvent) {
    const wd = days.findIndex((d) => sameDay(d, ev.start));
    let next: CalendarEvent | null = null;
    if (e.key === "ArrowLeft" && wd > 0) next = shifted(ev, -1, 0);
    else if (e.key === "ArrowRight" && wd < 6) next = shifted(ev, 1, 0);
    else if (e.key === "ArrowUp") next = shifted(ev, 0, -snap);
    else if (e.key === "ArrowDown") next = shifted(ev, 0, snap);
    else if (e.key === "Enter") return onEventOpen?.(ev);
    if (next && +next.start !== +ev.start) {
      e.preventDefault();
      commit(next);
    }
  }

  function go(by: number) {
    const w = addDays(week, by * 7);
    setWeek(w);
    onWeekChange?.(w);
  }

  const visible = all.filter((e) => +e.start >= +week && +e.start < +addDays(week, 7));
  const top = (d: Date) => ((d.getHours() + d.getMinutes() / 60 - startHour) * hourHeight);
  const nowInWeek = clock && +clock >= +week && +clock < +addDays(week, 7) && clock.getHours() >= startHour && clock.getHours() < endHour;
  const monthLabel = (() => {
    const a = days[0];
    const b = days[6];
    return a.getMonth() === b.getMonth()
      ? a.toLocaleDateString("en-US", { month: "long", year: "numeric" })
      : `${a.toLocaleDateString("en-US", { month: "short" })} – ${b.toLocaleDateString("en-US", { month: "short", year: "numeric" })}`;
  })();
  const rangeText = `${days[0].toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${days[6].getMonth() === days[0].getMonth() ? days[6].getDate() : days[6].toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;

  return (
    <div className={`overflow-hidden rounded-[20px] bg-surface shadow-[var(--shadow-card)] ${className}`}>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3.5 pb-2">
        <div className="mr-auto">
          <h3 className="text-[15px] font-semibold leading-5 text-fg">{monthLabel}</h3>
          <p className="text-[12px] leading-4 text-fg-subtle tabular-nums">{rangeText}</p>
        </div>
        {categories.length > 0 && (
          <ul className="flex flex-wrap items-center gap-3" aria-label="Categories">
            {categories.map((c) => (
              <li key={c.id} className="flex items-center gap-1.5 text-[12px] text-fg-muted">
                <span className="size-1.5 rounded-full" style={{ background: c.color }} aria-hidden />
                {c.label}
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-1">
          <button type="button" aria-label="Previous week" onClick={() => go(-1)} className={`grid size-8 place-items-center rounded-full bg-muted text-fg-muted hover:text-fg ${ring}`}>
            <ChevronLeft size={16} strokeWidth={1.5} />
          </button>
          <button type="button" aria-label="Next week" onClick={() => go(1)} className={`grid size-8 place-items-center rounded-full bg-muted text-fg-muted hover:text-fg ${ring}`}>
            <ChevronRight size={16} strokeWidth={1.5} />
          </button>
        </div>
      </header>

      <div className="overflow-x-auto">
        <div className="min-w-[640px]">
          <div className="grid grid-cols-[52px_repeat(7,1fr)] border-b border-[var(--border-soft)] pb-2">
            <span />
            {days.map((d) => {
              const today = clock && sameDay(d, clock);
              return (
                <div key={+d} className="flex flex-col items-center gap-0.5">
                  <span className={`text-[11px] ${today ? "text-fg" : "text-fg-subtle"}`}>
                    {d.toLocaleDateString("en-US", { weekday: "short" })}
                  </span>
                  <span
                    className={`grid size-7 place-items-center rounded-full text-[13px] font-semibold tabular-nums ${
                      today ? "bg-inverse text-inverse-fg" : "text-fg"
                    }`}
                  >
                    {d.getDate()}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="relative grid grid-cols-[52px_1fr]" style={{ height: hours.length * hourHeight }}>
            <div className="relative">
              {hours.map((h, i) => (nowInWeek && Math.abs(top(clock!) - i * hourHeight) < 14 ? null :
                <span key={h} className="absolute right-2 -translate-y-1/2 text-[11px] text-fg-subtle tabular-nums" style={{ top: i * hourHeight + (i === 0 ? 8 : 0) }}>
                  {hourLabel(h)}
                </span>
              ))}
              {nowInWeek && (
                <motion.span
                  layout
                  className="absolute right-1 z-10 -translate-y-1/2 rounded-full bg-inverse px-1.5 text-[10px] font-semibold leading-4 text-inverse-fg tabular-nums"
                  style={{ top: top(clock!) }}
                >
                  {`${clock!.getHours() % 12 || 12}:${String(clock!.getMinutes()).padStart(2, "0")}`}
                </motion.span>
              )}
            </div>
            <div ref={gridRef} className="relative grid grid-cols-7" role="grid" aria-label="Week">
              {days.map((d) => (
                <div key={+d} role="gridcell" className="relative border-l border-[var(--border-soft)]">
                  {hours.map((h, i) => (
                    <div key={h} className="absolute inset-x-0 border-t border-[var(--border-soft)]" style={{ top: i * hourHeight }} />
                  ))}
                  {nowInWeek && sameDay(d, clock!) && (
                    <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: top(clock!) }}>
                      <span className="-ml-[3px] size-1.5 rounded-full bg-fg" />
                      <span className="h-px flex-1 bg-fg" />
                    </div>
                  )}
                  {(() => {
                    const dayEvents = visible.filter((e) => sameDay(e.start, d));
                    const lanes = layout(dayEvents);
                    return dayEvents.map((ev) => {
                      const dragging = drag?.active && drag.id === ev.id;
                      const shown = dragging ? shifted(ev, drag!.dayShift, drag!.minShift) : ev;
                      const { lane, lanes: n } = dragging ? { lane: 0, lanes: 1 } : lanes.get(ev.id)!;
                      const h = ((+ev.end - +ev.start) / 3_600_000) * hourHeight;
                      const c = cat(ev.categoryId);
                      const compact = h < 34;
                      const shiftDays = dragging ? Math.round((+shown.start - +ev.start) / DAY) : 0;
                      return (
                        <motion.button
                          key={ev.id}
                          type="button"
                          layout={!dragging && !reduce}
                          transition={spring}
                          aria-label={`${ev.title}, ${d.toLocaleDateString("en-US", { weekday: "long" })} ${rangeLabel(ev.start, ev.end)}${c ? ", " + c.label : ""}. Arrow keys move it.`}
                          onPointerDown={(e) => onPointerDown(e, ev)}
                          onKeyDown={(e) => onKeyDown(e, ev)}
                          className={`absolute touch-none select-none overflow-hidden rounded-[8px] px-2 text-left ${ring} ${
                            dragging ? "z-30 cursor-grabbing shadow-[var(--shadow-overlay)]" : "z-20 cursor-grab"
                          } ${compact ? "flex items-center py-0" : "py-1"}`}
                          style={{
                            top: top(shown.start) + 1,
                            height: Math.max(h - 2, 18),
                            left: `calc(${(lane / n) * 100}% + 2px + ${shiftDays * 100}%)`,
                            width: `calc(${100 / n}% - 4px)`,
                            background: `color-mix(in srgb, ${c?.color ?? "var(--fg-subtle)"} 14%, var(--raised))`,
                            boxShadow: dragging ? undefined : `inset 2px 0 0 ${c?.color ?? "var(--fg-subtle)"}`,
                          }}
                        >
                          <span className="block truncate text-[12px] font-medium leading-4 text-fg">{ev.title}</span>
                          {!compact && (
                            <span className="block truncate text-[11px] leading-4 text-fg-muted tabular-nums">
                              {rangeLabel(shown.start, shown.end)}
                            </span>
                          )}
                        </motion.button>
                      );
                    });
                  })()}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}
