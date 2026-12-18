import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { insertAudit } from "@/lib/db/audits";
import { FUNNEL_STEP_KEYS, cleanReason } from "@/lib/funnel-steps";

// POST { step, reason?, vid, path } — one step of the shop or sign-up journey,
// from components/funnel.ts. Public (signed-out shoppers count too). Stores
// only the step, the page and — for a failure — a known reason code; the
// visitor id lets the dashboard count each browser once per step.

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      step?: unknown;
      reason?: unknown;
      vid?: unknown;
      path?: unknown;
    };
    const step = typeof body.step === "string" ? body.step : "";
    if (!FUNNEL_STEP_KEYS.has(step)) return NextResponse.json({ ok: false }, { status: 400 });
    const vid = typeof body.vid === "string" ? body.vid.replace(/[^a-z0-9]/gi, "").slice(0, 32) : "";
    const path = typeof body.path === "string" ? body.path.slice(0, 120) : "";
    const reason = step.endsWith("_failed") ? cleanReason(typeof body.reason === "string" ? body.reason : null) : null;
    // Which sign-in button was chosen.
    const provider =
      step === "signin.provider_clicked" && typeof body.reason === "string" && /^(google|microsoft|apple)$/.test(body.reason)
        ? body.reason
        : null;

    const session = await getSession().catch(() => null);
    const xff = request.headers.get("x-forwarded-for");
    await insertAudit({
      userId: session?.user.id ?? null,
      // Signed-out visitors are counted by their browser id.
      username: session?.user.email ?? `visitor:${vid || "unknown"}`,
      page: reason ? `reason:${reason}` : provider ? `provider:${provider}` : path || "-",
      action: step,
      ipAddress: xff ? xff.split(",")[0].trim().slice(0, 64) : null,
      userAgent: request.headers.get("user-agent")?.slice(0, 200) ?? null,
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[funnel]", e);
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
