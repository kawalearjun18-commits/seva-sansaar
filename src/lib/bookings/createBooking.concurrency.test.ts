import { describe, it, expect, beforeAll } from "vitest";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { createBookingAtomic } from "./createBooking";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

let db: Firestore;

beforeAll(() => {
    const app = getApps().length ? getApps()[0] : initializeApp({ projectId: "demo-seva" });
    db = getFirestore(app);
});

describe("createBookingAtomic concurrency", () => {
    it("50 parallel requests for the same slot produce exactly one booking", async () => {
        const businessId = `biz_${Date.now()}`;
        const date = "2030-01-07";

        const results = await Promise.all(
            Array.from({ length: 50 }, (_, i) =>
                createBookingAtomic(db, {
                    businessId,
                    date,
                    startTime: "10:00",
                    idempotencyKey: `key_${businessId}_${i}`,
                    booking: { businessId, date, userId: `user_${i}` },
                })
            )
        );

        const winners = results.filter((r) => r.ok);
        const losers = results.filter((r) => !r.ok);
        expect(winners).toHaveLength(1);
        expect(losers).toHaveLength(49);

        const snap = await db.collection("bookings").where("businessId", "==", businessId).get();
        expect(snap.size).toBe(1);
    }, 60000);

    it("the same idempotency key twice creates only one booking", async () => {
        const businessId = `biz_idem_${Date.now()}`;
        const input = {
            businessId,
            date: "2030-01-08",
            startTime: "11:00",
            idempotencyKey: `idem_${businessId}`,
            booking: { businessId, date: "2030-01-08", userId: "u1" },
        };

        const first = await createBookingAtomic(db, input);
        const second = await createBookingAtomic(db, input);

        expect(first).toMatchObject({ ok: true, duplicate: false });
        expect(second).toMatchObject({ ok: true, duplicate: true });
        if (first.ok && second.ok) expect(second.id).toBe(first.id);
    }, 30000);
});