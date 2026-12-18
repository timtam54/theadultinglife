import type { Metadata } from "next";
import Link from "next/link";
import { requireSession } from "@/lib/auth/session";
import { listTasksForUser } from "@/lib/db/tasks";
import { listRecords } from "@/lib/db/records";
import { CATEGORY_LABELS } from "@/lib/db/types";
import { TasksList } from "@/components/TasksList";
import { loadOnboardingSummary } from "@/lib/services/onboarding";
import { dashboardThumbnail } from "@/lib/thumbnails";

export const metadata: Metadata = {
  title: "Tasks",
  description: "Your running list of things to do.",
};

export default async function TasksPage() {
  const session = await requireSession();

  // Load all three in parallel but tolerate individual failures — a single
  // upstream hiccup shouldn't blow up the whole Tasks page (Jo saw
  // "Something went wrong" a couple of times, then it came right on retry,
  // which points to a transient upstream error, not a code bug).
  const [tasksResult, recordsResult, onboardingResult] = await Promise.allSettled([
    listTasksForUser(session.user.id),
    listRecords(session.user.id),
    loadOnboardingSummary(session.user.id, session.user.familyGroupId),
  ]);
  if (tasksResult.status === "rejected") {
    console.error("[tasks] listTasksForUser failed:", tasksResult.reason);
  }
  if (recordsResult.status === "rejected") {
    console.error("[tasks] listRecords failed:", recordsResult.reason);
  }
  if (onboardingResult.status === "rejected") {
    console.error(
      "[tasks] loadOnboardingSummary failed:",
      onboardingResult.reason
    );
  }
  const tasks = tasksResult.status === "fulfilled" ? tasksResult.value : [];
  const records =
    recordsResult.status === "fulfilled" ? recordsResult.value : [];
  const onboarding =
    onboardingResult.status === "fulfilled"
      ? onboardingResult.value
      : {
          tasks: [],
          doneCount: 0,
          totalCount: 0,
          outstandingCount: 0,
          pct: 0,
        };
  const recordOptions = records.map((r) => ({
    id: r.id,
    title: r.title,
    categoryId: r.category_id,
    categoryLabel: CATEGORY_LABELS[r.category_id],
  }));

  const openTaskCount = tasks.filter((t) => !t.completed_at).length;
  const openCount = openTaskCount + onboarding.outstandingCount;

  return (
    <div>
      <div className="rounded-2xl bg-black text-white px-6 py-4 mb-6 shadow-md">
        <div className="flex items-center gap-3 flex-wrap">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={dashboardThumbnail("tasks")}
            alt=""
            width={36}
            height={36}
            className="w-9 h-9 rounded-xl object-cover shrink-0"
          />
          <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-[10px] font-medium tracking-wider uppercase shrink-0">
            Tasks
          </span>
          <h1 className="font-display text-2xl leading-tight">
            {openCount === 0 ? "You're all caught up" : "Your list"}
          </h1>
          <span className="text-white/40 mx-1" aria-hidden>·</span>
          <span className="text-sm text-white/80">
            {openCount === 0
              ? "nothing open"
              : [
                  onboarding.outstandingCount > 0 &&
                    `${onboarding.outstandingCount} setup step${onboarding.outstandingCount === 1 ? "" : "s"}`,
                  `${openTaskCount} of your own`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </span>
        </div>
      </div>

      {onboarding.totalCount > 0 && (
        <SetupSteps tasks={onboarding.tasks} doneCount={onboarding.doneCount} totalCount={onboarding.totalCount} />
      )}

      <TasksList initialTasks={tasks} records={recordOptions} />
    </div>
  );
}

type SetupTask = { id: string; label: string; href: string; done: boolean };

function Tick() {
  return (
    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full shrink-0 bg-emerald-500 text-white" aria-hidden>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
        <path d="m6 12 4 4 8-9" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/** Setup progress: the steps still to do, each with a Go button; the
 *  finished ones fold away; once all are done, one "Setup complete" line. */
function SetupSteps({ tasks, doneCount, totalCount }: { tasks: SetupTask[]; doneCount: number; totalCount: number }) {
  const open = tasks.filter((t) => !t.done);
  const done = tasks.filter((t) => t.done);
  const pct = Math.round((doneCount / totalCount) * 100);

  const doneList = (
    <ul className="mt-2 space-y-1">
      {done.map((t) => (
        <li key={t.id} className="flex items-center gap-3 px-3 py-1.5 text-sm text-tal-plum-soft">
          <Tick />
          {t.label}
        </li>
      ))}
    </ul>
  );

  if (open.length === 0) {
    return (
      <details className="rounded-2xl border border-tal-line bg-white px-5 py-3 mb-6">
        <summary className="cursor-pointer list-none flex items-center gap-3 text-sm text-tal-plum">
          <Tick />
          <span className="font-medium">Setup complete</span>
          <span className="ml-auto text-xs text-tal-plum-soft underline">See the steps</span>
        </summary>
        {doneList}
      </details>
    );
  }

  return (
    <section className="rounded-2xl border border-tal-line bg-white p-5 mb-6">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 className="font-display text-lg text-tal-plum">Setup</h2>
        <span className="text-sm text-tal-plum-soft">
          {doneCount} of {totalCount} done
        </span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-tal-cream overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Setup progress">
        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
      </div>

      <ul className="mt-4 space-y-2">
        {open.map((t) => (
          <li key={t.id}>
            <Link
              href={t.href}
              className="no-hover-fx flex items-center gap-3 rounded-xl border border-tal-line bg-white p-3 transition-colors hover:bg-tal-cream-soft"
            >
              <span className="w-6 h-6 rounded-full border-2 border-tal-line shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 text-sm text-tal-plum">{t.label}</span>
              <span className="shrink-0 inline-flex items-center h-8 px-3 rounded-lg bg-black text-white text-xs font-medium">
                Go →
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {done.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-tal-plum-soft underline list-none">
            Show {done.length} done
          </summary>
          {doneList}
        </details>
      )}
    </section>
  );
}
