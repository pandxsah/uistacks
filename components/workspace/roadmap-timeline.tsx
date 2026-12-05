"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

const noSubscribe = () => () => {};
function useReduce() {
  const prefers = useReducedMotion();
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  return hydrated && Boolean(prefers);
}

export type RoadmapStatus = "planned" | "in-progress" | "done";
export type RoadmapView = "month" | "quarter";

export interface RoadmapItem {
  id: string;
  title: string;
  start: Date;
  end: Date;
  status?: RoadmapStatus;
  owner?: { name: string; src?: string };
}

export interface RoadmapTimelineProps {
  items?: RoadmapItem[];
  defaultItems?: RoadmapItem[];
  onItemsChange?: (items: RoadmapItem[]) => void;
  /** Called after a drag or arrow-key move with the item's new dates. */
  onItemMove?: (item: RoadmapItem) => void;
  title?: string;
  subtitle?: string;
  view?: RoadmapView;
  defaultView?: RoadmapView;
  onViewChange?: (view: RoadmapView) => void;
  /** Override "today" (for demos and tests). */
  today?: Date;
  className?: string;
}

const DAY = 86_400_000;
/** Pixels per day. Month is the zoomed-in view, so every bar stretches when you switch to it. */
const SCALE: Record<RoadmapView, number> = { month: 14, quarter: 5 };
const spring = { type: "spring", stiffness: 380, damping: 36 } as const;
const ring =
  "outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]";
const ROW = 44;

const day0 = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const diffDays = (a: Date, b: Date) => Math.round((+day0(b) - +day0(a)) / DAY);
const short = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
function span(a: Date, b: Date) {
  const days = diffDays(a, b);
  const wks = Math.round(days / 7);
  return `${short(a)} – ${short(b)} · ${wks >= 1 ? `${wks} wk${wks > 1 ? "s" : ""}` : `${days} d`}`;
}

const STATUS: Record<RoadmapStatus, { bar: string; text: string; label: string }> = {
  planned: { bar: "bg-select-soft shadow-[inset_0_0_0_1px_var(--select)]", text: "text-select-text", label: "Planned" },
  "in-progress": { bar: "bg-[var(--select)]", text: "text-white", label: "In progress" },
  done: { bar: "bg-muted", text: "text-fg-muted", label: "Done" },
};

function Avatar({ name, src }: { name: string; src?: string }) {
  const initials = name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return src ? (
    <img src={src} alt="" className="size-5 shrink-0 rounded-full object-cover shadow-[0_0_0_1.5px_rgb(255_255_255/0.6)]" />
  ) : (
    <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full bg-white/25 text-[9px] font-semibold">
      {initials}
    </span>
  );
}

interface Drag {
  id: string;
  pointerId: number;
  startX: number;
  shift: number;
  active: boolean;
}

export function RoadmapTimeline({
  items,
  defaultItems = [],
  onItemsChange,
  onItemMove,
  title = "Roadmap",
  subtitle,
  view: viewProp,
  defaultView = "month",
  onViewChange,
  today: todayProp,
  className = "",
}: RoadmapTimelineProps) {
  const uid = useId();
  const reduce = useReduce();
  const [inner, setInner] = useState(defaultItems);
  const all = items ?? inner;
  const [innerView, setInnerView] = useState(defaultView);
  const view = viewProp ?? innerView;
  const [drag, setDrag] = useState<Drag | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [today, setToday] = useState<Date | null>(todayProp ?? null);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => setToday(todayProp ?? new Date()), [todayProp]);

  const px = SCALE[view];
  // The axis runs from the 1st of the earliest month to the end of the latest, with a little room.
  const { origin, days } = useMemo(() => {
    const starts = all.map((i) => +i.start);
    const ends = all.map((i) => +i.end);
    const first = new Date(Math.min(...starts, +(today ?? new Date())));
    const last = new Date(Math.max(...ends, +(today ?? new Date())));
    const o = new Date(first.getFullYear(), first.getMonth(), 1);
    const e = new Date(last.getFullYear(), last.getMonth() + 1, 1);
    return { origin: o, days: Math.max(diffDays(o, e), 60) };
  }, [all, today]);
  const width = days * px;

  const months = useMemo(() => {
    const out: { label: string; x: number }[] = [];
    for (let d = new Date(origin); diffDays(origin, d) < days; d = new Date(d.getFullYear(), d.getMonth() + 1, 1))
      out.push({ label: d.toLocaleDateString("en-US", { month: "short" }), x: diffDays(origin, d) * px });
    return out;
  }, [origin, days, px]);
  const weeks = useMemo(() => {
    const out: { label: string; x: number }[] = [];
    let d = addDays(origin, (8 - origin.getDay()) % 7); // first Monday
    for (; diffDays(origin, d) < days; d = addDays(d, 7)) out.push({ label: short(d), x: diffDays(origin, d) * px });
    return out;
  }, [origin, days, px]);

  // Keep today in view on first paint and when zoom changes.
  useEffect(() => {
    if (!today || !scroller.current) return;
    const x = diffDays(origin, today) * px;
    scroller.current.scrollTo({ left: Math.max(0, x - scroller.current.clientWidth * 0.3), behavior: reduce ? "auto" : "smooth" });
  }, [view, today, origin, px, reduce]);

  function moved(item: RoadmapItem, by: number): RoadmapItem {
    return { ...item, start: addDays(item.start, by), end: addDays(item.end, by) };
  }
  function commit(next: RoadmapItem) {
    const list = all.map((i) => (i.id === next.id ? next : i));
    if (!items) setInner(list);
    onItemsChange?.(list);
    onItemMove?.(next);
    setAnnounce(`${next.title}: ${span(next.start, next.end)}.`);
  }
  function setView(v: RoadmapView) {
    if (!viewProp) setInnerView(v);
    onViewChange?.(v);
  }

  function onPointerDown(e: ReactPointerEvent<HTMLElement>, item: RoadmapItem) {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).focus();
    setDrag({ id: item.id, pointerId: e.pointerId, startX: e.clientX, shift: 0, active: false });
  }

  const latest = useRef({ drag, all, px });
  latest.current = { drag, all, px };
  const dragId = drag?.id;
  useEffect(() => {
    if (!dragId) return;
    const move = (e: PointerEvent) => {
      const { drag: d, px: scale } = latest.current;
      if (!d || d.pointerId !== e.pointerId) return;
      const dx = e.clientX - d.startX;
      if (!d.active && Math.abs(dx) < 4) return;
      setDrag({ ...d, shift: Math.round(dx / scale), active: true });
    };
    const up = (e: PointerEvent) => {
      const { drag: d, all: list } = latest.current;
      if (!d || d.pointerId !== e.pointerId) return;
      const item = list.find((x) => x.id === d.id)!;
      if (d.active && d.shift) commit(moved(item, d.shift));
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

  function onKeyDown(e: KeyboardEvent<HTMLElement>, item: RoadmapItem) {
    const step = e.shiftKey ? 7 : 1;
    if (e.key === "ArrowLeft") commit(moved(item, -step));
    else if (e.key === "ArrowRight") commit(moved(item, step));
    else return;
    e.preventDefault();
  }

  const todayX = today ? diffDays(origin, today) * px : null;

  return (
    <div className={`overflow-hidden rounded-[20px] bg-surface shadow-[var(--shadow-card)] ${className}`}>
      <header className="flex items-start gap-3 px-4 pt-3.5">
        <div className="mr-auto">
          <h3 className="text-[15px] font-semibold leading-5 text-fg">{title}</h3>
          {subtitle && <p className="text-[12px] leading-4 text-fg-subtle">{subtitle}</p>}
        </div>
        <div role="radiogroup" aria-label="Zoom" className="relative flex rounded-full bg-subtle p-0.5 shadow-[var(--shadow-hairline)]">
          {(["month", "quarter"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              onClick={() => setView(v)}
              className={`relative h-7 rounded-full px-3 text-[12px] font-medium capitalize transition-colors ${ring} ${
                view === v ? "text-fg" : "text-fg-subtle hover:text-fg"
              }`}
            >
              {view === v && (
                <motion.span
                  layoutId={`${uid}-zoom`}
                  transition={reduce ? { duration: 0 } : spring}
                  className="absolute inset-0 rounded-full bg-raised shadow-[var(--shadow-btn-secondary)]"
                />
              )}
              <span className="relative">{v}</span>
            </button>
          ))}
        </div>
      </header>

      <div ref={scroller} className="relative mt-3 overflow-x-auto overscroll-x-contain">
        <motion.div className="relative" animate={{ width }} initial={false} transition={reduce ? { duration: 0 } : spring} style={{ minWidth: "100%" }}>
          {/* Axis */}
          <div className="relative h-10 border-b border-[var(--border-soft)]">
            {months.map((m) => (
              <motion.span
                key={m.label + m.x}
                initial={false}
                animate={{ x: m.x + 12 }}
                transition={reduce ? { duration: 0 } : spring}
                className="absolute top-0.5 left-0 text-[12px] font-medium text-fg-muted"
              >
                {m.label}
              </motion.span>
            ))}
            <AnimatePresence initial={false}>
              {view === "month" &&
                weeks.map((w) => (
                  <motion.span
                    key={w.label}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1, x: w.x }}
                    exit={{ opacity: 0 }}
                    transition={reduce ? { duration: 0 } : spring}
                    className="absolute bottom-1 left-0 -translate-x-1/2 text-[11px] text-fg-subtle tabular-nums"
                  >
                    {w.label}
                  </motion.span>
                ))}
            </AnimatePresence>
          </div>

          {/* Rows */}
          <div className="relative" style={{ height: all.length * ROW + 16 }}>
            {(view === "month" ? weeks : months).map((g) => (
              <motion.div
                key={g.label + view}
                initial={false}
                animate={{ x: g.x }}
                transition={reduce ? { duration: 0 } : spring}
                className="absolute inset-y-0 left-0 w-px bg-[var(--border-soft)]"
              />
            ))}
            {todayX !== null && (
              <motion.div
                initial={false}
                animate={{ x: todayX }}
                transition={reduce ? { duration: 0 } : spring}
                className="pointer-events-none absolute inset-y-0 left-0 z-20 w-px bg-fg-muted"
              >
                <span className="absolute -top-[30px] left-0 -translate-x-1/2 rounded-full bg-inverse px-1.5 text-[11px] font-semibold leading-[18px] text-inverse-fg">
                  Today
                </span>
              </motion.div>
            )}
            {all.map((item, i) => {
              const dragging = drag?.active && drag.id === item.id;
              const shown = dragging ? moved(item, drag!.shift) : item;
              const x = diffDays(origin, shown.start) * px;
              const w = Math.max(diffDays(shown.start, shown.end) * px, 28);
              const st = STATUS[item.status ?? "planned"];
              const showTip = dragging || focus === item.id;
              return (
                <motion.div
                  key={item.id}
                  className="absolute left-0"
                  style={{ top: 8 + i * ROW, height: ROW - 12 }}
                  initial={false}
                  animate={{ x, width: w }}
                  transition={dragging || reduce ? { duration: 0 } : spring}
                >
                  <button
                    type="button"
                    aria-label={`${item.title}, ${st.label}, ${span(item.start, item.end)}. Arrow keys move it a day, Shift a week.`}
                    onPointerDown={(e) => onPointerDown(e, item)}
                    onKeyDown={(e) => onKeyDown(e, item)}
                    onFocus={() => setFocus(item.id)}
                    onBlur={() => setFocus(null)}
                    className={`flex size-full touch-none select-none items-center gap-2 overflow-hidden rounded-[8px] px-2 text-left text-[13px] font-medium ${st.bar} ${st.text} ${ring} ${
                      dragging ? "cursor-grabbing shadow-[var(--shadow-overlay)]" : "cursor-grab"
                    }`}
                  >
                    {item.owner && <Avatar {...item.owner} />}
                    <span className="truncate">{item.title}</span>
                  </button>
                  <AnimatePresence>
                    {showTip && (
                      <motion.span
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 4 }}
                        transition={{ duration: 0.12 }}
                        className="pointer-events-none absolute top-full left-1/2 z-30 mt-1 -translate-x-1/2 whitespace-nowrap rounded-full bg-raised px-2 text-[11px] font-semibold leading-5 text-fg shadow-[var(--shadow-overlay)] tabular-nums"
                      >
                        {span(shown.start, shown.end)}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.div>
              );
            })}
          </div>
        </motion.div>
      </div>

      <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--border-soft)] px-4 py-2.5">
        {(Object.keys(STATUS) as RoadmapStatus[]).map((s) => (
          <span key={s} className="flex items-center gap-1.5 text-[12px] text-fg-muted">
            <span className={`h-2 w-3.5 rounded-full ${STATUS[s].bar}`} aria-hidden />
            {STATUS[s].label}
          </span>
        ))}
        <span className="ml-auto text-[11px] text-fg-subtle">Drag a bar, or focus it and press ← →</span>
      </footer>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}
