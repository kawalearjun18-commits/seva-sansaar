import { FieldValue, type Firestore, type DocumentReference } from "firebase-admin/firestore";
import { checkTransition, type Actor, type BookingStatus } from "./stateMachine";
import { checkOtp, createOtpRecord, generateOtp, type OtpRecord } from "./otp";

export type TransitionInput = {
    bookingId: string;
    to: BookingStatus;
    actor: Actor;
    actorId?: string;
    reason?: string;
    /** Code typed by the owner when completing the job. */
    otp?: string;
};

export type TransitionFailure =
    | "not_found"
    | "illegal_transition"
    | "actor_not_allowed"
    | "otp_required"
    | "otp_not_issued"
    | "invalid_otp"
    | "otp_expired"
    | "otp_locked";

export type TransitionResult =
    | {
        ok: true;
        from: BookingStatus;
        to: BookingStatus;
        effects: string[];
        /**
         * Plain OTP, only set when the job starts. For the notification
         * queue (send to the customer). NEVER put this in an owner response.
         */
        issuedOtp?: string;
    }
    | {
        ok: false;
        reason: TransitionFailure;
        httpStatus: 400 | 403 | 404 | 409 | 410 | 429;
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

    return db.runTransaction(async (tx): Promise<TransitionResult> => {
        // ---- reads first (Firestore requires this) ----
        const snap = await tx.get(ref);
        if (!snap.exists) {
            return { ok: false, reason: "not_found", httpStatus: 404 };
        }

        const data = snap.data() ?? {};
        const from = data.status as BookingStatus;
        const check = checkTransition(from, input.to, input.actor);
        if (!check.ok) {
            return { ok: false, reason: check.reason, httpStatus: check.httpStatus };
        }

        const effects = check.rule.effects;
        const nowMs = Date.now();
        const now = new Date(nowMs).toISOString();

        // ---- OTP verification (job completion) ----
        if (effects.includes("verify_otp")) {
            if (!input.otp) {
                return { ok: false, reason: "otp_required", httpStatus: 400 };
            }
            const record = data.otp as OtpRecord | undefined;
            if (!record) {
                return { ok: false, reason: "otp_not_issued", httpStatus: 409 };
            }

            const verdict = checkOtp(record, input.otp, input.bookingId, nowMs);
            if (!verdict.ok) {
                // A wrong guess must be counted inside this transaction,
                // otherwise parallel guesses would all look like attempt #1.
                if (verdict.reason === "wrong") {
                    tx.update(ref, { "otp.attempts": record.attempts + 1, updatedAt: now });
                }
                tx.set(ref.collection("events").doc(), {
                    type: "otp_failed",
                    from,
                    to: from,
                    actor: input.actor,
                    actorId: input.actorId ?? null,
                    reason: verdict.reason,
                    at: now,
                });
                if (verdict.reason === "locked") {
                    return { ok: false, reason: "otp_locked", httpStatus: 429 };
                }
                if (verdict.reason === "expired") {
                    return { ok: false, reason: "otp_expired", httpStatus: 410 };
                }
                return { ok: false, reason: "invalid_otp", httpStatus: 400 };
            }
        }

        // Find the slot lock to release (only if it belongs to this booking).
        // Old bookings without startTime have no lock, so they are skipped.
        let lockToDelete: DocumentReference | null = null;
        if (
            effects.includes("release_slot") &&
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
        const update: Record<string, unknown> = { status: input.to, updatedAt: now };

        let issuedOtp: string | undefined;
        if (effects.includes("issue_otp")) {
            issuedOtp = generateOtp();
            update.otp = createOtpRecord(issuedOtp, input.bookingId, nowMs);
        }
        if (effects.includes("verify_otp")) {
            update.otp = FieldValue.delete();
            update.otpVerified = true;
        }

        tx.update(ref, update);
        tx.set(ref.collection("events").doc(), {
            type: "transition",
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

        return { ok: true, from, to: input.to, effects, ...(issuedOtp ? { issuedOtp } : {}) };
    });
}