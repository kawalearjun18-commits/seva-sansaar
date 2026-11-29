/**
 * PATCH /api/bookings/[id]/status
 * Customer, guest or admin requests a status change.
 * All rules live in transitionBooking (state machine), not here.
 * Guest cancellations: pass { status, guestPhone } matching the booking phone.
 */
import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-helpers";
import { getAdminDb } from "@/lib/firebase/admin";
import { normalizePhone } from "@/lib/phone";
import { checkRateLimit, getClientIp, RATE_LIMITS } from "@/lib/rate-limiter";
import { BOOKING_STATUSES, type Actor, type BookingStatus } from "@/lib/bookings/stateMachine";
import { transitionBooking } from "@/lib/bookings/transitionBooking";
import { enqueueForTransition } from "@/lib/notifications/enqueueForTransition";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const ip = getClientIp(req.headers);
    const rateLimit = checkRateLimit(ip, RATE_LIMITS.BOOKING_CREATE.max, RATE_LIMITS.BOOKING_CREATE.windowMs);
    if (!rateLimit.allowed) {
      return NextResponse.json({ error: "Too many requests. Please try again later." }, { status: 429 });
    }

    const { id } = await ctx.params;
    const db = getAdminDb();
    if (!db) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }

    const body = (await req.json()) as { status?: BookingStatus; guestPhone?: string; reason?: string };
    const to = body.status;
    if (!to || !BOOKING_STATUSES.includes(to)) {
      return NextResponse.json(
        { error: `Invalid status. Must be one of: ${BOOKING_STATUSES.join(", ")}.` },
        { status: 400 }
      );
    }

    const snapshot = await db.collection("bookings").doc(id).get();
    if (!snapshot.exists) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    const userId = String(snapshot.data()?.userId ?? "");

    // Work out who is calling
    const decoded = await verifyToken(req);
    let actor: Actor | null = null;
    let actorId: string | undefined;
    if (decoded) {
      if (decoded.admin === true) {
        actor = "admin";
        actorId = decoded.uid;
      } else if (userId === decoded.uid) {
        actor = "customer";
        actorId = decoded.uid;
      }
    } else if (userId.startsWith("guest:") && body.guestPhone) {
      if (userId === `guest:${normalizePhone(body.guestPhone)}`) {
        actor = "customer";
        actorId = userId;
      }
    }

    if (!actor) {
      return NextResponse.json({ error: "Forbidden. You can only modify your own bookings." }, { status: 403 });
    }

    const result = await transitionBooking(db, {
      bookingId: id,
      to,
      actor,
      actorId,
      reason: body.reason,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.reason }, { status: result.httpStatus });
    }

    try {
      await enqueueForTransition(db, { bookingId: id, effects: result.effects });
    } catch (err) {
      console.error("[PATCH /api/bookings/[id]/status] enqueue failed", err);
    }
    return NextResponse.json({ id, from: result.from, status: result.to });
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("[PATCH /api/bookings/[id]/status]", err);
    return NextResponse.json({ error: "Failed to update booking status" }, { status: 500 });
  }
}
