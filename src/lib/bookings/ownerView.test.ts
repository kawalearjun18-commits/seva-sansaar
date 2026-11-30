import { describe, it, expect } from "vitest";
import { toOwnerView } from "./ownerView";

describe("toOwnerView", () => {
    it("maps a customer booking to the owner shape", () => {
        const v = toOwnerView("b1", {
            businessId: "biz",
            userName: "Priya",
            userPhone: "9876543210",
            service: "Tap repair",
            address: "Pune",
            date: "2030-01-07",
            timeSlot: "10:00 AM",
            status: "pending",
            createdAt: "2030-01-01T00:00:00Z",
        });
        expect(v).toMatchObject({
            id: "b1",
            customerName: "Priya",
            customerPhone: "9876543210",
            serviceLabel: "Tap repair",
            serviceAddress: "Pune",
            scheduledAt: "2030-01-07T04:30:00.000Z",
        });
    });

    it("keeps an old owner-shape booking as it is", () => {
        const v = toOwnerView("b2", {
            businessId: "biz",
            customerName: "Ravi",
            serviceLabel: "Consultation",
            scheduledAt: "2030-02-01T05:00:00.000Z",
            status: "confirmed",
        });
        expect(v).toMatchObject({ customerName: "Ravi", scheduledAt: "2030-02-01T05:00:00.000Z" });
    });

    it("never exposes OTP fields", () => {
        const v = toOwnerView("b3", {
            businessId: "biz",
            status: "in_progress",
            serviceOtp: "123456",
            otp: { hash: "x", expiresAt: 1, attempts: 0 },
        });
        expect(JSON.stringify(v)).not.toContain("123456");
        expect(JSON.stringify(v)).not.toContain("hash");
    });

    it("does not crash on an empty document", () => {
        expect(toOwnerView("b4", {}).customerName).toBe("Customer");
    });
});