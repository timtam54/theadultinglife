import { GuardedLink as Link } from "@/components/GuardedLink";
import type { LinkedParentNeeded } from "@/lib/services/linked-parents";

// "First, add …" block at the top of a folder whose entries link to another
// folder that's still empty — so people aren't stuck at an empty dropdown.
export function LinkedParentNotice({ parents }: { parents: LinkedParentNeeded[] }) {
  if (parents.length === 0) return null;
  return (
    <div className="mb-6 space-y-3">
      {parents.map((p) => (
        <div
          key={p.parentId}
          role="note"
          className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-5 flex flex-col sm:flex-row sm:items-center gap-4"
        >
          <div className="min-w-0 flex-1">
            <p className="font-display text-lg text-tal-plum">First, add {p.thing}</p>
            <p className="mt-1 text-sm text-tal-plum">
              {p.why} Add that first, then come back here to link it.
            </p>
            <p className="mt-1 text-xs text-tal-plum-soft">
              You can still upload, scan and save here now, and link it later.
            </p>
          </div>
          <Link
            href={p.parentHref}
            className="shrink-0 inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-black text-white text-sm font-medium hover:bg-tal-plum"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            Add {p.thing}
          </Link>
        </div>
      ))}
    </div>
  );
}
