import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { parseOwnerAuth } from "@/lib/server/ownerAuth";
import { getBusinessBySecret } from "@/lib/server/businessStore";
import { acceptReschedule, declineReschedule } from "@/lib/bookings/reschedule";
import { enqueueForTransition } from "@/lib/notifications/enqueueForTransition";

export const dynamic = "force-dynamic";

export async function POST(
    req: NextRequest,
    ctx: { params: Promise<{ id: string }> }
) {
    const { id } = await ctx.params;
    const auth = parseOwnerAuth(req);
    if (!auth) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json()) as { action?: "accept" | "decline"; reason?: string };
    if (body.action !== "accept" && body.action !== "decline") {
        return NextResponse.json({ error: "action must be accept or decline" }, { status: 400 });
    }

    const business = await getBusinessBySecret(auth.businessId, auth.ownerSecret);
  if (!business) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getAdminDb();
    if (!db) {
        return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }

    if (body.action === "decline") {
        const r = await declineReschedule(db, {
            bookingId: id,
            businessId: auth.businessId,
            reason: body.reason,
        });
        if (!r.ok) return NextResponse.json({ error: r.reason }, { status: r.httpStatus });
        return NextResponse.json({ ok: true, action: "declined" });
    }

    const r = await acceptReschedule(db, { bookingId: id, businessId: auth.businessId });
    if (!r.ok) return NextResponse.json({ error: r.reason }, { status: r.httpStatus });

    // Queue "confirmed" and fresh reminders for the new time.
    // Old reminder jobs are not removed yet (known gap). A queue failure must not undo the move.
    try {
        await enqueueForTransition(db, {
            bookingId: id,
            effects: ["schedule_reminders"],
        });
    } catch (err) {
        console.error("[owner reschedule] enqueue failed", err);
    }

    return NextResponse.json({ ok: true, action: "accepted" });
}
