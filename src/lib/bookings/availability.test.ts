import { describe, it, expect } from "vitest";
import { getAvailableSlots, toMin, toHHMM } from "./availability";
import type { BusinessAvailability } from "@/lib/types";

const baseAvailability: BusinessAvailability = {
    businessId: "b1",
    weekly: {
        mon: { open: "09:00", close: "12:00" },
        tue: { open: "09:00", close: "12:00" },
        wed: { open: "09:00", close: "12:00" },
        thu: { open: "09:00", close: "12:00" },
        fri: { open: "09:00", close: "12:00" },
        sat: null,
        sun: null,
    },
    blockedDates: [],
    blockedSlots: [],
    exceptions: {},
};

// 2030-01-07 is a Monday, far in the future so "now" never interferes
const MONDAY = "2030-01-07";
const SATURDAY = "2030-01-12";
const farPast = new Date("2020-01-01T00:00:00");

describe("helpers", () => {
    it("converts HH:MM to minutes and back", () => {
        expect(toMin("09:30")).toBe(570);
        expect(toHHMM(570)).toBe("09:30");
    });
});

describe("getAvailableSlots", () => {
    it("returns hourly slots across working hours", () => {
        const slots = getAvailableSlots({
            availability: baseAvailability,
            date: MONDAY,
            existing: [],
            durationMin: 60,
            now: farPast,
        });
        expect(slots).toEqual(["09:00", "10:00", "11:00"]);
    });

    it("returns nothing on a closed day", () => {
        const slots = getAvailableSlots({
            availability: baseAvailability,
            date: SATURDAY,
            existing: [],
            durationMin: 60,
            now: farPast,
        });
        expect(slots).toEqual([]);
    });

    it("returns nothing on a blocked date", () => {
        const slots = getAvailableSlots({
            availability: { ...baseAvailability, blockedDates: [MONDAY] },
            date: MONDAY,
            existing: [],
            durationMin: 60,
            now: farPast,
        });
        expect(slots).toEqual([]);
    });

    it("removes slots that overlap an existing booking", () => {
        const slots = getAvailableSlots({
            availability: baseAvailability,
            date: MONDAY,
            existing: [{ startMin: toMin("10:00"), endMin: toMin("11:00") }],
            durationMin: 60,
            now: farPast,
        });
        expect(slots).toEqual(["09:00", "11:00"]);
    });

    it("removes slots that overlap a blocked slot", () => {
        const slots = getAvailableSlots({
            availability: {
                ...baseAvailability,
                blockedSlots: [{ date: MONDAY, start: "09:00", end: "10:00" }],
            },
            date: MONDAY,
            existing: [],
            durationMin: 60,
            now: farPast,
        });
        expect(slots).toEqual(["10:00", "11:00"]);
    });

    it("does not offer a slot that would run past closing time", () => {
        const slots = getAvailableSlots({
            availability: baseAvailability,
            date: MONDAY,
            existing: [],
            durationMin: 120,
            now: farPast,
        });
        expect(slots).toEqual(["09:00", "10:00"]);
    });

    it("uses an exception instead of the weekly hours", () => {
        const slots = getAvailableSlots({
            availability: {
                ...baseAvailability,
                exceptions: { [MONDAY]: { open: "10:00", close: "11:00" } },
            },
            date: MONDAY,
            existing: [],
            durationMin: 60,
            now: farPast,
        });
        expect(slots).toEqual(["10:00"]);
    });

    it("returns nothing for a past date", () => {
        const slots = getAvailableSlots({
            availability: baseAvailability,
            date: MONDAY,
            existing: [],
            durationMin: 60,
            now: new Date("2031-01-01T00:00:00"),
        });
        expect(slots).toEqual([]);
    });

    it("applies lead time on the same day", () => {
        // now = Monday 09:30 local, lead 120 min => earliest start 11:30
        const slots = getAvailableSlots({
            availability: {
                ...baseAvailability,
                weekly: {
                    ...baseAvailability.weekly,
                    mon: { open: "09:00", close: "15:00" },
                },
            },
            date: MONDAY,
            existing: [],
            durationMin: 60,
            now: new Date("2030-01-07T09:30:00"),
        });
        expect(slots).toEqual(["12:00", "13:00", "14:00"]);
    });

    it("keeps a buffer around existing bookings", () => {
        const slots = getAvailableSlots({
            availability: baseAvailability,
            date: MONDAY,
            existing: [{ startMin: toMin("10:00"), endMin: toMin("11:00") }],
            durationMin: 60,
            bufferMin: 30,
            now: farPast,
        });
        // 09:00 and 11:00 both touch the 30 min buffer, so nothing is free
        expect(slots).toEqual([]);
    });

    it("uses the local date for same-day checks", () => {
        const slots = getAvailableSlots({
            availability: baseAvailability,
            date: MONDAY,
            existing: [],
            durationMin: 60,
            now: new Date("2030-01-07T00:30:00"),
        });
        expect(slots).toEqual(["09:00", "10:00", "11:00"]);
    });
});