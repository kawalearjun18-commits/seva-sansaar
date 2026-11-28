import type { Firestore } from "firebase-admin/firestore";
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

export async function transitionBooking(
    db: Firestore,
    input: TransitionInput
): Promise<TransitionResult> {
    const ref = db.collection("bookings").doc(input.bookingId);

    return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
            return { ok: false as const, reason: "not_found" as const, httpStatus: 404 as const };
        }

        const from = snap.data()?.status as BookingStatus;
        const check = checkTransition(from, input.to, input.actor);
        if (!check.ok) {
            return { ok: false as const, reason: check.reason, httpStatus: check.httpStatus };
        }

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

        return { ok: true as const, from, to: input.to, effects: check.rule.effects };
    });
}