import { bookingStartMs } from "../notifications/enqueueForTransition";

export type CalendarBooking = {
    id: string;
    service: string;
    businessName: string;
    date: string; // YYYY-MM-DD
    timeSlot: string; // "10:00 AM"
    address?: string;
    durationMin?: number; // default 60
};

/** epoch ms -> 20300107T043000Z */
function toUtcStamp(ms: number): string {
    return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Escape text for an ICS field. */
function icsEscape(s: string): string {
    return s
        .replace(/\\/g, "\\\\")
        .replace(/\n/g, "\\n")
        .replace(/,/g, "\\,")
        .replace(/;/g, "\\;");
}

function range(b: CalendarBooking): { start: number; end: number } | null {
    const start = bookingStartMs(b.date, b.timeSlot);
    if (start === null) return null;
    return { start, end: start + (b.durationMin ?? 60) * 60_000 };
}

/** Returns null if the booking time cannot be read. */
export function buildIcs(b: CalendarBooking, nowMs = Date.now()): string | null {
    const r = range(b);
    if (!r) return null;

    const lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Seva Sansaar//Bookings//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        `UID:${b.id}@sevasansaar`,
        `DTSTAMP:${toUtcStamp(nowMs)}`,
        `DTSTART:${toUtcStamp(r.start)}`,
        `DTEND:${toUtcStamp(r.end)}`,
        `SUMMARY:${icsEscape(`${b.service} with ${b.businessName}`)}`,
        ...(b.address ? [`LOCATION:${icsEscape(b.address)}`] : []),
        `DESCRIPTION:${icsEscape(`Seva Sansaar booking ${b.id}`)}`,
        "END:VEVENT",
        "END:VCALENDAR",
    ];
    return lines.join("\r\n") + "\r\n";
}

/** Returns null if the booking time cannot be read. */
export function googleCalendarUrl(b: CalendarBooking): string | null {
    const r = range(b);
    if (!r) return null;
    const params = new URLSearchParams({
        action: "TEMPLATE",
        text: `${b.service} with ${b.businessName}`,
        dates: `${toUtcStamp(r.start)}/${toUtcStamp(r.end)}`,
        details: `Seva Sansaar booking ${b.id}`,
        ...(b.address ? { location: b.address } : {}),
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
}