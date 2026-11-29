import { describe, it, expect } from "vitest";
import { renderTemplate, type NotificationType } from "./templates";

const data = {
    customerName: "Priya",
    businessName: "Sharma Plumbing",
    service: "Tap repair",
    date: "2030-01-07",
    timeSlot: "10:00 AM",
    bookingId: "abc123",
    otp: "482913",
    refundAmount: 499,
    hoursBefore: 2,
};

const types: NotificationType[] = [
    "created", "confirmed", "reminder", "otp", "completed", "cancelled", "refunded",
];

describe("renderTemplate", () => {
    it.each(types)("%s has a subject, text and booking reference", (t) => {
        const r = renderTemplate(t, data);
        expect(r.subject.length).toBeGreaterThan(0);
        expect(r.text).toContain("abc123");
    });

    it("otp template contains the code", () => {
        expect(renderTemplate("otp", data).text).toContain("482913");
    });

    it("other templates never contain the code", () => {
        for (const t of types.filter((x) => x !== "otp")) {
            expect(renderTemplate(t, data).text).not.toContain("482913");
        }
    });

    it("refund shows the exact amount", () => {
        expect(renderTemplate("refunded", data).text).toContain("499.00");
    });
});