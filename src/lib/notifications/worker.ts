import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { renderTemplate } from "./templates";
import type { NotificationJob } from "./queue";

export const MAX_ATTEMPTS = 5;

type Sender = (p: {
    toEmail?: string;
    toPhone?: string;
    subject: string;
    text: string;
}) => Promise<{ email: boolean | null; sms: boolean | null }>;

/** Retry delay: 1, 2, 4, 8 minutes... */
export function backoffMs(attempts: number): number {
    return Math.min(60 * 60 * 1000, 60_000 * 2 ** Math.max(0, attempts - 1));
}

export async function processDueNotifications(
    db: Firestore,
    send: Sender,
    limit = 20
): Promise<{ sent: number; failed: number; retried: number }> {
    const now = Date.now();
    const due = await db
        .collection("notificationJobs")
        .where("status", "==", "queued")
        .where("runAt", "<=", now)
        .limit(limit)
        .get();

    let sent = 0;
    let failed = 0;
    let retried = 0;

    for (const doc of due.docs) {
        // Claim the job so two workers never send the same message
        const claimed = await db.runTransaction(async (tx) => {
            const fresh = await tx.get(doc.ref);
            const j = fresh.data() as NotificationJob | undefined;
            if (!j || j.status !== "queued" || j.runAt > now) return null;
            tx.update(doc.ref, { runAt: now + 5 * 60 * 1000 }); // lease for 5 minutes
            return j;
        });
        if (!claimed) continue;
        // A reminder for an old time (booking was rescheduled, cancelled or finished) is dropped
        if (claimed.type === "reminder") {
            const bSnap = await db.collection("bookings").doc(claimed.data.bookingId).get();
            const bd = bSnap.data();
            const stale =
                !bd ||
                bd.status !== "confirmed" ||
                bd.date !== claimed.data.date ||
                bd.timeSlot !== claimed.data.timeSlot;
            if (stale) {
                await doc.ref.update({ status: "failed", lastError: "stale_reminder" });
                continue;
            }
        }

        const rendered = renderTemplate(claimed.type, claimed.data);
        const result = await send({
            toEmail: claimed.toEmail,
            toPhone: claimed.toPhone,
            subject: rendered.subject,
            text: rendered.text,
        });

        const delivered = result.email === true || result.sms === true;

        if (delivered) {
            const update: Record<string, unknown> = {
                status: "sent",
                sentAt: new Date().toISOString(),
                attempts: claimed.attempts + 1,
            };
            // Never keep the plain OTP in the database after sending
            if (claimed.type === "otp") update["data.otp"] = FieldValue.delete();
            await doc.ref.update(update);
            sent++;
            continue;
        }

        const attempts = claimed.attempts + 1;
        if (attempts >= MAX_ATTEMPTS) {
            const update: Record<string, unknown> = {
                status: "failed",
                attempts,
                lastError: "delivery_failed",
            };
            if (claimed.type === "otp") update["data.otp"] = FieldValue.delete();
            await doc.ref.update(update);
            failed++;
        } else {
            await doc.ref.update({
                attempts,
                runAt: Date.now() + backoffMs(attempts),
                lastError: "delivery_failed",
            });
            retried++;
        }
    }

    return { sent, failed, retried };
}