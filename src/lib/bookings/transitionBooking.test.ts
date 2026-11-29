import { describe, it, expect, beforeAll } from "vitest";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { transitionBooking } from "./transitionBooking";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

let db: Firestore;
beforeAll(() => {
    const app = getApps().length ? getApps()[0] : initializeApp({ projectId: "demo-seva" });
    db = getFirestore(app);
});

async function makeBooking(id: string, status: string, extra: Record<string, unknown> = {}) {
    await db.collection("bookings").doc(id).set({
        businessId: "biz1",
        userId: "u1",
        date: "2030-01-07",
        startTime: "10:00",
        status,
        estimatedAmount: 1000,
        ...extra,
    });
    await db.collection("slotLocks").doc(`biz1_2030-01-07_1000_${id}`).set({ bookingId: id });
}

describe("transitionBooking", () => {
    it("customer cancel 24h+ early writes a full refund document", async () => {
        await makeBooking("t_refund", "confirmed");
        const r = await transitionBooking(db, { bookingId: "t_refund", to: "cancelled", actor: "customer" });
        expect(r).toMatchObject({ ok: true, refundAmount: 1000 });
        const refund = (await db.collection("refunds").doc("t_refund").get()).data();
        expect(refund).toMatchObject({ refundAmount: 1000, percent: 100, status: "pending" });
    });

    it("owner cancel writes a refund and an event row", async () => {
        await makeBooking("t_owner", "confirmed");
        await transitionBooking(db, { bookingId: "t_owner", to: "cancelled", actor: "owner" });
        const events = await db.collection("bookings").doc("t_owner").collection("events").get();
        expect(events.size).toBe(1);
        expect((await db.collection("refunds").doc("t_owner").get()).exists).toBe(true);
    });

    it("illegal transition returns 409 and writes nothing", async () => {
        await makeBooking("t_illegal", "pending");
        const r = await transitionBooking(db, { bookingId: "t_illegal", to: "completed", actor: "owner" });
        expect(r).toMatchObject({ ok: false, httpStatus: 409 });
        const events = await db.collection("bookings").doc("t_illegal").collection("events").get();
        expect(events.size).toBe(0);
        expect((await db.collection("bookings").doc("t_illegal").get()).data()?.status).toBe("pending");
    });

    it("no amount means no refund document", async () => {
        await makeBooking("t_free", "confirmed", { estimatedAmount: 0 });
        await transitionBooking(db, { bookingId: "t_free", to: "cancelled", actor: "customer" });
        expect((await db.collection("refunds").doc("t_free").get()).exists).toBe(false);
    });

    it("wrong OTP is counted and blocks completion", async () => {
        await makeBooking("t_otp", "confirmed");
        const start = await transitionBooking(db, { bookingId: "t_otp", to: "in_progress", actor: "owner" });
        expect(start.ok && start.issuedOtp).toMatch(/^\d{6}$/);
        const bad = await transitionBooking(db, { bookingId: "t_otp", to: "completed", actor: "owner", otp: "000000" });
        expect(bad).toMatchObject({ ok: false, httpStatus: 400 });
        const good = start.ok ? start.issuedOtp! : "";
        const ok = await transitionBooking(db, { bookingId: "t_otp", to: "completed", actor: "owner", otp: good });
        expect(ok).toMatchObject({ ok: true, to: "completed" });
    });
});