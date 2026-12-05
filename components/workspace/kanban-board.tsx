"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { Calendar, CircleCheck, CircleDashed, Ellipsis, LoaderCircle, MessageSquare, Plus, Zap } from "lucide-react";

const noSubscribe = () => () => {};
function useReduce() {
  const prefers = useReducedMotion();
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  return hydrated && Boolean(prefers);
}

export type KanbanPriority = "none" | "low" | "medium" | "high";

export interface KanbanColumn {
  id: string;
  title: string;
  /** Icon before the title. Defaults by position: in progress, todo, done. */
  icon?: ReactNode;
}

export interface KanbanCard {
  id: string;
  columnId: string;
  /** Short reference, e.g. "SM-142". */
  key?: string;
  title: string;
  tags?: { label: string; icon?: "design" }[];
  /** Shown as "Nov 12". */
  due?: Date;
  comments?: number;
  checklist?: [done: number, total: number];
  priority?: KanbanPriority;
  assignee?: { name: string; src?: string };
}

export interface KanbanBoardProps {
  columns: KanbanColumn[];
  cards?: KanbanCard[];
  defaultCards?: KanbanCard[];
  /** Called with every card in its new order after a move. */
  onCardsChange?: (cards: KanbanCard[]) => void;
  /** Called with the moved card, where it came from and where it landed. */
  onCardMove?: (card: KanbanCard, from: string, to: string, index: number) => void;
  onAddCard?: (columnId: string) => void;
  onColumnMenu?: (columnId: string) => void;
  onCardOpen?: (card: KanbanCard) => void;
  className?: string;
}

const spring = { type: "spring", stiffness: 480, damping: 38 } as const;
const ring =
  "outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]";
const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

const DEFAULT_ICONS = [
  <LoaderCircle key="p" size={16} strokeWidth={1.5} />,
  <CircleDashed key="t" size={16} strokeWidth={1.5} />,
  <CircleCheck key="d" size={16} strokeWidth={1.5} />,
];

/** Three rising bars, filled up to the level. */
function Bars({ level }: { level: number }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      {[0, 1, 2].map((i) => (
        <rect
          key={i}
          x={1.5 + i * 4}
          y={12.5 - (i + 1) * 3.5}
          width="2.5"
          height={(i + 1) * 3.5}
          rx="1"
          fill={i < level ? "currentColor" : "var(--track-strong)"}
        />
      ))}
    </svg>
  );
}

function Avatar({ name, src }: { name: string; src?: string }) {
  const initials = name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return src ? (
    <img src={src} alt={name} title={name} className="size-6 shrink-0 rounded-full object-cover shadow-[var(--shadow-hairline)]" />
  ) : (
    <span
      title={name}
      aria-label={name}
      className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-[10px] font-semibold text-fg-muted shadow-[var(--shadow-hairline)]"
    >
      {initials}
    </span>
  );
}

/** A number that rolls up or down when it changes. */
function RollingCount({ value, reduce }: { value: number; reduce: boolean }) {
  const prev = useRef(value);
  const dir = value >= prev.current ? 1 : -1;
  useEffect(() => {
    prev.current = value;
  }, [value]);
  return (
    <span className="relative inline-flex h-4 min-w-[1ch] overflow-hidden tabular-nums" aria-live="polite">
      <AnimatePresence initial={false} custom={dir} mode="popLayout">
        <motion.span
          key={value}
          custom={dir}
          initial={reduce ? { opacity: 0 } : { y: dir * 12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={reduce ? { opacity: 0 } : { y: dir * -12, opacity: 0 }}
          transition={reduce ? { duration: 0 } : spring}
          className="block leading-4"
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function CardBody({ card }: { card: KanbanCard }) {
  const level = { none: 0, low: 1, medium: 2, high: 3 }[card.priority ?? "none"];
  return (
    <>
      <div className="flex items-center gap-1.5">
        <span className="text-fg-muted">
          <Bars level={level} />
        </span>
        {card.key && <span className="text-[12px] leading-4 text-fg-subtle tabular-nums">{card.key}</span>}
        <span className="flex-1" />
        {card.assignee && <Avatar {...card.assignee} />}
      </div>
      <p className="mt-2 text-[13px] font-medium leading-[18px] text-fg">{card.title}</p>
      {card.tags && card.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {card.tags.map((t) => (
            <span
              key={t.label}
              className="inline-flex h-5 items-center gap-1 rounded-full bg-muted px-2 text-[11px] font-medium text-fg-muted"
            >
              {t.icon === "design" && <Zap size={11} strokeWidth={2} fill="currentColor" aria-hidden />}
              {t.label}
            </span>
          ))}
        </div>
      )}
      <div className="mt-2.5 flex items-center gap-3 text-[11px] leading-4 text-fg-subtle tabular-nums">
        {card.due && (
          <span className="inline-flex items-center gap-1">
            <Calendar size={12} strokeWidth={1.5} aria-hidden />
            {fmt(card.due)}
          </span>
        )}
        {card.comments !== undefined && (
          <span className="inline-flex items-center gap-1">
            <MessageSquare size={12} strokeWidth={1.5} aria-hidden />
            {card.comments}
          </span>
        )}
        {card.checklist && (
          <span
            className={`inline-flex items-center gap-1 ${card.checklist[0] === card.checklist[1] ? "text-success-text" : ""}`}
          >
            <CircleCheck size={12} strokeWidth={1.5} aria-hidden />
            {card.checklist[0]}/{card.checklist[1]}
          </span>
        )}
      </div>
    </>
  );
}

interface Drag {
  id: string;
  pointerId: number;
  /** Pointer offset inside the card when the drag started. */
  dx: number;
  dy: number;
  x: number;
  y: number;
  width: number;
  startX: number;
  startY: number;
  active: boolean;
}

/** Where the card would land: a column and an index inside it. */
type Target = { col: string; index: number };

export function KanbanBoard({
  columns,
  cards,
  defaultCards = [],
  onCardsChange,
  onCardMove,
  onAddCard,
  onColumnMenu,
  onCardOpen,
  className = "",
}: KanbanBoardProps) {
  const uid = useId();
  const reduce = useReduce();
  const [inner, setInner] = useState(defaultCards);
  const all = cards ?? inner;
  const [drag, setDrag] = useState<Drag | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  /** Keyboard lift: the card id and where it would go. */
  const [lifted, setLifted] = useState<{ id: string; target: Target } | null>(null);
  const [announce, setAnnounce] = useState("");
  const colRefs = useRef(new Map<string, HTMLElement>());
  const cardRefs = useRef(new Map<string, HTMLElement>());

  const inCol = (col: string, list = all) => list.filter((c) => c.columnId === col);
  const colTitle = (id: string) => columns.find((c) => c.id === id)?.title ?? id;

  function commit(id: string, to: Target) {
    const card = all.find((c) => c.id === id);
    if (!card) return;
    const from = card.columnId;
    const rest = all.filter((c) => c.id !== id);
    const moved = { ...card, columnId: to.col };
    const dest = inCol(to.col, rest);
    const before = dest[to.index];
    const at = before ? rest.indexOf(before) : rest.length;
    const next = [...rest.slice(0, at), moved, ...rest.slice(at)];
    if (!cards) setInner(next);
    onCardsChange?.(next);
    onCardMove?.(moved, from, to.col, to.index);
    setAnnounce(`${card.title} moved to ${colTitle(to.col)}, position ${to.index + 1}.`);
  }

  /** Finds the column under the pointer and the slot between its cards. */
  function hitTest(x: number, y: number, dragId: string): Target | null {
    for (const [col, el] of colRefs.current) {
      const r = el.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top - 24 || y > r.bottom + 24) continue;
      const list = inCol(col).filter((c) => c.id !== dragId);
      let index = list.length;
      for (let i = 0; i < list.length; i++) {
        const cr = cardRefs.current.get(list[i].id)?.getBoundingClientRect();
        if (cr && y < cr.top + cr.height / 2) {
          index = i;
          break;
        }
      }
      return { col, index };
    }
    return null;
  }

  function onPointerDown(e: ReactPointerEvent<HTMLElement>, card: KanbanCard) {
    if (e.button !== 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    setDrag({
      id: card.id,
      pointerId: e.pointerId,
      dx: e.clientX - r.left,
      dy: e.clientY - r.top,
      x: e.clientX,
      y: e.clientY,
      width: r.width,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
    });
  }

  // The dragged card leaves the DOM while it moves, so move and up are read from the window.
  const latest = useRef({ drag, target, all });
  latest.current = { drag, target, all };
  const dragId = drag?.id;
  useEffect(() => {
    if (!dragId) return;
    const move = (e: PointerEvent) => {
      const d = latest.current.drag;
      if (!d || e.pointerId !== d.pointerId) return;
      const active = d.active || Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 4;
      setDrag({ ...d, x: e.clientX, y: e.clientY, active });
      if (active) setTarget(hitTest(e.clientX, e.clientY, d.id));
    };
    const up = (e: PointerEvent) => {
      const { drag: d, target: t, all: list } = latest.current;
      if (!d || e.pointerId !== d.pointerId) return;
      if (d.active && t) commit(d.id, t);
      else if (!d.active) {
        const card = list.find((c) => c.id === d.id);
        if (card) onCardOpen?.(card);
      }
      setDrag(null);
      setTarget(null);
    };
    const cancel = () => {
      setDrag(null);
      setTarget(null);
    };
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

  function onCardKeyDown(e: KeyboardEvent<HTMLElement>, card: KanbanCard) {
    const colIndex = columns.findIndex((c) => c.id === (lifted?.target.col ?? card.columnId));
    if (!lifted) {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (e.key === "Enter" && onCardOpen) return onCardOpen(card);
        const index = inCol(card.columnId).findIndex((c) => c.id === card.id);
        setLifted({ id: card.id, target: { col: card.columnId, index } });
        setAnnounce(`Lifted ${card.title}. Arrow keys move it, Space drops it, Escape cancels.`);
      }
      return;
    }
    const t = lifted.target;
    const size = (col: string) => inCol(col).filter((c) => c.id !== lifted.id).length;
    let next: Target | null = null;
    if (e.key === "ArrowLeft" && colIndex > 0) {
      const col = columns[colIndex - 1].id;
      next = { col, index: Math.min(t.index, size(col)) };
    } else if (e.key === "ArrowRight" && colIndex < columns.length - 1) {
      const col = columns[colIndex + 1].id;
      next = { col, index: Math.min(t.index, size(col)) };
    } else if (e.key === "ArrowUp") next = { ...t, index: Math.max(0, t.index - 1) };
    else if (e.key === "ArrowDown") next = { ...t, index: Math.min(size(t.col), t.index + 1) };
    else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      commit(lifted.id, t);
      setLifted(null);
      requestAnimationFrame(() => cardRefs.current.get(card.id)?.focus());
      return;
    } else if (e.key === "Escape") {
      setLifted(null);
      setAnnounce(`${card.title} put back.`);
      return;
    }
    if (next) {
      e.preventDefault();
      setLifted({ id: lifted.id, target: next });
      setAnnounce(`${colTitle(next.col)}, position ${next.index + 1}.`);
    }
  }

  useEffect(() => {
    if (lifted) cardRefs.current.get(lifted.id)?.focus();
  }, [lifted]);

  function renderCard(card: KanbanCard, isLifted: boolean) {
    return (
      <motion.li
        key={card.id}
        layout={!reduce}
        layoutId={`${uid}-card-${card.id}`}
        transition={spring}
        ref={(el: HTMLLIElement | null) => {
          if (el) cardRefs.current.set(card.id, el);
          else cardRefs.current.delete(card.id);
        }}
        tabIndex={0}
        aria-roledescription="draggable card"
        aria-pressed={isLifted}
        aria-label={`${card.key ? card.key + ", " : ""}${card.title}`}
        onPointerDown={(e) => onPointerDown(e, card)}
        onKeyDown={(e) => onCardKeyDown(e, card)}
        className={`cursor-grab touch-none select-none rounded-[14px] bg-surface p-3 transition-colors hover:bg-raised ${ring} ${
          isLifted ? "shadow-[var(--shadow-overlay)]" : "shadow-[var(--shadow-control)]"
        }`}
      >
        <CardBody card={card} />
      </motion.li>
    );
  }

  const ghost = drag?.active ? all.find((c) => c.id === drag.id) : null;
  const slot = drag?.active ? target : lifted?.target ?? null;
  const movingId = drag?.active ? drag.id : lifted?.id;

  return (
    <LayoutGroup id={uid}>
      <div className={`flex items-start gap-3 overflow-x-auto pb-2 ${className}`} role="group" aria-label="Board">
        {columns.map((col, ci) => {
          const list = inCol(col.id);
          // While moving, the card leaves its column and a placeholder holds the slot it would land in.
          const shown = movingId ? list.filter((c) => c.id !== movingId) : list;
          const count = shown.length + (slot?.col === col.id ? 1 : 0);
          const over = slot?.col === col.id;
          return (
            <section
              key={col.id}
              ref={(el) => {
                if (el) colRefs.current.set(col.id, el);
                else colRefs.current.delete(col.id);
              }}
              aria-labelledby={`${uid}-${col.id}`}
              className={`flex w-[272px] shrink-0 flex-col rounded-[20px] bg-subtle p-1.5 transition-shadow duration-150 ${
                over ? "shadow-[0_0_0_1px_var(--select)]" : "shadow-[var(--shadow-hairline)]"
              }`}
            >
              <header className="flex h-10 items-center gap-2 px-2.5">
                <span className="text-fg-muted">{col.icon ?? DEFAULT_ICONS[ci % 3]}</span>
                <h3 id={`${uid}-${col.id}`} className="text-[13px] font-semibold text-fg">
                  {col.title}
                </h3>
                <span className="text-[12px] text-fg-subtle">
                  <RollingCount value={count} reduce={reduce} />
                </span>
                <span className="flex-1" />
                <button
                  type="button"
                  aria-label={`Add card to ${col.title}`}
                  onClick={() => onAddCard?.(col.id)}
                  className={`grid size-7 place-items-center rounded-full text-fg-subtle hover:bg-muted hover:text-fg ${ring}`}
                >
                  <Plus size={16} strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  aria-label={`${col.title} options`}
                  onClick={() => onColumnMenu?.(col.id)}
                  className={`-mr-1 grid size-7 place-items-center rounded-full text-fg-subtle hover:bg-muted hover:text-fg ${ring}`}
                >
                  <Ellipsis size={16} strokeWidth={1.5} />
                </button>
              </header>
              <ul className="flex min-h-12 flex-col gap-1.5">
                {(() => {
                  const liftedCard = lifted ? all.find((c) => c.id === lifted.id) : undefined;
                  const slotNode = (key: string) =>
                    liftedCard ? renderCard(liftedCard, true) : <Placeholder key={key} reduce={reduce} />;
                  const nodes: ReactNode[] = [];
                  shown.forEach((card, i) => {
                    if (over && slot!.index === i) nodes.push(slotNode("__slot"));
                    nodes.push(renderCard(card, false));
                  });
                  if (over && slot!.index >= shown.length) nodes.push(slotNode("__slot"));
                  return nodes;
                })()}
              </ul>
              <button
                type="button"
                onClick={() => onAddCard?.(col.id)}
                className={`mt-1 flex h-9 items-center gap-1.5 rounded-full px-2.5 text-[13px] text-fg-subtle hover:bg-muted hover:text-fg ${ring}`}
              >
                <Plus size={14} strokeWidth={1.5} aria-hidden />
                Add card
              </button>
            </section>
          );
        })}
      </div>
      {ghost && drag && (
        <motion.div
          aria-hidden
          initial={reduce ? false : { scale: 1, rotate: 0 }}
          animate={reduce ? undefined : { scale: 1.03, rotate: 1.5 }}
          transition={spring}
          style={{ position: "fixed", left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.width, zIndex: 50 }}
          className="pointer-events-none rounded-[14px] bg-surface p-3 shadow-[var(--shadow-overlay)]"
        >
          <CardBody card={ghost} />
        </motion.div>
      )}
      <p className="sr-only" aria-live="assertive">
        {announce}
      </p>
    </LayoutGroup>
  );
}

function Placeholder({ reduce }: { reduce: boolean }) {
  return (
    <motion.li
      aria-hidden
      layout={!reduce}
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 96 }}
      exit={{ opacity: 0, height: 0 }}
      transition={reduce ? { duration: 0 } : spring}
      className="rounded-[14px] border border-dashed border-[var(--select)] bg-select-soft"
    />
  );
}
