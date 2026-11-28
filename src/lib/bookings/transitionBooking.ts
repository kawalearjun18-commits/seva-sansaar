import type { Firestore, DocumentReference } from "firebase-admin/firestore";
import { checkTransition, type Actor, type BookingStatus } from "./stateMachine";

export type TransitionInput = {
    bookingId: string;
    to: BookingStatus;
    actor: Actor;
    actorId?: string;
    reason?: string;
};

export type TransitionResult =
    | { ok: true; from: BookingStatus; to: BookingStatus; effects: string[] }
    | {
        ok: false;
        reason: "not_found" | "illegal_transition" | "actor_not_allowed";
        httpStatus: 404 | 409 | 403;
    };

// Must match the lock id used in createBooking.ts
function slotLockId(businessId: string, date: string, startTime: string) {
    return `${businessId}_${date}_${startTime.replace(":", "")}`;
}

export async function transitionBooking(
    db: Firestore,
    input: TransitionInput
): Promise<TransitionResult> {
    const ref = db.collection("bookings").doc(input.bookingId);

    return db.runTransaction(async (tx) => {
        // ---- reads first (Firestore requires this) ----
        const snap = await tx.get(ref);
        if (!snap.exists) {
            return { ok: false as const, reason: "not_found" as const, httpStatus: 404 as const };
        }

        const data = snap.data() ?? {};
        const from = data.status as BookingStatus;
        const check = checkTransition(from, input.to, input.actor);
        if (!check.ok) {
            return { ok: false as const, reason: check.reason, httpStatus: check.httpStatus };
        }

        // Find the slot lock to release (only if it belongs to this booking).
        // Old bookings without startTime have no lock, so they are skipped.
        let lockToDelete: DocumentReference | null = null;
        if (
            check.rule.effects.includes("release_slot") &&
            data.businessId &&
            data.date &&
            data.startTime
        ) {
            const lockRef = db
                .collection("slotLocks")
                .doc(slotLockId(String(data.businessId), String(data.date), String(data.startTime)));
            const lockSnap = await tx.get(lockRef);
            if (lockSnap.exists && lockSnap.data()?.bookingId === input.bookingId) {
                lockToDelete = lockRef;
            }
        }

        // ---- writes ----
        const now = new Date().toISOString();
        tx.update(ref, { status: input.to, updatedAt: now });
        tx.set(ref.collection("events").doc(), {
            from,
            to: input.to,
            actor: input.actor,
            actorId: input.actorId ?? null,
            reason: input.reason ?? null,
            at: now,
        });
        if (lockToDelete) {
            tx.delete(lockToDelete);
        }

        return { ok: true as const, from, to: input.to, effects: check.rule.effects };
    });
}