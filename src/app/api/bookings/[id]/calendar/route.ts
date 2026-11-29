import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-helpers";
import { getAdminDb } from "@/lib/firebase/admin";
import { normalizePhone } from "@/lib/phone";
import { buildIcs, googleCalendarUrl } from "@/lib/bookings/calendar";

export const dynamic = "force-dynamic";

export async function GET(
    req: NextRequest,
    ctx: { params: Promise<{ id: string }> }
) {
    const { id } = await ctx.params;
    const db = getAdminDb();
    if (!db) {
        return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }

    const snap = await db.collection("bookings").doc(id).get();
    if (!snap.exists) {
        return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    const b = snap.data() ?? {};
    const userId = String(b.userId ?? "");

    // Same access rule as the status route
    const url = new URL(req.url);
    const decoded = await verifyToken(req);
    let allowed = false;
    if (decoded) {
        allowed = decoded.admin === true || userId === decoded.uid;
    } else {
        const gp = url.searchParams.get("guestPhone");
        allowed = userId.startsWith("guest:") && !!gp && userId === `guest:${normalizePhone(gp)}`;
    }
    if (!allowed) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // A cancelled or finished booking should not be added to a calendar
    const status = String(b.status ?? "");
    if (["cancelled", "expired", "refunded", "no_show"].includes(status)) {
        return NextResponse.json({ error: "Booking is not active" }, { status: 409 });
    }

    const cal = {
        id,
        service: String(b.service ?? "Service"),
        businessName: String(b.businessName ?? ""),
        date: String(b.date ?? ""),
        timeSlot: String(b.timeSlot ?? ""),
        address: b.address ? String(b.address) : undefined,
    };

    if (url.searchParams.get("format") === "google") {
        const link = googleCalendarUrl(cal);
        if (!link) return NextResponse.json({ error: "Invalid booking time" }, { status: 422 });
        return NextResponse.redirect(link);
    }

    const ics = buildIcs(cal);
    if (!ics) return NextResponse.json({ error: "Invalid booking time" }, { status: 422 });

    return new NextResponse(ics, {
        status: 200,
        headers: {
            "Content-Type": "text/calendar; charset=utf-8",
            "Content-Disposition": `attachment; filename="booking-${id}.ics"`,
            "Cache-Control": "no-store",
        },
    });
}