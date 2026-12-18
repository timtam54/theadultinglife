import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { createServiceClient } from "@/lib/supabase/server";
import { apiError } from "@/lib/api-error";

// GET ?page=/shop/checkout&from=YYYY-MM-DD — Admin → Analytics → Top pages:
// every visit to one page in the window (newest first): when, who (email when
// signed in, otherwise "Visitor"), device, and whether it looks like a robot.

const BOT = /bot|crawl|spider|facebookexternalhit|meta-externalagent|bingpreview|googleother|slurp|headless|preview|python|curl|wget/i;
const DEVICES = new Set(["web", "pwa", "ios-safari", "android-chrome", "unknown"]);

function isIsoDate(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session || session.user.role !== "s") {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
    const page = request.nextUrl.searchParams.get("page")?.slice(0, 300) ?? "";
    const from = request.nextUrl.searchParams.get("from");
    if (!page || !isIsoDate(from)) return NextResponse.json({ error: "invalid" }, { status: 400 });

    const { data, error } = await createServiceClient()
      .from("audits")
      .select("username, action, ip_address, user_agent, created_at")
      .eq("page", page)
      .gte("created_at", `${from}T00:00:00.000Z`)
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw error;

    const visits = ((data ?? []) as {
      username: string | null;
      action: string;
      ip_address: string | null;
      user_agent: string | null;
      created_at: string;
    }[])
      .filter((r) => DEVICES.has(r.action))
      .map((r) => {
        const signedIn = !!r.username && r.username.includes("@");
        return {
          when: r.created_at,
          who: signedIn ? r.username! : "Visitor (not signed in)",
          ip: r.ip_address,
          device: r.action,
          robot: BOT.test(r.user_agent ?? ""),
        };
      });
    return NextResponse.json({ visits });
  } catch (e) {
    return apiError("api:admin.analytics.visits.GET", e);
  }
}
