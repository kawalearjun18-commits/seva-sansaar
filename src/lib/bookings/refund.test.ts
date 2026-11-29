import { describe, it, expect } from "vitest";
import { calculateRefund } from "./refund";

const HOUR = 3_600_000;
const NOW = 1_800_000_000_000;

describe("calculateRefund", () => {
    it("customer cancels 48h before: full refund", () => {
        expect(calculateRefund({ amount: 1000, cancelledBy: "customer", startMs: NOW + 48 * HOUR, nowMs: NOW }))
            .toEqual({ refundAmount: 1000, percent: 100 });
    });

    it("customer cancels exactly 24h before: full refund", () => {
        expect(calculateRefund({ amount: 1000, cancelledBy: "customer", startMs: NOW + 24 * HOUR, nowMs: NOW }).percent)
            .toBe(100);
    });

    it("customer cancels 5h before: half refund", () => {
        expect(calculateRefund({ amount: 1000, cancelledBy: "customer", startMs: NOW + 5 * HOUR, nowMs: NOW }))
            .toEqual({ refundAmount: 500, percent: 50 });
    });

    it("owner cancels late: still full refund", () => {
        expect(calculateRefund({ amount: 1000, cancelledBy: "owner", startMs: NOW + 1 * HOUR, nowMs: NOW }))
            .toEqual({ refundAmount: 1000, percent: 100 });
    });

    it("no amount means no refund", () => {
        expect(calculateRefund({ amount: 0, cancelledBy: "customer", startMs: NOW + 48 * HOUR, nowMs: NOW }))
            .toEqual({ refundAmount: 0, percent: 0 });
    });

    it("rounds to paise", () => {
        expect(calculateRefund({ amount: 333.33, cancelledBy: "customer", startMs: NOW + 1 * HOUR, nowMs: NOW }).refundAmount)
            .toBe(166.67);
    });
});