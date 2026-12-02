"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { AuditRow } from "@/lib/db/types";
import IPGeolocationPopup from "@/components/IPGeolocationPopup";
import { confirmDialog } from "@/components/confirm-dialog";

type SortColumn = "created_at" | "username" | "page" | "action";
type SortDir = "asc" | "desc";
type Limit = 200 | 500 | 2000;

const LIMITS: readonly Limit[] = [200, 500, 2000] as const;

function fmt(dt: string): string {
  const d = new Date(dt);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function isIP(s: string): boolean {
  return (
    /^(\d{1,3}\.){3}\d{1,3}$/.test(s) ||
    /^([\da-f]{1,4}:){7}[\da-f]{1,4}$|^::1$|^::$/i.test(s)
  );
}

interface Summary {
  username: string;
  hitCount: number;
  lastAccess: string;
  mostVisitedPage: string;
  mostUsedPlatform: string;
  isAnon: boolean;
}

function buildSummaries(rows: AuditRow[]): Summary[] {
  const map = new Map<
    string,
    {
      hitCount: number;
      lastAccess: string;
      pageCounts: Map<string, number>;
      actionCounts: Map<string, number>;
    }
  >();

  for (const r of rows) {
    const cur = map.get(r.username) ?? {
      hitCount: 0,
      lastAccess: r.created_at,
      pageCounts: new Map<string, number>(),
      actionCounts: new Map<string, number>(),
    };
    cur.hitCount += 1;
    if (r.created_at > cur.lastAccess) cur.lastAccess = r.created_at;
    cur.pageCounts.set(r.page, (cur.pageCounts.get(r.page) ?? 0) + 1);
    cur.actionCounts.set(r.action, (cur.actionCounts.get(r.action) ?? 0) + 1);
    map.set(r.username, cur);
  }

  const summaries: Summary[] = [];
  for (const [username, v] of map) {
    let topPage = "";
    let topPageN = 0;
    for (const [p, n] of v.pageCounts)
      if (n > topPageN) {
        topPageN = n;
        topPage = p;
      }
    let topAction = "";
    let topActionN = 0;
    for (const [a, n] of v.actionCounts)
      if (n > topActionN) {
        topActionN = n;
        topAction = a;
      }
    summaries.push({
      username,
      hitCount: v.hitCount,
      lastAccess: v.lastAccess,
      mostVisitedPage: topPage,
      mostUsedPlatform: topAction,
      isAnon: isIP(username),
    });
  }
  summaries.sort((a, b) => b.hitCount - a.hitCount);
  return summaries;
}

function pageCardStyle(page: string): {
  border: string;
  gradientFrom: string;
  gradientTo: string;
  chip: string;
} {
  const c = (page.replace(/^\//, "").charAt(0) || "z").toLowerCase();
  const map: Record<
    string,
    { border: string; gradientFrom: string; gradientTo: string; chip: string }
  > = {
    a: { border: "#bfdbfe", gradientFrom: "#eff6ff", gradientTo: "#dbeafe", chip: "#1e40af" },
    b: { border: "#a7f3d0", gradientFrom: "#ecfdf5", gradientTo: "#d1fae5", chip: "#065f46" },
    c: { border: "#ddd6fe", gradientFrom: "#f5f3ff", gradientTo: "#ede9fe", chip: "#5b21b6" },
    d: { border: "#fde68a", gradientFrom: "#fffbeb", gradientTo: "#fef3c7", chip: "#92400e" },
    e: { border: "#fbcfe8", gradientFrom: "#fdf2f8", gradientTo: "#fce7f3", chip: "#9d174d" },
    f: { border: "#c7d2fe", gradientFrom: "#eef2ff", gradientTo: "#e0e7ff", chip: "#3730a3" },
    g: { border: "#99f6e4", gradientFrom: "#f0fdfa", gradientTo: "#ccfbf1", chip: "#115e59" },
    h: { border: "#fecdd3", gradientFrom: "#fff1f2", gradientTo: "#ffe4e6", chip: "#9f1239" },
    i: { border: "#a5f3fc", gradientFrom: "#ecfeff", gradientTo: "#cffafe", chip: "#155e75" },
    l: { border: "#d9f99d", gradientFrom: "#f7fee7", gradientTo: "#ecfccb", chip: "#3f6212" },
    r: { border: "#bae6fd", gradientFrom: "#f0f9ff", gradientTo: "#e0f2fe", chip: "#075985" },
    s: { border: "#fecaca", gradientFrom: "#fef2f2", gradientTo: "#fee2e2", chip: "#991b1b" },
  };
  return (
    map[c] ?? {
      border: "#e6dcd0",
      gradientFrom: "#fff5e6",
      gradientTo: "#fae6d0",
      chip: "black",
    }
  );
}

function buildDailyHits(rows: AuditRow[]): { date: string; hits: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const d = new Date(r.created_at);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([date, hits]) => ({ date, hits }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

function DailyChart({ data }: { data: { date: string; hits: number }[] }) {
  if (data.length === 0) {
    return (
      <div className="text-center py-16 text-tal-plum-soft">
        No activity yet.
      </div>
    );
  }

  const width = 900;
  const height = 320;
  const padL = 44;
  const padR = 16;
  const padT = 20;
  const padB = 44;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const max = Math.max(...data.map((d) => d.hits), 1);
  const yTicks = 4;
  const stepX = data.length > 1 ? innerW / (data.length - 1) : innerW;

  const points = data.map((d, i) => {
    const x = padL + i * stepX;
    const y = padT + innerH - (d.hits / max) * innerH;
    return { x, y, ...d };
  });

  const path = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");

  const areaPath =
    points.length > 0
      ? `${path} L${points[points.length - 1].x},${padT + innerH} L${points[0].x},${padT + innerH} Z`
      : "";

  const yTickVals = Array.from({ length: yTicks + 1 }, (_, i) =>
    Math.round((max * i) / yTicks)
  );

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto min-w-[600px]"
      >
        {yTickVals.map((v) => {
          const y = padT + innerH - (v / max) * innerH;
          return (
            <g key={v}>
              <line
                x1={padL}
                x2={padL + innerW}
                y1={y}
                y2={y}
                stroke="#e6dcd0"
                strokeDasharray="4 4"
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="11"
                fill="#8a7178"
              >
                {v}
              </text>
            </g>
          );
        })}
        <path d={areaPath} fill="black" fillOpacity="0.08" />
        <path d={path} stroke="black" strokeWidth={2.5} fill="none" />
        {points.map((p) => (
          <circle key={p.date} cx={p.x} cy={p.y} r={3.5} fill="black" />
        ))}
        {points.map((p, i) => {
          const showEvery = Math.max(1, Math.ceil(points.length / 12));
          if (i % showEvery !== 0 && i !== points.length - 1) return null;
          const [, mm, dd] = p.date.split("-");
          return (
            <text
              key={`lbl-${p.date}`}
              x={p.x}
              y={padT + innerH + 18}
              textAnchor="middle"
              fontSize="11"
              fill="#8a7178"
            >
              {dd}/{mm}
            </text>
          );
        })}
      </svg>
    </div>
  );
}

export function AuditView({
  initialAudits,
  defaultClearUsername,
}: {
  initialAudits: AuditRow[];
  defaultClearUsername: string;
}) {
  const [view, setView] = useState<"summary" | "details" | "chart">("summary");
  const [selectedIP, setSelectedIP] = useState<string | null>(null);
  const [audits, setAudits] = useState<AuditRow[]>(initialAudits);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState<Limit>(200);
  const [sortColumn, setSortColumn] = useState<SortColumn>("created_at");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [clearResult, setClearResult] = useState<string | null>(null);
  const isFirst = useRef(true);

  async function clearRowsFor(username: string) {
    if (!username) return;
    const ok = await confirmDialog(
      `Delete every audit row where username = "${username}"?\nThis can't be undone.`
    );
    if (!ok) return;
    setClearing(true);
    setClearResult(null);
    try {
      const res = await fetch("/api/admin/audit/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        deleted?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(body.error ?? "clear_failed");
      setClearResult(`Deleted ${body.deleted ?? 0} rows for ${username}.`);
      // Refresh the current view.
      setAudits((prev) => prev.filter((r) => r.username !== username));
    } catch (e) {
      setClearResult(
        e instanceof Error ? e.message : "clear_failed"
      );
    } finally {
      setClearing(false);
    }
  }

  const summaries = useMemo(() => buildSummaries(audits), [audits]);
  // Summary order: most hits (rank) or most recent first. Rank and its medals
  // always follow hits, whichever order the rows are shown in.
  const [summaryOrder, setSummaryOrder] = useState<"hits" | "recent">("recent");
  const rankOf = useMemo(() => new Map(summaries.map((s, i) => [s.username, i])), [summaries]);
  const shownSummaries = useMemo(
    () =>
      summaryOrder === "hits"
        ? summaries
        : [...summaries].sort((a, b) => (a.lastAccess < b.lastAccess ? 1 : a.lastAccess > b.lastAccess ? -1 : 0)),
    [summaries, summaryOrder]
  );
  const daily = useMemo(() => buildDailyHits(audits), [audits]);

  useEffect(() => {
    if (isFirst.current) {
      isFirst.current = false;
      return;
    }
    const controller = new AbortController();
    const handle = setTimeout(() => {
      const sp = new URLSearchParams();
      if (query.trim()) sp.set("q", query.trim());
      sp.set("limit", String(limit));
      sp.set("sort", sortColumn);
      sp.set("dir", sortDir);
      startTransition(async () => {
        try {
          const res = await fetch(`/api/audit?${sp.toString()}`, {
            signal: controller.signal,
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const body = (await res.json()) as { audits: AuditRow[] };
          setAudits(body.audits);
          setError(null);
        } catch (e) {
          if ((e as { name?: string }).name === "AbortError") return;
          setError(e instanceof Error ? e.message : "fetch_failed");
        }
      });
    }, 250);
    return () => {
      controller.abort();
      clearTimeout(handle);
    };
  }, [query, limit, sortColumn, sortDir]);

  function onHeaderClick(col: SortColumn) {
    if (col === sortColumn) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(col);
      setSortDir(col === "created_at" ? "desc" : "asc");
    }
  }

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-4">
        <h1 className="font-display text-3xl text-tal-plum">Audit log</h1>
        {defaultClearUsername && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => clearRowsFor(defaultClearUsername)}
              disabled={clearing}
              className="h-9 px-3 rounded-lg border border-tal-line bg-white text-xs text-red-700 hover:bg-red-50 disabled:opacity-60"
              title={`Delete every audit row where username = ${defaultClearUsername}`}
            >
              {clearing
                ? "Clearing…"
                : `Clear my test rows (${defaultClearUsername})`}
            </button>
            {clearResult && (
              <span className="text-xs text-tal-plum-soft">{clearResult}</span>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search username, page, action or IP…"
          className="flex-1 min-w-[220px] h-10 rounded-xl border border-tal-line px-3 bg-white text-sm"
        />
        <label className="text-sm text-tal-plum-soft flex items-center gap-2">
          Rows
          <select
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value) as Limit)}
            className="h-10 rounded-xl border border-tal-line px-2 bg-white text-sm"
          >
            {LIMITS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span className="text-sm text-tal-plum-soft">
          {pending ? "Loading…" : `${audits.length} results`}
        </span>
      </div>

      <div className="mb-4">
        <div className="inline-flex rounded-xl border border-tal-line bg-white p-1">
          {(["summary", "details", "chart"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`px-3 h-8 rounded-lg text-sm capitalize ${
                view === v
                  ? "bg-black text-white"
                  : "text-tal-plum hover:bg-tal-cream-soft"
              }`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-xl border border-red-100 bg-red-50 text-sm text-red-700">
          {error}
        </div>
      )}

      {view === "summary" && (
        <div className="rounded-2xl border border-tal-line bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-tal-cream-soft border-b border-tal-line text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Rank</th>
                  <th className="px-4 py-3 font-medium" aria-sort={summaryOrder === "hits" ? "descending" : "none"}>
                    <button
                      type="button"
                      onClick={() => setSummaryOrder("hits")}
                      className={"inline-flex items-center gap-1 hover:underline " + (summaryOrder === "hits" ? "text-tal-plum" : "")}
                      title="Sort by hits"
                    >
                      Hits
                      {summaryOrder === "hits" && <span aria-hidden>↓</span>}
                    </button>
                  </th>
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Top page</th>
                  <th className="px-4 py-3 font-medium">Platform</th>
                  <th className="px-4 py-3 font-medium" aria-sort={summaryOrder === "recent" ? "descending" : "none"}>
                    <button
                      type="button"
                      onClick={() => setSummaryOrder("recent")}
                      className={"inline-flex items-center gap-1 hover:underline " + (summaryOrder === "recent" ? "text-tal-plum" : "")}
                      title="Sort by last access"
                    >
                      Last access
                      {summaryOrder === "recent" && <span aria-hidden>↓</span>}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shownSummaries.map((s) => {
                  const i = rankOf.get(s.username) ?? 0;
                  return (
                  <tr
                    key={s.username}
                    className="border-b border-tal-line last:border-0"
                  >
                    <td className="px-4 py-3">
                      {i === 0
                        ? "🥇"
                        : i === 1
                          ? "🥈"
                          : i === 2
                            ? "🥉"
                            : `#${i + 1}`}
                    </td>
                    <td className="px-4 py-3 font-semibold text-tal-plum">
                      {s.hitCount}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-8 w-8 rounded-full bg-black text-white flex items-center justify-center text-xs font-semibold">
                          {s.username.charAt(0).toUpperCase()}
                        </div>
                        <span
                          className={
                            s.isAnon
                              ? "text-tal-plum-soft italic"
                              : "text-tal-plum"
                          }
                        >
                          {s.username}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs bg-tal-cream text-tal-plum">
                        {s.mostVisitedPage}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-tal-plum-soft">
                      {s.mostUsedPlatform}
                    </td>
                    <td className="px-4 py-3 text-tal-plum-soft">
                      {fmt(s.lastAccess)}
                    </td>
                  </tr>
                );
                })}
                {summaries.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-tal-plum-soft"
                    >
                      No activity yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view === "details" && (
        <div className="rounded-2xl border border-tal-line bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-tal-cream-soft border-b border-tal-line text-left">
                <tr>
                  <SortableTh
                    label="Time"
                    col="created_at"
                    activeCol={sortColumn}
                    dir={sortDir}
                    onClick={onHeaderClick}
                  />
                  <SortableTh
                    label="User"
                    col="username"
                    activeCol={sortColumn}
                    dir={sortDir}
                    onClick={onHeaderClick}
                  />
                  <SortableTh
                    label="Page"
                    col="page"
                    activeCol={sortColumn}
                    dir={sortDir}
                    onClick={onHeaderClick}
                  />
                  <SortableTh
                    label="Action"
                    col="action"
                    activeCol={sortColumn}
                    dir={sortDir}
                    onClick={onHeaderClick}
                  />
                  <th className="px-4 py-3 font-medium">IP</th>
                </tr>
              </thead>
              <tbody>
                {audits.map((r) => {
                  const anon = isIP(r.username);
                  const style = pageCardStyle(r.page);
                  return (
                    <tr
                      key={r.id}
                      className="border-b border-tal-line last:border-0 hover:bg-tal-cream-soft/40"
                    >
                      <td className="px-4 py-3 text-tal-plum-soft whitespace-nowrap">
                        {fmt(r.created_at)}
                      </td>
                      <td
                        className={`px-4 py-3 ${
                          anon ? "italic text-tal-plum-soft" : "text-tal-plum"
                        }`}
                      >
                        {r.username}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium"
                          style={{
                            background: style.gradientFrom,
                            color: style.chip,
                          }}
                        >
                          {r.page}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-tal-plum-soft">
                        {r.action}
                      </td>
                      <td className="px-4 py-3 text-tal-plum-soft">
                        {(() => {
                          const ip = r.ip_address;
                          if (!ip) return "—";
                          if (!isIP(ip)) return ip;
                          return (
                            <button
                              type="button"
                              onClick={() => setSelectedIP(ip)}
                              title="Show geolocation"
                              className="inline-flex items-center gap-1.5 h-7 px-2 rounded-lg border border-tal-line bg-white text-tal-plum text-xs hover:bg-tal-cream-soft hover:border-tal-plum/40 transition"
                            >
                              <svg
                                width="14"
                                height="14"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden
                              >
                                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                                <circle cx="12" cy="10" r="3" />
                              </svg>
                              <span className="font-mono">{ip}</span>
                            </button>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })}
                {audits.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-tal-plum-soft"
                    >
                      No matching audits.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view === "chart" && (
        <div className="rounded-2xl border border-tal-line bg-white p-4">
          <h2 className="font-display text-tal-plum mb-4">Daily activity</h2>
          <DailyChart data={daily} />
        </div>
      )}

      {selectedIP && (
        <IPGeolocationPopup
          ip={selectedIP}
          onClose={() => setSelectedIP(null)}
        />
      )}
    </div>
  );
}

function SortableTh({
  label,
  col,
  activeCol,
  dir,
  onClick,
}: {
  label: string;
  col: SortColumn;
  activeCol: SortColumn;
  dir: SortDir;
  onClick: (c: SortColumn) => void;
}) {
  const isActive = col === activeCol;
  const arrow = isActive ? (dir === "asc" ? "↑" : "↓") : "↕";
  return (
    <th className="px-4 py-3 font-medium">
      <button
        type="button"
        onClick={() => onClick(col)}
        className={
          "inline-flex items-center gap-1 hover:text-tal-plum " +
          (isActive ? "text-tal-plum" : "text-tal-plum-soft")
        }
      >
        {label}
        <span className="text-xs">{arrow}</span>
      </button>
    </th>
  );
}
