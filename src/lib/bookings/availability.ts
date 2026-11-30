import type { BusinessAvailability } from "@/lib/types";

export type BusyRange = { startMin: number; endMin: number }; // minutes from midnight

export type SlotInput = {
    availability: BusinessAvailability;
    date: string; // YYYY-MM-DD
    existing: BusyRange[]; // already booked ranges for this date
    durationMin: number;
    now: Date;
    stepMin?: number; // gap between slot starts, default 60
    leadTimeMin?: number; // minimum notice before a slot, default 120
    bufferMin?: number; // gap kept before and after each busy range, default 0
  travelMin?: number; // extra gap for travel between jobs, added to buffer
};

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export function toMin(hhmm: string): number {
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
}

export function toHHMM(min: number): string {
    const h = String(Math.floor(min / 60)).padStart(2, "0");
    const m = String(min % 60).padStart(2, "0");
    return `${h}:${m}`;
}

function localDateString(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function overlaps(a: BusyRange, b: BusyRange): boolean {
    return a.startMin < b.endMin && b.startMin < a.endMin;
}

export function getAvailableSlots(input: SlotInput): string[] {
    const { availability, date, existing, durationMin, now } = input;
    const step = input.stepMin ?? 60;
    const lead = input.leadTimeMin ?? 120;
    const buffer = (input.bufferMin ?? 0) + (input.travelMin ?? 0);

    // 1. Fully blocked date
    if (availability.blockedDates.includes(date)) return [];

    // 2. Hours for the day: exception overrides weekly
    const dayKey = DAYS[new Date(`${date}T00:00:00`).getDay()];
    const hours =
        date in availability.exceptions
            ? availability.exceptions[date]
            : availability.weekly[dayKey];
    if (!hours) return [];

    const open = toMin(hours.open);
    const close = toMin(hours.close);

    // 3. Busy ranges = existing bookings + blocked slots of that date
    const busy: BusyRange[] = [
        ...existing,
        ...availability.blockedSlots
            .filter((s) => s.date === date)
            .map((s) => ({ startMin: toMin(s.start), endMin: toMin(s.end) })),
    ];

    // 4. Earliest allowed start (same-day cutoff + lead time)
    const today = localDateString(now);
    let earliest = 0;
    if (date < today) return [];
    if (date === today) {
        earliest = now.getHours() * 60 + now.getMinutes() + lead;
    }

    // 5. Walk through the day
    const slots: string[] = [];
    for (let start = open; start + durationMin <= close; start += step) {
        if (start < earliest) continue;
        const range = { startMin: start, endMin: start + durationMin };
        const clashes = busy.some((b) =>
            overlaps(range, { startMin: b.startMin - buffer, endMin: b.endMin + buffer })
        );
        if (clashes) continue;
        slots.push(toHHMM(start));
    }
    return slots;
}
