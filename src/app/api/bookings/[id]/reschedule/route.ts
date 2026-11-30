import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-helpers";
import { getAdminDb } from "@/lib/firebase/admin";
import { normalizePhone } from "@/lib/phone";
import { requestReschedule } from "@/lib/bookings/reschedule";

export const dynamic = "force-dynamic";

/** "10:00 AM", "10 AM", "14:00" -> "HH:MM" (or null) */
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

export async function POST(
    req: NextRequest,
    ctx: { params: Promise<{ id: string }> }
) {
    const { id } = await ctx.params;
    const db = getAdminDb();
    if (!db) {
        return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }

    const body = (await req.json()) as {
        date?: string;
        timeSlot?: string;
        guestPhone?: string;
    };

    if (!body.date || !/^\d{4}-\d{2}-\d{2}$/.test(body.date) || !body.timeSlot) {
        return NextResponse.json({ error: "date (YYYY-MM-DD) and timeSlot required" }, { status: 400 });
    }
    const startTime = parseTimeSlot(body.timeSlot);
    if (!startTime) {
        return NextResponse.json({ error: "Invalid timeSlot format" }, { status: 400 });
    }

    const snap = await db.collection("bookings").doc(id).get();
    if (!snap.exists) {
        return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    const userId = String(snap.data()?.userId ?? "");

    // Same access rule as the status route
    const decoded = await verifyToken(req);
    let allowed = false;
    if (decoded) {
        allowed = decoded.admin === true || userId === decoded.uid;
    } else if (userId.startsWith("guest:") && body.guestPhone) {
        allowed = userId === `guest:${normalizePhone(body.guestPhone)}`;
    }
    if (!allowed) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const result = await requestReschedule(db, {
        bookingId: id,
        newDate: body.date,
        newStartTime: startTime,
        newTimeSlot: body.timeSlot,
    });

    if (!result.ok) {
        return NextResponse.json({ error: result.reason }, { status: result.httpStatus });
    }
    return NextResponse.json({ ok: true, status: "reschedule_requested" });
}