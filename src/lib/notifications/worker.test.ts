import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { enqueueNotification } from "./queue";
import { processDueNotifications, backoffMs } from "./worker";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

let db: Firestore;
beforeAll(() => {
    const app = getApps().length ? getApps()[0] : initializeApp({ projectId: "demo-seva" });
    db = getFirestore(app);
});

// Clean slate so jobs from other tests do not interfere
beforeEach(async () => {
    const snap = await db.collection("notificationJobs").get();
    await Promise.all(snap.docs.map((d) => d.ref.delete()));
});

const data = {
    customerName: "Priya",
    businessName: "Sharma Plumbing",
    service: "Tap repair",
    date: "2030-01-07",
    timeSlot: "10:00 AM",
    bookingId: "b1",
};

describe("processDueNotifications", () => {
    it("sends a due job and marks it sent", async () => {
        const id = await enqueueNotification(db, { type: "confirmed", toEmail: "a@b.com", data });
        const send = async () => ({ email: true, sms: null });
        const r = await processDueNotifications(db, send);
        expect(r.sent).toBe(1);
        expect((await db.collection("notificationJobs").doc(id).get()).data()?.status).toBe("sent");
    });

    it("removes the plain OTP after sending", async () => {
        const id = await enqueueNotification(db, {
            type: "otp",
            toPhone: "9876543210",
            data: { ...data, otp: "482913" },
        });
        await processDueNotifications(db, async () => ({ email: null, sms: true }));
        const job = (await db.collection("notificationJobs").doc(id).get()).data();
        expect(job?.status).toBe("sent");
        expect(JSON.stringify(job)).not.toContain("482913");
    });

    it("retries a failed send later instead of marking it sent", async () => {
        const id = await enqueueNotification(db, { type: "confirmed", toEmail: "a@b.com", data });
        const r = await processDueNotifications(db, async () => ({ email: false, sms: null }));
        expect(r.retried).toBe(1);
        const job = (await db.collection("notificationJobs").doc(id).get()).data();
        expect(job?.status).toBe("queued");
        expect(job?.attempts).toBe(1);
        expect(job?.runAt).toBeGreaterThan(Date.now());
    });

    it("does not send jobs scheduled for the future", async () => {
        await enqueueNotification(db, {
            type: "reminder",
            toEmail: "a@b.com",
            data,
            runAt: Date.now() + 60 * 60 * 1000,
        });
        const r = await processDueNotifications(db, async () => ({ email: true, sms: null }));
        expect(r.sent).toBe(0);
    });

    it("two workers at once send a job only once", async () => {
        await enqueueNotification(db, { type: "confirmed", toEmail: "a@b.com", data });
        let calls = 0;
        const send = async () => {
            calls++;
            return { email: true, sms: null };
        };
        await Promise.all([processDueNotifications(db, send), processDueNotifications(db, send)]);
        expect(calls).toBe(1);
    });
});

describe("backoffMs", () => {
    it("grows and is capped", () => {
        expect(backoffMs(1)).toBe(60_000);
        expect(backoffMs(3)).toBe(240_000);
        expect(backoffMs(20)).toBe(60 * 60 * 1000);
    });
});