import type { Firestore } from "firebase-admin/firestore";

export type RescheduleResult =
    | { ok: true }
    | {
        ok: false;
        reason: "not_found" | "not_confirmed" | "no_request" | "slot_taken" | "already_pending" | "same_slot" | "forbidden";
        httpStatus: 400 | 403 | 404 | 409;
    };

function lockId(businessId: string, date: string, startTime: string) {
    return `${businessId}_${date}_${startTime.replace(":", "")}`;
}

/** Customer proposes a new time. Does not move the slot yet. */
export async function requestReschedule(
    db: Firestore,
    input: { bookingId: string; newDate: string; newStartTime: string; newTimeSlot: string }
): Promise<RescheduleResult> {
    const ref = db.collection("bookings").doc(input.bookingId);
    return db.runTransaction(async (tx): Promise<RescheduleResult> => {
        const snap = await tx.get(ref);
        if (!snap.exists) return { ok: false, reason: "not_found", httpStatus: 404 };
        const b = snap.data() ?? {};
        if (b.status !== "confirmed") return { ok: false, reason: "not_confirmed", httpStatus: 409 };
        if (b.rescheduleRequest) return { ok: false, reason: "already_pending", httpStatus: 409 };
        if (b.date === input.newDate && b.startTime === input.newStartTime) {
            return { ok: false, reason: "same_slot", httpStatus: 400 };
        }
        const now = new Date().toISOString();
        tx.update(ref, {
            rescheduleRequest: {
                date: input.newDate,
                startTime: input.newStartTime,
                timeSlot: input.newTimeSlot,
                requestedAt: now,
            },
            updatedAt: now,
        });
        tx.set(ref.collection("events").doc(), {
            type: "reschedule_requested",
            from: b.status,
            to: b.status,
            actor: "customer",
            actorId: null,
            reason: `${input.newDate} ${input.newStartTime}`,
            at: now,
        });
        return { ok: true };
    });
}

/** Owner accepts: take the new lock, free the old one, move the booking. All or nothing. */
export async function acceptReschedule(
    db: Firestore,
    input: { bookingId: string; businessId: string }
): Promise<RescheduleResult> {
    const ref = db.collection("bookings").doc(input.bookingId);
    return db.runTransaction(async (tx): Promise<RescheduleResult> => {
        const snap = await tx.get(ref);
        if (!snap.exists) return { ok: false, reason: "not_found", httpStatus: 404 };
        const b = snap.data() ?? {};
        if (b.businessId !== input.businessId) return { ok: false, reason: "forbidden", httpStatus: 403 };
        if (b.status !== "confirmed") return { ok: false, reason: "not_confirmed", httpStatus: 409 };
        const req = b.rescheduleRequest as
            | { date: string; startTime: string; timeSlot: string }
            | undefined;
        if (!req) return { ok: false, reason: "no_request", httpStatus: 409 };

        const newLockRef = db.collection("slotLocks").doc(lockId(b.businessId, req.date, req.startTime));
        const newLock = await tx.get(newLockRef);
        if (newLock.exists) return { ok: false, reason: "slot_taken", httpStatus: 409 };

        let oldLockRef = null;
        if (b.date && b.startTime) {
            const ref2 = db.collection("slotLocks").doc(lockId(b.businessId, b.date, b.startTime));
            const old = await tx.get(ref2);
            if (old.exists && old.data()?.bookingId === input.bookingId) oldLockRef = ref2;
        }

        const now = new Date().toISOString();
        tx.set(newLockRef, { bookingId: input.bookingId, createdAt: now });
        if (oldLockRef) tx.delete(oldLockRef);
        tx.update(ref, {
            date: req.date,
            startTime: req.startTime,
            timeSlot: req.timeSlot,
            rescheduleRequest: (await import("firebase-admin/firestore")).FieldValue.delete(),
            previousSlot: { date: b.date ?? null, startTime: b.startTime ?? null },
            updatedAt: now,
        });
        tx.set(ref.collection("events").doc(), {
            type: "rescheduled",
            from: b.status,
            to: b.status,
            actor: "owner",
            actorId: input.businessId,
            reason: `${b.date} ${b.startTime} -> ${req.date} ${req.startTime}`,
            at: now,
        });
        return { ok: true };
    });
}

/** Owner declines: just drop the request. */
export async function declineReschedule(
    db: Firestore,
    input: { bookingId: string; businessId: string; reason?: string }
): Promise<RescheduleResult> {
    const { FieldValue } = await import("firebase-admin/firestore");
    const ref = db.collection("bookings").doc(input.bookingId);
    return db.runTransaction(async (tx): Promise<RescheduleResult> => {
        const snap = await tx.get(ref);
        if (!snap.exists) return { ok: false, reason: "not_found", httpStatus: 404 };
        const b = snap.data() ?? {};
        if (b.businessId !== input.businessId) return { ok: false, reason: "forbidden", httpStatus: 403 };
        if (!b.rescheduleRequest) return { ok: false, reason: "no_request", httpStatus: 409 };
        const now = new Date().toISOString();
        tx.update(ref, { rescheduleRequest: FieldValue.delete(), updatedAt: now });
        tx.set(ref.collection("events").doc(), {
            type: "reschedule_declined",
            from: b.status,
            to: b.status,
            actor: "owner",
            actorId: input.businessId,
            reason: input.reason ?? null,
            at: now,
        });
        return { ok: true };
    });
}