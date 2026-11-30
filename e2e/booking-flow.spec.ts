import { test, expect } from "@playwright/test";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

const app = getApps().length ? getApps()[0] : initializeApp({ projectId: "demo-seva" });
const db = getFirestore(app);

const BIZ = `e2e_biz_${Date.now()}`;
const SECRET = "e2e-secret";
const ownerAuth =
    "Bearer " + Buffer.from(JSON.stringify({ businessId: BIZ, ownerSecret: SECRET })).toString("base64");

test("booking from request to completion", async ({ request }) => {
    await db.collection("businesses").doc(BIZ).set({ id: BIZ, ownerSecret: SECRET, name: "E2E Plumbing" });

    // 1. guest books
    const created = await request.post("/api/bookings", {
        data: {
            guestBooking: true,
            businessId: BIZ,
            businessName: "E2E Plumbing",
            service: "Tap repair",
            date: "2030-03-04",
            timeSlot: "10:00 AM",
            userName: "Priya",
            userPhone: "9876543210",
            address: "12 Test Street, Pune",
            idempotencyKey: `k_${Date.now()}`,
        },
    });
    expect(created.status()).toBe(201);
    const { id } = await created.json();

    // 2. same slot again -> 409
    const again = await request.post("/api/bookings", {
        data: {
            guestBooking: true,
            businessId: BIZ,
            businessName: "E2E Plumbing",
            service: "Tap repair",
            date: "2030-03-04",
            timeSlot: "10:00 AM",
            userName: "Ravi",
            userPhone: "9876543210",
            address: "34 Test Street, Pune",
        },
    });
    expect(again.status()).toBe(409);

    const patch = (status: string, serviceOtp?: string) =>
        request.patch(`/api/owner/bookings/${id}`, {
            headers: { Authorization: ownerAuth },
            data: { status, ...(serviceOtp ? { serviceOtp } : {}) },
        });

    // 3. illegal jump -> 409
    expect((await patch("completed")).status()).toBe(409);

    // 4. wrong secret -> 401
    const bad = await request.patch(`/api/owner/bookings/${id}`, {
        headers: {
            Authorization:
                "Bearer " + Buffer.from(JSON.stringify({ businessId: BIZ, ownerSecret: "nope" })).toString("base64"),
        },
        data: { status: "confirmed" },
    });
    expect(bad.status()).toBe(401);

    // 5. accept, start
    expect((await patch("confirmed")).status()).toBe(200);
    const started = await patch("in_progress");
    expect(started.status()).toBe(200);
    expect(JSON.stringify(await started.json())).not.toMatch(/"otp|serviceOtp/);

    // 6. read the plain OTP from the queued job (the worker is not running)
    const jobs = await db.collection("notificationJobs").where("type", "==", "otp").get();
    const otpJob = jobs.docs.map((d) => d.data()).find((j) => j.data?.bookingId === id);
    const otp = otpJob?.data?.otp as string;
    expect(otp).toMatch(/^\d{6}$/);

    // 7. wrong code -> 400, right code -> completed
    expect((await patch("completed", otp === "000000" ? "111111" : "000000")).status()).toBe(400);
    expect((await patch("completed", otp)).status()).toBe(200);

    // 8. history
    const booking = (await db.collection("bookings").doc(id).get()).data();
    expect(booking?.status).toBe("completed");
    const events = await db.collection("bookings").doc(id).collection("events").get();
    const trail = events.docs.map((d) => d.data()).filter((e) => e.type === "transition").map((e) => e.to);
    expect(trail).toEqual(expect.arrayContaining(["confirmed", "in_progress", "completed"]));
});
