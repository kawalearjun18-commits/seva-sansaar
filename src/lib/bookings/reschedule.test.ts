import { describe, it, expect, beforeAll } from "vitest";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { requestReschedule, acceptReschedule, declineReschedule } from "./reschedule";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

let db: Firestore;
beforeAll(() => {
    const app = getApps().length ? getApps()[0] : initializeApp({ projectId: "demo-seva" });
    db = getFirestore(app);
});

async function make(id: string, biz: string) {
    await db.collection("bookings").doc(id).set({
        businessId: biz,
        status: "confirmed",
        date: "2030-01-07",
        startTime: "10:00",
        timeSlot: "10:00 AM",
    });
    await db.collection("slotLocks").doc(`${biz}_2030-01-07_1000`).set({ bookingId: id });
}

const propose = (id: string, startTime = "14:00") => ({
    bookingId: id,
    newDate: "2030-01-08",
    newStartTime: startTime,
    newTimeSlot: "2:00 PM",
});

describe("reschedule", () => {
    it("accept moves the booking and swaps the locks", async () => {
        const biz = `rb1_${Date.now()}`;
        await make("rs1", biz);
        expect((await requestReschedule(db, propose("rs1"))).ok).toBe(true);
        expect((await acceptReschedule(db, { bookingId: "rs1", businessId: biz })).ok).toBe(true);

        const b = (await db.collection("bookings").doc("rs1").get()).data();
        expect(b).toMatchObject({ date: "2030-01-08", startTime: "14:00" });
        expect(b?.rescheduleRequest).toBeUndefined();
        expect((await db.collection("slotLocks").doc(`${biz}_2030-01-07_1000`).get()).exists).toBe(false);
        expect((await db.collection("slotLocks").doc(`${biz}_2030-01-08_1400`).get()).exists).toBe(true);
    });

    it("accept fails with 409 if the new slot is taken, and changes nothing", async () => {
        const biz = `rb2_${Date.now()}`;
        await make("rs2", biz);
        await db.collection("slotLocks").doc(`${biz}_2030-01-08_1400`).set({ bookingId: "someone_else" });
        await requestReschedule(db, propose("rs2"));
        const r = await acceptReschedule(db, { bookingId: "rs2", businessId: biz });
        expect(r).toMatchObject({ ok: false, reason: "slot_taken", httpStatus: 409 });
        expect((await db.collection("bookings").doc("rs2").get()).data()?.date).toBe("2030-01-07");
        expect((await db.collection("slotLocks").doc(`${biz}_2030-01-07_1000`).get()).exists).toBe(true);
    });

    it("only one pending request at a time", async () => {
        const biz = `rb3_${Date.now()}`;
        await make("rs3", biz);
        await requestReschedule(db, propose("rs3"));
        const r = await requestReschedule(db, propose("rs3", "16:00"));
        expect(r).toMatchObject({ ok: false, reason: "already_pending" });
    });

    it("another business cannot accept", async () => {
        const biz = `rb4_${Date.now()}`;
        await make("rs4", biz);
        await requestReschedule(db, propose("rs4"));
        const r = await acceptReschedule(db, { bookingId: "rs4", businessId: "other_biz" });
        expect(r).toMatchObject({ ok: false, httpStatus: 403 });
    });

    it("decline removes the request and keeps the slot", async () => {
        const biz = `rb5_${Date.now()}`;
        await make("rs5", biz);
        await requestReschedule(db, propose("rs5"));
        expect((await declineReschedule(db, { bookingId: "rs5", businessId: biz })).ok).toBe(true);
        const b = (await db.collection("bookings").doc("rs5").get()).data();
        expect(b?.rescheduleRequest).toBeUndefined();
        expect(b?.date).toBe("2030-01-07");
    });

    it("only a confirmed booking can be rescheduled", async () => {
        await db.collection("bookings").doc("rs6").set({ businessId: "x", status: "pending", date: "2030-01-07", startTime: "10:00" });
        const r = await requestReschedule(db, propose("rs6"));
        expect(r).toMatchObject({ ok: false, reason: "not_confirmed", httpStatus: 409 });
    });
});