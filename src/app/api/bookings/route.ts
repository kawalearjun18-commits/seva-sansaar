/**
 * POST /api/bookings: authenticated Firebase users OR guest booking (guestBooking: true)
 * GET /api/bookings: admin only (returns paginated bookings)
 * Creation goes through createBookingAtomic (slot lock + idempotency).
 * Notifications are queued, never sent inline.
 */
import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-helpers";
import { getAdminDb } from "@/lib/firebase/admin";
import { enqueueNotification } from "@/lib/notifications/queue";
import { normalizePhone } from "@/lib/phone";
import { validateBookingForm, sanitizeText } from "@/lib/validation";
import { checkRateLimit, getClientIp, RATE_LIMITS } from "@/lib/rate-limiter";
import { createBookingAtomic } from "@/lib/bookings/createBooking";
import type { Booking } from "@/lib/types";

export const dynamic = "force-dynamic";

/** "10:00 AM", "10 AM", "14:00" -> "HH:MM" (or null if it cannot be read) */
function parseTimeSlot(slot: string): string | null {
  const m = slot.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? "0");
  const ap = m[3]?.toUpperCase();
  if (ap === "PM" && h < 12) h += 12;
  if (ap === "AM" && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export async function GET(req: NextRequest) {
  try {
    const { requireAdminApi } = await import("@/lib/adminApiAuth");
    const isAdmin = await requireAdminApi(req).then(() => true).catch(() => false);
    if (!isAdmin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const db = getAdminDb();
    if (!db) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });

    const { searchParams } = new URL(req.url);
    const limit = Math.min(parseInt(searchParams.get("limit") || "50", 10), 100);
    const offset = Math.max(parseInt(searchParams.get("offset") || "0", 10), 0);
    const statusFilter = searchParams.get("status");

    let query = db.collection("bookings").orderBy("createdAt", "desc");
    if (statusFilter) {
      query = query.where("status", "==", statusFilter);
    }

    const snapshot = await query.get();
    const allBookings = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    const paginated = allBookings.slice(offset, offset + limit);

    return NextResponse.json({
      bookings: paginated,
      pagination: { total: allBookings.length, limit, offset, hasMore: offset + limit < allBookings.length },
    });
  } catch (err) {
    console.error("[GET /api/bookings]", err);
    return NextResponse.json({ error: "Failed to fetch bookings" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req.headers);
    const rateLimit = checkRateLimit(ip, RATE_LIMITS.BOOKING_CREATE.max, RATE_LIMITS.BOOKING_CREATE.windowMs);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Too many booking attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(Math.ceil((rateLimit.resetAt - Date.now()) / 1000)) } }
      );
    }

    const db = getAdminDb();
    if (!db) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }

    const body = (await req.json()) as Partial<Booking> & {
      guestBooking?: boolean;
      address?: string;
      landmark?: string;
      idempotencyKey?: string;
    };

    if (!body.businessId || !body.service || !body.date || !body.timeSlot || !body.businessName) {
      return NextResponse.json({ error: "Missing required booking fields" }, { status: 400 });
    }

    const startTime = parseTimeSlot(body.timeSlot);
    if (!startTime) {
      return NextResponse.json({ error: "Invalid timeSlot format" }, { status: 400 });
    }

    const service = sanitizeText(body.service, 100);
    const businessName = sanitizeText(body.businessName, 200);
    const notes = body.notes ? sanitizeText(body.notes, 500) : undefined;
    const address = body.address ? sanitizeText(body.address, 500) : undefined;
    const landmark = body.landmark ? sanitizeText(body.landmark, 200) : undefined;
    const userName = body.userName ? sanitizeText(body.userName, 100) : undefined;

    if (body.guestBooking === true) {
      const validation = validateBookingForm({
        date: body.date,
        timeSlot: body.timeSlot,
        userName,
        userPhone: body.userPhone,
        address,
      });
      if (!validation.valid) {
        return NextResponse.json({ error: "Validation failed", details: validation.errors }, { status: 400 });
      }
    }

    const decoded = await verifyToken(req);
    const now = new Date().toISOString();

    let booking: Omit<Booking, "id">;

    if (decoded) {
      booking = {
        businessId: body.businessId,
        businessName,
        userId: decoded.uid,
        userName: userName ?? decoded.name ?? "Customer",
        userPhone: body.userPhone ?? "",
        userEmail: body.userEmail,
        service,
        date: body.date,
        timeSlot: body.timeSlot,
        status: "pending",
        notes,
        address,
        landmark,
        guestBooking: false,
        estimatedAmount: body.estimatedAmount,
        createdAt: now,
        updatedAt: now,
      };
    } else if (body.guestBooking === true) {
      if (!userName?.trim() || !body.userPhone?.trim()) {
        return NextResponse.json({ error: "Guest bookings require userName and userPhone" }, { status: 400 });
      }
      const phone = normalizePhone(body.userPhone);
      booking = {
        businessId: body.businessId,
        businessName,
        userId: `guest:${phone}`,
        userName: userName.trim(),
        userPhone: body.userPhone.trim(),
        userEmail: body.userEmail,
        service,
        date: body.date,
        timeSlot: body.timeSlot,
        status: "pending",
        notes,
        address,
        landmark,
        guestBooking: true,
        estimatedAmount: body.estimatedAmount,
        createdAt: now,
        updatedAt: now,
      };
    } else {
      return NextResponse.json({ error: "Unauthorized. Please log in or mark as guest booking." }, { status: 401 });
    }

    // Idempotency key: header or body. Scoped to the user so keys never collide.
    // If the client sends none, a random one is used (no duplicate protection).
    const clientKey = req.headers.get("idempotency-key") ?? body.idempotencyKey;
    const idempotencyKey = clientKey
      ? `${booking.userId}_${clientKey}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 200)
      : `auto_${randomUUID()}`;

    // Firestore rejects undefined values, so drop them
    const cleanBooking = Object.fromEntries(
      Object.entries(booking).filter(([, v]) => v !== undefined)
    );

    const result = await createBookingAtomic(db, {
      businessId: body.businessId,
      date: body.date,
      startTime,
      idempotencyKey,
      booking: cleanBooking,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: "slot_taken", message: "This slot was just booked. Please choose another." },
        { status: result.httpStatus }
      );
    }

    // Same key sent again: return the original booking, do not notify twice
    if (result.duplicate) {
      return NextResponse.json({ id: result.id, duplicate: true }, { status: 200 });
    }

    // Queue the "created" message. A queue failure must never fail the booking.
    try {
      await enqueueNotification(db, {
        type: "created",
        toEmail: booking.userEmail,
        toPhone: booking.userPhone || undefined,
        dedupeKey: `${result.id}_created`,
        data: {
          customerName: booking.userName,
          businessName: booking.businessName,
          service: booking.service,
          date: booking.date,
          timeSlot: booking.timeSlot,
          bookingId: result.id,
        },
      });
    } catch (err) {
      console.error("[POST /api/bookings] enqueue failed", err);
    }

    return NextResponse.json({ id: result.id, ...booking }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/bookings]", err);
    return NextResponse.json({ error: "Failed to create booking" }, { status: 500 });
  }
}