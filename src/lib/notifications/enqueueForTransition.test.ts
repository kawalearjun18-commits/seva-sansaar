import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { enqueueForTransition, bookingStartMs } from "./enqueueForTransition";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

let db: Firestore;
beforeAll(() => {
    const app = getApps().length ? getApps()[0] : initializeApp({ projectId: "demo-seva" });
    db = getFirestore(app);
});

beforeEach(async () => {
    const snap = await db.collection("notificationJobs").get();
    await Promise.all(snap.docs.map((d) => d.ref.delete()));
});

async function makeBooking(id: string, date = "2030-01-07") {
    await db.collection("bookings").doc(id).set({
        userName: "Priya",
        userPhone: "9876543210",
        userEmail: "p@x.com",
        businessName: "Sharma Plumbing",
        service: "Tap repair",
        date,
        timeSlot: "10:00 AM",
    });
}

describe("bookingStartMs", () => {
    it("reads 10:00 AM as 04:30 UTC (India time)", () => {
        expect(bookingStartMs("2030-01-07", "10:00 AM")).toBe(Date.parse("2030-01-07T04:30:00Z"));
    });
    it("returns null for junk", () => {
        expect(bookingStartMs("2030-01-07", "soon")).toBeNull();
    });
});

describe("enqueueForTransition", () => {
    it("confirm queues a confirmed job and two reminders", async () => {
        await makeBooking("b_conf");
        await enqueueForTransition(db, {
            bookingId: "b_conf",
            effects: ["notify_confirmed", "schedule_reminders"],
        });
        const jobs = (await db.collection("notificationJobs").get()).docs.map((d) => d.data());
        expect(jobs.filter((j) => j.type === "confirmed")).toHaveLength(1);
        expect(jobs.filter((j) => j.type === "reminder")).toHaveLength(2);
    });

    it("skips reminders that are already in the past", async () => {
        await makeBooking("b_past", "2020-01-07");
        await enqueueForTransition(db, { bookingId: "b_past", effects: ["schedule_reminders"] });
        expect((await db.collection("notificationJobs").get()).size).toBe(0);
    });

    it("queues the OTP for the customer", async () => {
        await makeBooking("b_otp");
        await enqueueForTransition(db, { bookingId: "b_otp", effects: ["issue_otp"], issuedOtp: "482913" });
        const jobs = (await db.collection("notificationJobs").get()).docs.map((d) => d.data());
        expect(jobs).toHaveLength(1);
        expect(jobs[0]).toMatchObject({ type: "otp", toPhone: "9876543210" });
    });

    it("calling twice does not duplicate the confirmed job", async () => {
        await makeBooking("b_dup");
        const input = { bookingId: "b_dup", effects: ["notify_confirmed"] };
        await enqueueForTransition(db, input);
        await enqueueForTransition(db, input);
        expect((await db.collection("notificationJobs").get()).size).toBe(1);
    });
});