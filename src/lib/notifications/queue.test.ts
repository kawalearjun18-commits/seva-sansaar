import { describe, it, expect, beforeAll } from "vitest";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { enqueueNotification } from "./queue";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

let db: Firestore;
beforeAll(() => {
    const app = getApps().length ? getApps()[0] : initializeApp({ projectId: "demo-seva" });
    db = getFirestore(app);
});

const data = {
    customerName: "Priya",
    businessName: "Sharma Plumbing",
    service: "Tap repair",
    date: "2030-01-07",
    timeSlot: "10:00 AM",
    bookingId: "b1",
};

describe("enqueueNotification", () => {
    it("writes a queued job", async () => {
        const id = await enqueueNotification(db, { type: "created", toEmail: "a@b.com", data });
        const snap = await db.collection("notificationJobs").doc(id).get();
        expect(snap.data()).toMatchObject({ type: "created", status: "queued", attempts: 0 });
    });

    it("the same dedupeKey creates only one job", async () => {
        const key = `dedupe_${Date.now()}`;
        const a = await enqueueNotification(db, { type: "confirmed", data, dedupeKey: key });
        const b = await enqueueNotification(db, { type: "confirmed", data, dedupeKey: key });
        expect(a).toBe(b);
    });
});