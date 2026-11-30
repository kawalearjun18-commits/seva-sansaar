import type { Firestore } from "firebase-admin/firestore";
import { enqueueNotification } from "./queue";
import type { NotificationData } from "./templates";

const HOUR = 60 * 60 * 1000;

/** "10:00 AM" / "14:00" -> minutes from midnight, or null */
function slotMinutes(slot: string): number | null {
    const m = slot.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);
    if (!m) return null;
    let h = Number(m[1]);
    const min = Number(m[2] ?? "0");
    const ap = m[3]?.toUpperCase();
    if (ap === "PM" && h < 12) h += 12;
    if (ap === "AM" && h === 12) h = 0;
    return h * 60 + min;
}

/** Booking start as epoch ms, treating date + slot as India time (UTC+5:30). */
export function bookingStartMs(date: string, timeSlot: string): number | null {
    const mins = slotMinutes(timeSlot);
    if (mins === null) return null;
    const base = Date.parse(`${date}T00:00:00Z`);
    if (Number.isNaN(base)) return null;
    return base + mins * 60_000 - 5.5 * HOUR;
}

export async function enqueueForTransition(
    db: Firestore,
    input: { bookingId: string; effects: string[]; issuedOtp?: string }
): Promise<void> {
    const snap = await db.collection("bookings").doc(input.bookingId).get();
    if (!snap.exists) return;
    const b = snap.data() ?? {};

    const toEmail = b.userEmail ? String(b.userEmail) : undefined;
    const toPhone = b.userPhone ? String(b.userPhone) : undefined;
    const base: NotificationData = {
        customerName: String(b.userName ?? "Customer"),
        businessName: String(b.businessName ?? ""),
        service: String(b.service ?? ""),
        date: String(b.date ?? ""),
        timeSlot: String(b.timeSlot ?? ""),
        bookingId: input.bookingId,
    };
    const to = { toEmail, toPhone };
    const id = input.bookingId;

    const jobs: Promise<unknown>[] = [];

    if (input.effects.includes("notify_confirmed")) {
        jobs.push(enqueueNotification(db, { type: "confirmed", ...to, data: base, dedupeKey: `${id}_confirmed` }));
    }
    if (input.effects.includes("schedule_reminders")) {
        const start = bookingStartMs(base.date, base.timeSlot);
        if (start !== null) {
            for (const hours of [24, 2]) {
                const runAt = start - hours * HOUR;
                if (runAt > Date.now()) {
                    jobs.push(
                        enqueueNotification(db, {
                            type: "reminder",
                            ...to,
                            runAt,
                            // start time in the key: a new time gets new reminders
                            dedupeKey: `${id}_reminder_${hours}h_${start}`,
                            data: { ...base, hoursBefore: hours },
                        })
                    );
                }
            }
        }
    }
    if (input.effects.includes("notify_cancelled")) {
        jobs.push(enqueueNotification(db, { type: "cancelled", ...to, data: base, dedupeKey: `${id}_cancelled` }));
    }
    if (input.effects.includes("notify_completed")) {
        jobs.push(enqueueNotification(db, { type: "completed", ...to, data: base, dedupeKey: `${id}_completed` }));
    }
    if (input.issuedOtp) {
        jobs.push(
            enqueueNotification(db, {
                type: "otp",
                ...to,
                data: { ...base, otp: input.issuedOtp },
                dedupeKey: `${id}_otp_${Date.now()}`,
            })
        );
    }

    await Promise.all(jobs);
}