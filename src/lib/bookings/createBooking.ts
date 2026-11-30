import type { Firestore } from "firebase-admin/firestore";

export type CreateBookingInput = {
    businessId: string;
    date: string; // YYYY-MM-DD
    startTime: string; // HH:MM
    idempotencyKey: string;
    booking: Record<string, unknown>;
};

export type CreateBookingResult =
    | { ok: true; id: string; duplicate: boolean }
    | { ok: false; reason: "slot_taken"; httpStatus: 409 };

export async function createBookingAtomic(
    db: Firestore,
    input: CreateBookingInput
): Promise<CreateBookingResult> {
    const lockId = `${input.businessId}_${input.date}_${input.startTime.replace(":", "")}`;
    const lockRef = db.collection("slotLocks").doc(lockId);
    const idemRef = db.collection("idempotencyKeys").doc(input.idempotencyKey);
    const bookingRef = db.collection("bookings").doc();

    return db.runTransaction(async (tx) => {
        // All reads first
        const idem = await tx.get(idemRef);
        if (idem.exists) {
            return { ok: true as const, id: String(idem.data()?.bookingId), duplicate: true };
        }
        const lock = await tx.get(lockRef);
        if (lock.exists) {
            return { ok: false as const, reason: "slot_taken" as const, httpStatus: 409 as const };
        }

        // Then writes
        const now = new Date().toISOString();
        tx.set(bookingRef, {
            ...input.booking,
            status: "pending",
            startTime: input.startTime,
            createdAt: now,
            updatedAt: now,
        });
        tx.set(lockRef, { bookingId: bookingRef.id, businessId: input.businessId, date: input.date, startTime: input.startTime, createdAt: now });
        tx.set(idemRef, { bookingId: bookingRef.id, createdAt: now });

        return { ok: true as const, id: bookingRef.id, duplicate: false };
    });
}
