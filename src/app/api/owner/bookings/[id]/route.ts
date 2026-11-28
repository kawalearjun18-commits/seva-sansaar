import { NextRequest, NextResponse } from "next/server";
import { setBookingStatus, updateBookingPhotoProof } from "@/lib/server/businessStore";
import { parseOwnerAuth } from "@/lib/server/ownerAuth";
import type { BookingRecord } from "@/lib/types/owner";

const OWNER_STATUSES: BookingRecord["status"][] = [
  "pending",
  "confirmed",
  "in_progress",
  "cancelled",
  "completed",
];

/** Never send the OTP to the owner's browser. */
function withoutOtp(booking: BookingRecord) {
  const { serviceOtp, ...safe } = booking;
  void serviceOtp;
  return safe;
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
    status?: BookingRecord["status"];
    serviceOtp?: string;
  };

  if (!body.status || !OWNER_STATUSES.includes(body.status)) {
    return NextResponse.json({ error: "Valid status required" }, { status: 400 });
  }

  const result = await setBookingStatus(
    auth.businessId,
    auth.ownerSecret,
    id,
    body.status,
    body.serviceOtp
  );

  if (!result.ok) {
    const httpStatus =
      result.reason === "not_found" ? 404 : result.reason === "invalid_transition" ? 409 : 400;
    return NextResponse.json({ ok: false, error: result.reason, reason: result.reason }, { status: httpStatus });
  }

  return NextResponse.json({ ok: true, booking: withoutOtp(result.booking) });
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
