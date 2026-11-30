import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { updateBookingPhotoProof, getBusinessBySecret } from "@/lib/server/businessStore";
import { parseOwnerAuth } from "@/lib/server/ownerAuth";
import { transitionBooking } from "@/lib/bookings/transitionBooking";
import { BOOKING_STATUSES, type BookingStatus } from "@/lib/bookings/stateMachine";
import { enqueueForTransition } from "@/lib/notifications/enqueueForTransition";
import type { BookingRecord } from "@/lib/types/owner";

/** Never send the OTP (plain or hashed) to the owner's browser. */
function withoutOtp(booking: BookingRecord) {
  const { serviceOtp, ...safe } = booking;
  void serviceOtp;
  const rest = safe as Record<string, unknown>;
  delete rest.otp;
  return rest;
}

export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const { id } = await ctx.params;
  const auth = parseOwnerAuth(req);

  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json()) as {
    status?: BookingStatus;
    serviceOtp?: string;
    reason?: string;
  };

  if (!body.status || !BOOKING_STATUSES.includes(body.status)) {
    return NextResponse.json({ error: "Valid status required" }, { status: 400 });
  }

  const db = getAdminDb();
  if (!db) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }

  // Verify the owner secret (parseOwnerAuth only decodes the header)
  const business = await getBusinessBySecret(auth.businessId, auth.ownerSecret);
  if (!business) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // The booking must belong to this owner's business
  const snap = await db.collection("bookings").doc(id).get();
  if (!snap.exists || snap.data()?.businessId !== auth.businessId) {
    return NextResponse.json({ ok: false, error: "not_found", reason: "not_found" }, { status: 404 });
  }

  const result = await transitionBooking(db, {
    bookingId: id,
    to: body.status,
    actor: "owner",
    actorId: auth.businessId,
    reason: body.reason,
    otp: body.serviceOtp,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.reason, reason: result.reason },
      { status: result.httpStatus }
    );
  }

  // Queue messages. The plain OTP goes to the CUSTOMER's job only,
  // never into this response. A queue failure must not fail the change.
  try {
    await enqueueForTransition(db, {
      bookingId: id,
      effects: result.effects,
      issuedOtp: result.issuedOtp,
    });
  } catch (err) {
    console.error("[PATCH /api/owner/bookings/[id]] enqueue failed", err);
  }

  return NextResponse.json({
    ok: true,
    booking: { id, status: result.to, previousStatus: result.from },
  });
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const { id } = await ctx.params;
  const auth = parseOwnerAuth(req);

  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json()) as {
    type?: "before" | "after";
    url?: string;
  };

  if (!body.type || !body.url) {
    return NextResponse.json({ error: "type and url are required" }, { status: 400 });
  }

  if (body.type !== "before" && body.type !== "after") {
    return NextResponse.json({ error: "Invalid photo type" }, { status: 400 });
  }

  const booking = await updateBookingPhotoProof(
    auth.businessId,
    auth.ownerSecret,
    id,
    body.type,
    body.url
  );

  if (!booking) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  return NextResponse.json({ booking: withoutOtp(booking) });
}
