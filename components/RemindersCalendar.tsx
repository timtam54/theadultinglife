"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Calendar, dateFnsLocalizer, Views, type View } from "react-big-calendar";
import { format, parse, startOfWeek, getDay } from "date-fns";
import { enAU } from "date-fns/locale";
import "react-big-calendar/lib/css/react-big-calendar.css";

// Reminders page "Calendar" view: every reminder on its due date. Clicking
// one opens it (the same place the list row goes). Month and agenda views;
// colours match the list's badges.

const localizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek: (date: Date) => startOfWeek(date, { weekStartsOn: 1 }),
  getDay,
  locales: { "en-AU": enAU },
});

export interface CalendarReminder {
  id: string;
  title: string;
  dueDate: string; // YYYY-MM-DD
  status: "expired" | "expiring_soon" | "upcoming";
  href: string;
}

interface Ev {
  id: string;
  title: string;
  start: Date;
  end: Date;
  allDay: true;
  status: CalendarReminder["status"];
  href: string;
}

const TONE: Record<CalendarReminder["status"], { bg: string; fg: string }> = {
  expired: { bg: "#fde2e2", fg: "#9b1c1c" },
  expiring_soon: { bg: "#fef0c7", fg: "#7a4b00" },
  upcoming: { bg: "#e6f4ea", fg: "#1e5b33" },
};

export function RemindersCalendar({ reminders }: { reminders: CalendarReminder[] }) {
  const router = useRouter();
  const [view, setView] = useState<View>(Views.MONTH);
  const [date, setDate] = useState(() => new Date());

  const events = useMemo<Ev[]>(
    () =>
      reminders.map((r) => {
        const [y, m, d] = r.dueDate.split("-").map(Number);
        const day = new Date(y, m - 1, d);
        return { id: r.id, title: r.title, start: day, end: day, allDay: true, status: r.status, href: r.href };
      }),
    [reminders]
  );

  return (
    <div className="tal-reminders-cal rounded-2xl border border-tal-line bg-white p-3 sm:p-4">
      <Calendar<Ev>
        localizer={localizer}
        culture="en-AU"
        events={events}
        view={view}
        onView={setView}
        date={date}
        onNavigate={setDate}
        views={[Views.MONTH, Views.AGENDA]}
        popup
        allDayAccessor="allDay"
        style={{ height: view === Views.AGENDA ? "auto" : 680, minHeight: 420 }}
        length={365}
        messages={{ agenda: "List", noEventsInRange: "No reminders in this period." }}
        onSelectEvent={(e) => router.push(e.href)}
        tooltipAccessor={(e) => `${e.title} — ${e.status === "expired" ? "expired" : "due"} ${format(e.start, "d MMM yyyy")}`}
        eventPropGetter={(e) => ({
          style: {
            backgroundColor: TONE[e.status].bg,
            color: TONE[e.status].fg,
            border: "none",
            borderRadius: 6,
            fontSize: 12,
            padding: "1px 6px",
          },
        })}
      />
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-tal-plum-soft">
        {(
          [
            ["expired", "Expired"],
            ["expiring_soon", "Due within 30 days"],
            ["upcoming", "Later"],
          ] as const
        ).map(([k, label]) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-3 rounded" style={{ background: TONE[k].bg, outline: `1px solid ${TONE[k].fg}33` }} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
