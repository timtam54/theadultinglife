"use client";

import { GuardedLink as Link } from "@/components/GuardedLink";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { statusLabel, type ReceiptRow, type ReceiptStatus } from "@/lib/db/receipts";
import { truncateForRow } from "@/lib/ui/truncate";
import { EditReceiptModal } from "@/components/EditReceiptModal";
import { confirmDialog } from "@/components/confirm-dialog";

interface CategoryTotal {
  category: string;
  total: number;
  deductible: number;
  count: number;
}

function formatFyLabel(financialYear: string): string {
  const match = financialYear.match(/^(\d{4})-(\d{4})$/);
  if (!match) return financialYear;
  return `${match[1]}–${match[2].slice(2)}`;
}

function formatFyRange(financialYear: string): string {
  const match = financialYear.match(/^(\d{4})-(\d{4})$/);
  if (!match) return financialYear;
  return `1 Jul ${match[1]} – 30 Jun ${match[2]}`;
}

const MONTHS = [
  { n: 7, label: "July" },
  { n: 8, label: "August" },
  { n: 9, label: "September" },
  { n: 10, label: "October" },
  { n: 11, label: "November" },
  { n: 12, label: "December" },
  { n: 1, label: "January" },
  { n: 2, label: "February" },
  { n: 3, label: "March" },
  { n: 4, label: "April" },
  { n: 5, label: "May" },
  { n: 6, label: "June" },
];

function monthLabel(m: number): string {
  return MONTHS.find((x) => x.n === m)?.label ?? String(m);
}

/** Phone-sized month picker: ‹ [Full financial year / July (2) …] ›. */
function MonthStepper({
  month,
  counts,
  onChange,
}: {
  month: number | null;
  counts: Map<number, number>;
  onChange: (month: number | null) => void;
}) {
  // The full year first, then July → June.
  const order: (number | null)[] = [null, ...MONTHS.map((m) => m.n)];
  const at = order.indexOf(month);
  const step = (by: number) => onChange(order[Math.min(order.length - 1, Math.max(0, at + by))]);
  const arrow =
    "no-hover-fx h-9 w-9 shrink-0 rounded-xl border border-tal-line bg-white text-tal-plum disabled:opacity-40";
  return (
    <div className="flex w-full items-center gap-2 sm:hidden">
      <button type="button" aria-label="Previous month" onClick={() => step(-1)} disabled={at <= 0} className={arrow}>
        ‹
      </button>
      <select
        aria-label="Month"
        value={month ?? ""}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        className="h-9 min-w-0 flex-1 rounded-xl border border-tal-line bg-white px-3 text-sm text-tal-plum"
      >
        <option value="">Full financial year</option>
        {MONTHS.map((m) => {
          const c = counts.get(m.n) ?? 0;
          return (
            <option key={m.n} value={m.n}>
              {m.label}
              {c > 0 ? ` (${c})` : ""}
            </option>
          );
        })}
      </select>
      <button
        type="button"
        aria-label="Next month"
        onClick={() => step(1)}
        disabled={at >= order.length - 1}
        className={arrow}
      >
        ›
      </button>
    </div>
  );
}

function currency(n: number): string {
  return new Intl.NumberFormat("en-AU", {
    style: "currency",
    currency: "AUD",
  }).format(n);
}

interface Props {
  receipts: ReceiptRow[];
  rollup: {
    categories: CategoryTotal[];
    total: number;
    deductibleTotal: number;
  };
  financialYear: string;
  month: number | null;
  availableYears: string[];
  /** Receipts per month across the whole financial year (for the picker). */
  monthCounts: Record<number, number>;
}

export function ReceiptsClient({
  receipts,
  rollup,
  financialYear,
  month,
  availableYears,
  monthCounts: yearMonthCounts,
}: Props) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [emailOpen, setEmailOpen] = useState(false);
  const [toEmail, setToEmail] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<string | null>(null);
  const [busyDelete, setBusyDelete] = useState<string | null>(null);
  const [busyStatus, setBusyStatus] = useState<string | null>(null);
  const [editing, setEditing] = useState<ReceiptRow | null>(null);
  const [viewMode, setViewMode] = useState<"card" | "table">("card");
  const [statusFilter, setStatusFilter] = useState<ReceiptStatus | "all">(
    "all"
  );
  const [supplierFilter, setSupplierFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  const monthCounts = useMemo(
    () => new Map(Object.entries(yearMonthCounts).map(([m, n]) => [Number(m), n])),
    [yearMonthCounts]
  );

  const statusCounts = useMemo(() => {
    const m: Record<ReceiptStatus, number> = {
      needs_checking: 0,
      personal: 0,
      ready: 0,
    };
    for (const r of receipts) m[r.status] = (m[r.status] ?? 0) + 1;
    return m;
  }, [receipts]);

  const uniqueCategories = useMemo(() => {
    const set = new Set<string>();
    for (const r of receipts) if (r.category) set.add(r.category);
    return Array.from(set).sort();
  }, [receipts]);

  const uniqueSuppliers = useMemo(() => {
    const set = new Set<string>();
    for (const r of receipts) if (r.supplier) set.add(r.supplier);
    return Array.from(set).sort();
  }, [receipts]);

  const visibleReceipts = useMemo(() => {
    const supNeedle = supplierFilter.trim().toLowerCase();
    return receipts.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (categoryFilter && (r.category ?? "") !== categoryFilter) return false;
      if (
        supNeedle &&
        !(r.supplier ?? "").toLowerCase().includes(supNeedle)
      ) {
        return false;
      }
      return true;
    });
  }, [receipts, statusFilter, categoryFilter, supplierFilter]);

  const activeFilterCount =
    (statusFilter !== "all" ? 1 : 0) +
    (categoryFilter ? 1 : 0) +
    (supplierFilter.trim() ? 1 : 0);

  const filteredTotals = useMemo(() => {
    let total = 0;
    let deductible = 0;
    const byCat = new Map<string, { total: number; count: number }>();
    for (const r of visibleReceipts) {
      const amt = Number(r.amount);
      total += amt;
      if (r.status !== "personal") deductible += Number(r.deductible_amount);
      const cat = r.category ?? "Uncategorised";
      const c = byCat.get(cat) ?? { total: 0, count: 0 };
      c.total += amt;
      c.count += 1;
      byCat.set(cat, c);
    }
    const categories = Array.from(byCat.entries())
      .map(([category, v]) => ({ category, total: v.total, count: v.count }))
      .sort((a, b) => b.total - a.total);
    return { total, deductibleTotal: deductible, categories };
  }, [visibleReceipts]);

  function buildExportUrl(format: "csv" | "xlsx" | "pdf"): string {
    const p = new URLSearchParams();
    p.set("format", format);
    p.set("fy", financialYear);
    if (month) p.set("month", String(month));
    if (statusFilter !== "all") p.set("status", statusFilter);
    if (categoryFilter) p.set("category", categoryFilter);
    if (supplierFilter.trim()) p.set("supplier", supplierFilter.trim());
    return `/api/receipts/export?${p.toString()}`;
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAll() {
    setSelected(new Set(visibleReceipts.map((r) => r.id)));
  }

  function clearSelection() {
    setSelected(new Set());
  }

  async function sendEmail() {
    if (selected.size === 0 || !toEmail.trim()) return;
    setSending(true);
    setSendResult(null);
    try {
      const res = await fetch("/api/receipts/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          receiptIds: Array.from(selected),
          toEmail: toEmail.trim(),
          message: message.trim() || undefined,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body?.message ?? body?.error ?? "email_failed");
      }
      if (body.stubbed) {
        setSendResult(
          `Prepared ${body.attached} receipt(s). Email is not configured on this server — email was not actually sent (dev mode).`
        );
      } else {
        setSendResult(
          `Sent ${body.attached} receipt(s) to ${toEmail.trim()}.`
        );
        setSelected(new Set());
      }
    } catch (e) {
      setSendResult(e instanceof Error ? e.message : "email_failed");
    } finally {
      setSending(false);
    }
  }

  async function deleteReceipt(id: string) {
    if (!(await confirmDialog("Delete this receipt?\nThis can't be undone."))) return;
    setBusyDelete(id);
    try {
      const res = await fetch(`/api/receipts/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("delete_failed");
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "delete_failed");
    } finally {
      setBusyDelete(null);
    }
  }

  async function changeStatus(id: string, status: ReceiptStatus) {
    setBusyStatus(id);
    try {
      const res = await fetch(`/api/receipts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error("status_failed");
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "status_failed");
    } finally {
      setBusyStatus(null);
    }
  }

  return (
    <div>
      <div className="flex items-center gap-2 text-sm mb-3 flex-wrap">
        <Link
          href="/dashboard"
          className="text-tal-plum-soft hover:text-tal-plum transition-colors"
        >
          Dashboard
        </Link>
        <span className="text-tal-plum-soft/50" aria-hidden>
          /
        </span>
        <span className="text-tal-plum-soft">Receipts</span>
      </div>

      <div className="rounded-2xl bg-black text-white px-6 py-4 mb-6 shadow-md">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white/15 shrink-0"
              aria-hidden
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <path
                  d="M4 8h3l2-3h6l2 3h3v11H4V8Z"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinejoin="round"
                />
                <circle
                  cx="12"
                  cy="13"
                  r="3.5"
                  stroke="currentColor"
                  strokeWidth="1.7"
                />
              </svg>
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-2xl leading-tight">
                Receipt Register
              </h1>
              <p className="text-sm text-white/80 mt-1 max-w-xl">
                Photograph or upload a receipt and check the details.
              </p>
            </div>
          </div>
          <Link
            href="/receipts/new"
            data-tour="receipts-add"
            className="h-10 px-4 rounded-xl bg-white text-tal-plum text-sm font-medium hover:bg-white/90 flex items-center gap-2 shrink-0"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path
                d="M12 5v14M5 12h14"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            Add receipt
          </Link>
        </div>
      </div>

      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <label className="text-sm text-tal-plum-soft">Financial year</label>
        <select
          value={financialYear}
          onChange={(e) => {
            const params = new URLSearchParams();
            params.set("fy", e.target.value);
            if (month) params.set("month", String(month));
            router.push(`/receipts?${params.toString()}`);
          }}
          className="h-9 px-3 rounded-xl border border-tal-line bg-white text-sm text-tal-plum"
        >
          {availableYears.map((y) => (
            <option key={y} value={y}>
              {formatFyLabel(y)}
            </option>
          ))}
        </select>

        {/* Phones: one compact month picker (‹ month ›) instead of 13 buttons. */}
        <MonthStepper
          month={month}
          counts={monthCounts}
          onChange={(m) => {
            const params = new URLSearchParams();
            params.set("fy", financialYear);
            if (m) params.set("month", String(m));
            router.push(`/receipts?${params.toString()}`);
          }}
        />

        <div className="hidden sm:flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={() => {
              const params = new URLSearchParams();
              params.set("fy", financialYear);
              router.push(`/receipts?${params.toString()}`);
            }}
            title={formatFyRange(financialYear)}
            className={`h-8 px-3 rounded-full text-xs border ${
              month === null
                ? "bg-black text-white border-black"
                : "border-tal-line bg-white text-tal-plum hover:bg-tal-cream-soft"
            }`}
          >
            Full financial year
          </button>
          {MONTHS.map((m) => {
            const count = monthCounts.get(m.n) ?? 0;
            const active = month === m.n;
            return (
              <button
                key={m.n}
                type="button"
                onClick={() => {
                  const params = new URLSearchParams();
                  params.set("fy", financialYear);
                  params.set("month", String(m.n));
                  router.push(`/receipts?${params.toString()}`);
                }}
                className={`h-8 px-3 rounded-full text-xs border ${
                  active
                    ? "bg-black text-white border-black"
                    : "border-tal-line bg-white text-tal-plum hover:bg-tal-cream-soft"
                }`}
              >
                {m.label}
                {count > 0 && (
                  <span
                    className={`ml-1 ${
                      active ? "text-white/80" : "text-tal-plum-soft"
                    }`}
                  >
                    ({count})
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <label className="text-sm text-tal-plum-soft">Supplier</label>
        <input
          type="text"
          value={supplierFilter}
          onChange={(e) => setSupplierFilter(e.target.value)}
          list="supplier-suggestions"
          placeholder="Search supplier…"
          className="h-9 px-3 rounded-xl border border-tal-line bg-white text-sm text-tal-plum min-w-0 w-full sm:w-auto sm:min-w-[180px]"
        />
        <datalist id="supplier-suggestions">
          {uniqueSuppliers.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <label className="text-sm text-tal-plum-soft sm:ml-2">Category</label>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-9 px-3 rounded-xl border border-tal-line bg-white text-sm text-tal-plum"
        >
          <option value="">All</option>
          {uniqueCategories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setStatusFilter("all");
              setCategoryFilter("");
              setSupplierFilter("");
            }}
            className="h-9 px-3 rounded-xl text-xs border border-tal-line bg-white text-tal-plum hover:bg-tal-cream-soft"
          >
            Clear filters ({activeFilterCount})
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 mb-4 flex-wrap">
        <span className="text-sm text-tal-plum-soft">Status</span>
        {(
          [
            { v: "all", label: "All", count: receipts.length },
            {
              v: "needs_checking",
              label: "Needs checking",
              count: statusCounts.needs_checking,
            },
            {
              v: "ready",
              label: "Ready for accountant",
              count: statusCounts.ready,
            },
            {
              v: "personal",
              label: "Personal",
              count: statusCounts.personal,
            },
          ] as const
        ).map((s) => {
          const active = statusFilter === s.v;
          return (
            <button
              key={s.v}
              type="button"
              onClick={() =>
                setStatusFilter(s.v as ReceiptStatus | "all")
              }
              className={`h-8 px-3 rounded-full text-xs border ${
                active
                  ? "bg-black text-white border-black"
                  : "border-tal-line bg-white text-tal-plum hover:bg-tal-cream-soft"
              }`}
            >
              {s.label}
              {s.count > 0 && (
                <span
                  className={`ml-1 ${
                    active ? "text-white/80" : "text-tal-plum-soft"
                  }`}
                >
                  ({s.count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-3">
          <div className="rounded-2xl border border-tal-line bg-white p-4">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
              <div className="text-sm text-tal-plum-soft">
                {visibleReceipts.length} receipt
                {visibleReceipts.length === 1 ? "" : "s"} —{" "}
                {month ? monthLabel(month) : "full financial year"}
                {statusFilter !== "all" && (
                  <> · {statusLabel(statusFilter)}</>
                )}
              </div>
              {/* Wraps on phones instead of pushing the page sideways. */}
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <div className="inline-flex items-center rounded-lg border border-tal-line bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode("card")}
                    aria-pressed={viewMode === "card"}
                    title="Card view"
                    className={`h-7 px-2.5 rounded-md text-xs font-medium ${
                      viewMode === "card"
                        ? "bg-black text-white"
                        : "text-tal-plum hover:bg-tal-cream-soft"
                    }`}
                  >
                    Cards
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("table")}
                    aria-pressed={viewMode === "table"}
                    title="Table view"
                    className={`h-7 px-2.5 rounded-md text-xs font-medium ${
                      viewMode === "table"
                        ? "bg-black text-white"
                        : "text-tal-plum hover:bg-tal-cream-soft"
                    }`}
                  >
                    Table
                  </button>
                </div>
                {selected.size > 0 && (
                  <>
                    <span className="text-sm text-tal-plum">
                      {selected.size} selected
                    </span>
                    <button
                      type="button"
                      onClick={clearSelection}
                      className="h-8 px-3 rounded-lg text-xs border border-tal-line bg-white text-tal-plum hover:bg-tal-cream-soft"
                    >
                      Clear
                    </button>
                  </>
                )}
                {visibleReceipts.length > 0 && (
                  <button
                    type="button"
                    onClick={selectAll}
                    className="h-8 px-3 rounded-lg text-xs border border-tal-line bg-white text-tal-plum hover:bg-tal-cream-soft"
                  >
                    Select all
                  </button>
                )}
                <div className="inline-flex items-center gap-1 rounded-lg border border-tal-line bg-white p-0.5">
                  <span className="text-[10px] text-tal-plum-soft px-2">
                    Export view
                  </span>
                  <a
                    href={buildExportUrl("csv")}
                    className="h-7 px-2 rounded-md text-xs text-tal-plum hover:bg-tal-cream-soft inline-flex items-center"
                    title="Download filtered receipts as CSV"
                  >
                    CSV
                  </a>
                  <a
                    href={buildExportUrl("xlsx")}
                    className="h-7 px-2 rounded-md text-xs text-tal-plum hover:bg-tal-cream-soft inline-flex items-center"
                    title="Download filtered receipts as Excel"
                  >
                    Excel
                  </a>
                  <a
                    href={buildExportUrl("pdf")}
                    className="h-7 px-2 rounded-md text-xs text-tal-plum hover:bg-tal-cream-soft inline-flex items-center"
                    title="One-page PDF summary of the filtered view"
                  >
                    PDF
                  </a>
                </div>
                <button
                  type="button"
                  disabled={selected.size === 0}
                  onClick={() => setEmailOpen((v) => !v)}
                  title={
                    selected.size === 0
                      ? "Select one or more receipts first"
                      : "Emails a CSV register + each attached receipt file to your accountant"
                  }
                  aria-describedby="email-selected-hint"
                  className="h-8 px-3 rounded-lg text-xs bg-black text-white hover:bg-black/85 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {selected.size === 0
                    ? "Email selected"
                    : `Email ${selected.size} selected`}
                </button>
              </div>
            </div>
            <p
              id="email-selected-hint"
              className="text-[11px] text-tal-plum-soft mb-3 -mt-1"
            >
              {selected.size === 0
                ? "Tick receipts on the left to email them to your accountant, or use Export view to download the full filtered list."
                : `Emails a CSV register + ${selected.size} attached receipt file${selected.size === 1 ? "" : "s"} to the address you provide. Not sent anywhere else.`}
            </p>

            {emailOpen && selected.size > 0 && (
              <div className="mb-4 p-3 rounded-xl border border-tal-line bg-tal-cream-soft/40 space-y-2">
                <div className="text-xs text-tal-plum-soft">
                  Sends a CSV register of the {selected.size} selected receipt
                  {selected.size === 1 ? "" : "s"} plus each attached
                  photo/PDF to the address below. Typically your accountant —
                  the file isn&apos;t sent to the ATO.
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="email"
                    value={toEmail}
                    onChange={(e) => setToEmail(e.target.value)}
                    placeholder="accountant@example.com"
                    className="flex-1 h-9 px-3 rounded-xl border border-tal-line bg-white text-sm text-tal-plum"
                  />
                  <button
                    type="button"
                    onClick={sendEmail}
                    disabled={sending || !toEmail.trim()}
                    className="h-9 px-4 rounded-xl bg-black text-white text-sm font-medium hover:bg-black/85 disabled:opacity-60"
                  >
                    {sending ? "Sending…" : `Send ${selected.size} receipt${selected.size === 1 ? "" : "s"}`}
                  </button>
                </div>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Optional note to include with the email…"
                  className="w-full h-16 px-3 py-2 rounded-xl border border-tal-line bg-white text-sm text-tal-plum resize-y"
                />
                {sendResult && (
                  <div className="text-sm text-tal-plum">{sendResult}</div>
                )}
              </div>
            )}

            {visibleReceipts.length === 0 ? (
              <div className="text-center py-10">
                <p className="text-tal-plum-soft mb-3">
                  {statusFilter === "all"
                    ? `No receipts yet for this ${
                        month ? "month" : "financial year"
                      }.`
                    : `No "${statusLabel(statusFilter)}" receipts here.`}
                </p>
                <Link
                  href="/receipts/new"
                  className="inline-block h-9 px-4 rounded-xl bg-black text-white text-sm font-medium hover:bg-black/85 leading-9"
                >
                  Add your first receipt
                </Link>
              </div>
            ) : viewMode === "card" ? (
              <ul className="space-y-2 pt-1 pb-2">
                {visibleReceipts.map((r) => {
                  const isChecked = selected.has(r.id);
                  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
                  return (
                    <li
                      key={r.id}
                      onClick={() => setEditing(r)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setEditing(r);
                        }
                      }}
                      className="relative py-3 px-4 flex items-start gap-3 cursor-pointer rounded-xl border border-tal-line bg-white transition-all duration-150 origin-center hover:scale-[1.05] hover:bg-tal-cream-soft hover:shadow-md hover:border-tal-plum/30 hover:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tal-plum focus-visible:ring-offset-2"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggle(r.id)}
                        onClick={stop}
                        className="mt-1 h-4 w-4"
                        aria-label="Select receipt"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <span
                            className="font-medium text-tal-plum break-all"
                            title={r.supplier ?? "Unknown supplier"}
                          >
                            {truncateForRow(r.supplier ?? "Unknown supplier", 40)}
                          </span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded-full uppercase tracking-wide ${
                              r.status === "ready"
                                ? "bg-emerald-100 text-emerald-800"
                                : r.status === "personal"
                                  ? "bg-tal-cream text-tal-plum-soft"
                                  : "bg-amber-100 text-amber-800"
                            }`}
                            title={`Status: ${statusLabel(r.status)}`}
                          >
                            {r.status === "needs_checking"
                              ? "Needs check"
                              : r.status === "personal"
                                ? "Personal"
                                : "Ready"}
                          </span>
                          {r.category && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-tal-cream-soft text-tal-plum-soft">
                              {r.category}
                            </span>
                          )}
                          {r.ai_confidence && (
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded-full uppercase tracking-wide ${
                                r.ai_confidence === "high"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : r.ai_confidence === "medium"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-red-100 text-red-800"
                              }`}
                              title={`AI confidence: ${r.ai_confidence}`}
                            >
                              AI {r.ai_confidence}
                            </span>
                          )}
                          {r.file_path && (
                            <span
                              className="text-[10px] text-tal-plum-soft"
                              title="Receipt image/PDF attached"
                            >
                              📎
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-tal-plum-soft mt-0.5">
                          {r.receipt_date} · {monthLabel(r.month)}{" "}
                          {r.payment_method ? `· ${r.payment_method}` : ""}
                        </div>
                        {r.description && (
                          <div
                            className="text-sm text-tal-plum-soft mt-1 break-all"
                            title={r.description}
                          >
                            {truncateForRow(r.description, 60)}
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="flex items-center justify-end gap-2">
                          <div
                            className={
                              "font-medium " +
                              (Number(r.amount) < 0
                                ? "text-rose-700"
                                : "text-tal-plum")
                            }
                            title={Number(r.amount) < 0 ? "Refund" : undefined}
                          >
                            {currency(Number(r.amount))}
                            {Number(r.amount) < 0 && (
                              <span className="text-[10px] ml-1">refund</span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              stop(e);
                              deleteReceipt(r.id);
                            }}
                            disabled={busyDelete === r.id}
                            aria-label="Delete receipt"
                            title="Delete receipt"
                            className="h-8 w-8 rounded-full text-red-600 hover:bg-red-50 hover:text-red-700 flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                          >
                            {busyDelete === r.id ? (
                              <span className="text-[10px]">…</span>
                            ) : (
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                                <path d="M18 6L6 18M6 6l12 12" />
                              </svg>
                            )}
                          </button>
                        </div>
                        {r.status !== "personal" &&
                          Number(r.deductible_amount) > 0 && (
                            <div className="text-xs text-emerald-700">
                              {currency(Number(r.deductible_amount))}{" "}
                              potentially
                            </div>
                          )}
                        <select
                          value={r.status}
                          onChange={(e) =>
                            changeStatus(
                              r.id,
                              e.target.value as ReceiptStatus
                            )
                          }
                          onClick={stop}
                          disabled={busyStatus === r.id}
                          aria-label="Change status"
                          className="mt-1 h-7 text-[11px] rounded-md border border-tal-line bg-white text-tal-plum px-1.5"
                        >
                          <option value="needs_checking">Needs checking</option>
                          <option value="personal">Personal</option>
                          <option value="ready">Ready</option>
                        </select>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="overflow-x-auto -mx-4">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[10px] uppercase tracking-widest text-tal-plum-soft border-b border-tal-line">
                      <th className="py-2 px-2 font-medium w-8"></th>
                      <th className="py-2 px-2 font-medium">Date</th>
                      <th className="py-2 px-2 font-medium">Supplier</th>
                      <th className="py-2 px-2 font-medium">Category</th>
                      <th className="py-2 px-2 font-medium">Status</th>
                      <th className="py-2 px-2 font-medium text-right">Amount</th>
                      <th className="py-2 px-2 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-tal-line">
                    {visibleReceipts.map((r) => {
                      const isChecked = selected.has(r.id);
                      const stop = (e: React.SyntheticEvent) => e.stopPropagation();
                      return (
                        <tr
                          key={r.id}
                          onClick={() => setEditing(r)}
                          className="cursor-pointer hover:bg-tal-cream-soft/40"
                        >
                          <td className="py-2 px-2">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggle(r.id)}
                              onClick={stop}
                              className="h-4 w-4"
                              aria-label="Select receipt"
                            />
                          </td>
                          <td className="py-2 px-2 text-tal-plum-soft whitespace-nowrap">
                            {r.receipt_date}
                          </td>
                          <td className="py-2 px-2 text-tal-plum">
                            <div
                              className="font-medium break-all"
                              title={r.supplier ?? "Unknown supplier"}
                            >
                              {truncateForRow(r.supplier ?? "Unknown supplier", 40)}
                            </div>
                            {r.description && (
                              <div
                                className="text-xs text-tal-plum-soft break-all"
                                title={r.description}
                              >
                                {truncateForRow(r.description, 60)}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2 text-tal-plum-soft">
                            {r.category ?? "—"}
                          </td>
                          <td className="py-2 px-2">
                            <select
                              value={r.status}
                              onChange={(e) =>
                                changeStatus(
                                  r.id,
                                  e.target.value as ReceiptStatus
                                )
                              }
                              onClick={stop}
                              disabled={busyStatus === r.id}
                              aria-label="Change status"
                              className="h-7 text-[11px] rounded-md border border-tal-line bg-white text-tal-plum px-1.5"
                            >
                              <option value="needs_checking">Needs checking</option>
                              <option value="personal">Personal</option>
                              <option value="ready">Ready</option>
                            </select>
                          </td>
                          <td className="py-2 px-2 text-right whitespace-nowrap">
                            <div
                              className={
                                "font-medium " +
                                (Number(r.amount) < 0
                                  ? "text-rose-700"
                                  : "text-tal-plum")
                              }
                            >
                              {currency(Number(r.amount))}
                            </div>
                            {r.status !== "personal" &&
                              Number(r.deductible_amount) > 0 && (
                                <div className="text-[10px] text-emerald-700">
                                  {currency(Number(r.deductible_amount))} pot.
                                </div>
                              )}
                          </td>
                          <td className="py-2 px-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                stop(e);
                                deleteReceipt(r.id);
                              }}
                              disabled={busyDelete === r.id}
                              aria-label="Delete receipt"
                              title="Delete receipt"
                              className="h-8 w-8 rounded-full text-red-600 hover:bg-red-50 hover:text-red-700 inline-flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                            >
                              {busyDelete === r.id ? (
                                <span className="text-[10px]">…</span>
                              ) : (
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                                  <path d="M18 6L6 18M6 6l12 12" />
                                </svg>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <div className="rounded-2xl border border-tal-line bg-white p-4">
            <div className="flex items-baseline justify-between mb-2">
              <h2 className="font-display text-lg text-tal-plum">Totals</h2>
              <span className="text-[10px] uppercase tracking-wider text-tal-plum-soft">
                {activeFilterCount > 0 || month
                  ? "filtered view"
                  : "whole year"}
              </span>
            </div>
            <div className="flex items-baseline justify-between mb-1">
              <span className="text-sm text-tal-plum-soft">Total spent</span>
              <span className="font-medium text-tal-plum">
                {currency(filteredTotals.total)}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-tal-plum-soft">
                Potentially deductible
              </span>
              <span className="font-medium text-emerald-700">
                {currency(filteredTotals.deductibleTotal)}
              </span>
            </div>
            {(activeFilterCount > 0 || month) && (
              <div className="mt-3 pt-3 border-t border-tal-line text-[11px] text-tal-plum-soft space-y-0.5">
                <div className="flex items-baseline justify-between">
                  <span>Whole year — total spent</span>
                  <span>{currency(rollup.total)}</span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span>Whole year — potentially deductible</span>
                  <span>{currency(rollup.deductibleTotal)}</span>
                </div>
              </div>
            )}
            <p className="mt-3 text-[11px] text-tal-plum-soft leading-snug">
              &ldquo;Potentially deductible&rdquo; is amount × work-related %
              on receipts marked <em>Ready for accountant</em>. Personal
              receipts are excluded. This isn&apos;t tax advice. Confirm
              what&apos;s actually claimable with your tax agent.
            </p>
          </div>

          <div className="rounded-2xl border border-tal-line bg-white p-4">
            <h2 className="font-display text-lg text-tal-plum mb-2">
              By category
            </h2>
            {filteredTotals.categories.length === 0 ? (
              <p className="text-sm text-tal-plum-soft">Nothing to show yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {filteredTotals.categories.map((c) => (
                  <li
                    key={c.category}
                    className="flex items-baseline justify-between text-sm"
                  >
                    <span className="text-tal-plum">{c.category}</span>
                    <span className="text-tal-plum-soft">
                      {currency(c.total)}{" "}
                      <span className="text-xs">({c.count})</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {editing && (
        <EditReceiptModal
          receipt={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
