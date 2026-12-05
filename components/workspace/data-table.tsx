"use client";

import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowDown, ArrowUp, Bell, Check, ChevronLeft, ChevronRight, Download, Minus, Plus, Search, X } from "lucide-react";

const noSubscribe = () => () => {};
function useReduce() {
  const prefers = useReducedMotion();
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  return hydrated && Boolean(prefers);
}

export type InvoiceStatus = "paid" | "pending" | "overdue" | "draft";

export interface InvoiceRow {
  id: string;
  customer: string;
  /** Small logo or mark before the name. */
  logo?: ReactNode;
  /** Shown under the name with the email, e.g. "INV-2040". */
  reference?: string;
  email?: string;
  status: InvoiceStatus;
  issued: Date;
  amount: number;
}

type SortKey = "customer" | "status" | "issued" | "amount";

export interface DataTableProps {
  rows: InvoiceRow[];
  pageSize?: number;
  /** ISO currency code for amounts. */
  currency?: string;
  /** Called with the ticked rows when "Send reminders" is pressed. */
  onRemind?: (rows: InvoiceRow[]) => void;
  /** Called with the rows to export. If omitted, a CSV downloads. */
  onExport?: (rows: InvoiceRow[]) => void;
  onNew?: () => void;
  onDownload?: (row: InvoiceRow) => void;
  className?: string;
}

const spring = { type: "spring", stiffness: 480, damping: 38 } as const;
const ring =
  "outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]";

const STATUS: Record<InvoiceStatus, { dot: string; label: string; rank: number }> = {
  overdue: { dot: "bg-[var(--danger)]", label: "Overdue", rank: 0 },
  pending: { dot: "bg-[var(--warning)]", label: "Pending", rank: 1 },
  draft: { dot: "bg-fg-subtle", label: "Draft", rank: 2 },
  paid: { dot: "bg-[var(--success)]", label: "Paid", rank: 3 },
};

function Box({ state, onChange, label }: { state: boolean | "mixed"; onChange: () => void; label: string }) {
  const on = state !== false;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state}
      aria-label={label}
      onClick={onChange}
      className={`grid size-4 shrink-0 place-items-center rounded-[5px] transition-colors ${ring} ${
        on ? "bg-[var(--select)] text-white" : "bg-surface shadow-[inset_0_0_0_1px_var(--track-strong)] hover:shadow-[inset_0_0_0_1px_var(--fg-subtle)]"
      }`}
    >
      {state === true && <Check size={12} strokeWidth={2.5} />}
      {state === "mixed" && <Minus size={12} strokeWidth={2.5} />}
    </button>
  );
}

function toCsv(rows: InvoiceRow[]) {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const head = ["Customer", "Reference", "Email", "Status", "Issued", "Amount"];
  const body = rows.map((r) =>
    [r.customer, r.reference ?? "", r.email ?? "", STATUS[r.status].label, r.issued.toISOString().slice(0, 10), String(r.amount)].map(esc).join(","),
  );
  return [head.join(","), ...body].join("\n");
}

export function DataTable({
  rows,
  pageSize = 5,
  currency = "USD",
  onRemind,
  onExport,
  onNew,
  onDownload,
  className = "",
}: DataTableProps) {
  const reduce = useReduce();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "issued", dir: -1 });
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const money = useMemo(() => new Intl.NumberFormat("en-US", { style: "currency", currency }), [currency]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? rows.filter((r) => [r.customer, r.reference, r.email, STATUS[r.status].label].some((v) => v?.toLowerCase().includes(q)))
      : rows;
    const val = (r: InvoiceRow) =>
      sort.key === "customer" ? r.customer.toLowerCase() : sort.key === "status" ? STATUS[r.status].rank : sort.key === "issued" ? +r.issued : r.amount;
    return [...list].sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * sort.dir);
  }, [rows, query, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * pageSize, current * pageSize + pageSize);
  const pickedRows = rows.filter((r) => picked.has(r.id));
  const pageState: boolean | "mixed" = visible.length && visible.every((r) => picked.has(r.id)) ? true : visible.some((r) => picked.has(r.id)) ? "mixed" : false;

  function toggle(id: string) {
    const next = new Set(picked);
    next.has(id) ? next.delete(id) : next.add(id);
    setPicked(next);
  }
  function togglePage() {
    const next = new Set(picked);
    if (pageState === true) visible.forEach((r) => next.delete(r.id));
    else visible.forEach((r) => next.add(r.id));
    setPicked(next);
  }
  function sortBy(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "customer" ? 1 : -1 }));
  }
  function exportRows() {
    const list = pickedRows.length ? pickedRows : filtered;
    if (onExport) return onExport(list);
    const url = URL.createObjectURL(new Blob([toCsv(list)], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "invoices.csv" });
    a.click();
    URL.revokeObjectURL(url);
  }

  const Th = ({ k, children, align = "left" }: { k: SortKey; children: ReactNode; align?: "left" | "right" }) => {
    const active = sort.key === k;
    return (
      <th scope="col" aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className={`px-3 font-medium ${align === "right" ? "text-right" : "text-left"}`}>
        <button
          type="button"
          onClick={() => sortBy(k)}
          className={`inline-flex h-7 items-center gap-1 rounded-full text-[12px] ${ring} ${active ? "text-fg" : "text-fg-subtle hover:text-fg"}`}
        >
          {children}
          {active && (sort.dir === 1 ? <ArrowUp size={12} strokeWidth={2} /> : <ArrowDown size={12} strokeWidth={2} />)}
        </button>
      </th>
    );
  };

  return (
    <div className={`relative overflow-hidden rounded-[20px] bg-surface shadow-[var(--shadow-card)] ${className}`}>
      <div className="flex items-center gap-2 p-2.5">
        <label className="relative flex h-9 min-w-0 flex-1 items-center rounded-full bg-subtle shadow-[var(--shadow-hairline)] focus-within:ring-2 focus-within:ring-[var(--select)] sm:max-w-64">
          <Search size={16} strokeWidth={1.5} className="ml-3 shrink-0 text-fg-subtle" aria-hidden />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Search invoices"
            aria-label="Search invoices"
            className="h-full min-w-0 flex-1 bg-transparent px-2 text-[13px] text-fg outline-none placeholder:text-fg-subtle"
          />
        </label>
        <span className="flex-1" />
        <button
          type="button"
          onClick={exportRows}
          className={`inline-flex h-9 items-center gap-1.5 rounded-full bg-raised px-3.5 text-[13px] font-medium text-fg shadow-[var(--shadow-btn-secondary)] ${ring}`}
        >
          <Download size={16} strokeWidth={1.5} aria-hidden />
          Export
        </button>
        <button
          type="button"
          onClick={onNew}
          className={`inline-flex h-9 items-center gap-1.5 rounded-full bg-inverse px-3.5 text-[13px] font-medium text-inverse-fg shadow-[var(--shadow-btn-primary)] ${ring}`}
        >
          <Plus size={16} strokeWidth={1.5} aria-hidden />
          New invoice
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] border-collapse">
          <thead className="bg-subtle">
            <tr className="h-9">
              <th scope="col" className="w-10 pl-4">
                <Box state={pageState} onChange={togglePage} label="Select all on this page" />
              </th>
              <Th k="customer">Customer</Th>
              <Th k="status">Status</Th>
              <Th k="issued">Issued</Th>
              <Th k="amount" align="right">Amount</Th>
              <th scope="col" className="w-12">
                <span className="sr-only">Download</span>
              </th>
            </tr>
          </thead>
          <motion.tbody layout={!reduce}>
            <AnimatePresence initial={false} mode="popLayout">
              {visible.map((r) => {
                const on = picked.has(r.id);
                return (
                  <motion.tr
                    key={r.id}
                    layout={!reduce}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={reduce ? { duration: 0 } : spring}
                    aria-selected={on}
                    className={`h-[60px] border-t border-[var(--border-soft)] transition-colors ${on ? "bg-select-soft" : "hover:bg-subtle"}`}
                  >
                    <td className="pl-4">
                      <Box state={on} onChange={() => toggle(r.id)} label={`Select ${r.customer}`} />
                    </td>
                    <td className="px-3">
                      <div className="flex items-center gap-2.5">
                        <span className="grid size-7 shrink-0 place-items-center overflow-hidden rounded-[8px] bg-muted text-[12px] font-semibold text-fg-muted shadow-[var(--shadow-hairline)]">
                          {r.logo ?? r.customer[0]}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium leading-[18px] text-fg">{r.customer}</p>
                          <p className="truncate text-[11px] leading-4 text-fg-subtle">{[r.reference, r.email].filter(Boolean).join(" · ")}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3">
                      <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-fg">
                        <span className={`size-1.5 rounded-full ${STATUS[r.status].dot}`} aria-hidden />
                        {STATUS[r.status].label}
                      </span>
                    </td>
                    <td className="px-3 text-[13px] text-fg-muted tabular-nums">
                      {r.issued.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                    </td>
                    <td className="px-3 text-right text-[13px] font-semibold text-fg tabular-nums">{money.format(r.amount)}</td>
                    <td className="pr-3 text-right">
                      <button
                        type="button"
                        aria-label={`Download ${r.reference ?? r.customer}`}
                        onClick={() => onDownload?.(r)}
                        className={`grid size-8 place-items-center rounded-full text-fg-subtle hover:bg-muted hover:text-fg ${ring}`}
                      >
                        <Download size={16} strokeWidth={1.5} />
                      </button>
                    </td>
                  </motion.tr>
                );
              })}
            </AnimatePresence>
            {visible.length === 0 && (
              <tr>
                <td colSpan={6} className="h-32 text-center text-[13px] text-fg-subtle">
                  No invoices match “{query}”.
                </td>
              </tr>
            )}
          </motion.tbody>
        </table>
      </div>

      <footer className="flex items-center gap-2 border-t border-[var(--border-soft)] px-4 py-2.5">
        <p className="mr-auto text-[12px] text-fg-subtle tabular-nums">
          {filtered.length
            ? `Showing ${current * pageSize + 1}–${current * pageSize + visible.length} of ${filtered.length} invoices`
            : "No invoices"}
        </p>
        <nav aria-label="Pages" className="flex items-center gap-1">
          <button type="button" aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)} className={`grid size-8 place-items-center rounded-full text-fg-muted hover:bg-muted disabled:opacity-40 ${ring}`}>
            <ChevronLeft size={16} strokeWidth={1.5} />
          </button>
          {Array.from({ length: pages }, (_, i) => (
            <button
              key={i}
              type="button"
              aria-current={i === current ? "page" : undefined}
              onClick={() => setPage(i)}
              className={`grid size-8 place-items-center rounded-full text-[12px] font-medium tabular-nums ${ring} ${
                i === current ? "bg-muted text-fg" : "text-fg-subtle hover:text-fg"
              }`}
            >
              {i + 1}
            </button>
          ))}
          <button type="button" aria-label="Next page" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} className={`grid size-8 place-items-center rounded-full text-fg-muted hover:bg-muted disabled:opacity-40 ${ring}`}>
            <ChevronRight size={16} strokeWidth={1.5} />
          </button>
        </nav>
      </footer>

      {/* Bulk bar: slides up when rows are ticked. */}
      <AnimatePresence>
        {picked.size > 0 && (
          <motion.div
            role="toolbar"
            aria-label="Bulk actions"
            initial={reduce ? { opacity: 0 } : { y: 24, opacity: 0, x: "-50%" }}
            animate={{ y: 0, opacity: 1, x: "-50%" }}
            exit={reduce ? { opacity: 0 } : { y: 24, opacity: 0, x: "-50%" }}
            transition={spring}
            className="absolute bottom-3 left-1/2 z-10 flex items-center gap-1 rounded-full bg-inverse py-1 pr-1 pl-3.5 text-inverse-fg shadow-[var(--shadow-overlay)]"
          >
            <span className="text-[13px] font-medium tabular-nums">{picked.size} selected</span>
            <button
              type="button"
              onClick={() => {
                onRemind?.(pickedRows);
                setPicked(new Set());
              }}
              className={`ml-2 inline-flex h-8 items-center gap-1.5 rounded-full bg-white/10 px-3 text-[13px] font-medium hover:bg-white/20 dark:bg-black/10 dark:hover:bg-black/20 ${ring}`}
            >
              <Bell size={14} strokeWidth={1.5} aria-hidden />
              Send reminders
            </button>
            <button type="button" aria-label="Clear selection" onClick={() => setPicked(new Set())} className={`grid size-8 place-items-center rounded-full hover:bg-white/10 dark:hover:bg-black/10 ${ring}`}>
              <X size={14} strokeWidth={1.5} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
