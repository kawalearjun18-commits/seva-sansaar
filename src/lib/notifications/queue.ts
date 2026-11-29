import type { Firestore } from "firebase-admin/firestore";
import type { NotificationData, NotificationType } from "./templates";

export type NotificationJob = {
    type: NotificationType;
    toEmail?: string;
    toPhone?: string;
    data: NotificationData;
    status: "queued" | "sent" | "failed";
    attempts: number;
    /** Do not process before this time (epoch ms). Used for reminders and retries. */
    runAt: number;
    createdAt: string;
    lastError?: string;
};

export type EnqueueInput = {
    type: NotificationType;
    toEmail?: string;
    toPhone?: string;
    data: NotificationData;
    runAt?: number;
    /** Same key twice = one job. Use e.g. `${bookingId}_${type}`. */
    dedupeKey?: string;
};

/**
 * Writes one job document. Fast, no network calls to Resend or Twilio.
 * The worker sends it later. Safe to call inside a request handler.
 */
export async function enqueueNotification(db: Firestore, input: EnqueueInput): Promise<string> {
    const col = db.collection("notificationJobs");
    const ref = input.dedupeKey
        ? col.doc(input.dedupeKey.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 200))
        : col.doc();

    const job: NotificationJob = {
        type: input.type,
        data: input.data,
        status: "queued",
        attempts: 0,
        runAt: input.runAt ?? Date.now(),
        createdAt: new Date().toISOString(),
        ...(input.toEmail ? { toEmail: input.toEmail } : {}),
        ...(input.toPhone ? { toPhone: input.toPhone } : {}),
    };

    // create() fails if the doc exists, which is what makes dedupeKey work
    try {
        await ref.create(job);
    } catch (err) {
        if (input.dedupeKey) return ref.id; // already queued, fine
        throw err;
    }
    return ref.id;
}