import { describe, it, expect } from "vitest";
import { buildIcs, googleCalendarUrl } from "./calendar";

const b = {
    id: "abc123",
    service: "Tap repair",
    businessName: "Sharma, Plumbing",
    date: "2030-01-07",
    timeSlot: "10:00 AM",
    address: "Lonavala; Maharashtra",
};

describe("buildIcs", () => {
    const ics = buildIcs(b, Date.parse("2030-01-01T00:00:00Z"))!;

    it("is a valid calendar with one event", () => {
        expect(ics.startsWith("BEGIN:VCALENDAR")).toBe(true);
        expect(ics).toContain("BEGIN:VEVENT");
        expect(ics).toContain("END:VCALENDAR");
    });

    it("converts 10:00 AM India time to 04:30 UTC, one hour long", () => {
        expect(ics).toContain("DTSTART:20300107T043000Z");
        expect(ics).toContain("DTEND:20300107T053000Z");
    });

    it("escapes commas and semicolons", () => {
        expect(ics).toContain("Sharma\\, Plumbing");
        expect(ics).toContain("Lonavala\\; Maharashtra");
    });

    it("uses CRLF line endings", () => {
        expect(ics).toContain("\r\n");
    });

    it("returns null when the time cannot be read", () => {
        expect(buildIcs({ ...b, timeSlot: "soon" })).toBeNull();
    });
});

describe("googleCalendarUrl", () => {
    it("builds a Google Calendar link with the right dates", () => {
        const url = googleCalendarUrl(b)!;
        expect(url.startsWith("https://calendar.google.com/calendar/render?")).toBe(true);
        expect(decodeURIComponent(url)).toContain("20300107T043000Z/20300107T053000Z");
    });

    it("returns null when the time cannot be read", () => {
        expect(googleCalendarUrl({ ...b, timeSlot: "soon" })).toBeNull();
    });
});