export const BOOKING_STATUSES = [
    "draft", "pending", "confirmed", "in_progress", "completed",
    "cancelled", "no_show", "expired", "refunded",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export type Actor = "customer" | "owner" | "system" | "admin";

export type Effect =
    | "hold_slot" | "release_slot" | "schedule_reminders"
    | "issue_otp" | "verify_otp" | "start_refund"
    | "notify_created" | "notify_confirmed" | "notify_completed"
    | "notify_cancelled" | "notify_refunded";

type Rule = { actors: Actor[]; effects: Effect[] };

export const TRANSITIONS: Record<
    BookingStatus,
    Partial<Record<BookingStatus, Rule>>
> = {
    draft: {
        pending: { actors: ["customer"], effects: ["hold_slot", "notify_created"] },
        expired: { actors: ["system"], effects: [] },
    },
    pending: {
        confirmed: { actors: ["owner"], effects: ["notify_confirmed", "schedule_reminders"] },
        cancelled: { actors: ["customer", "owner"], effects: ["release_slot", "notify_cancelled"] },
        expired: { actors: ["system"], effects: ["release_slot", "notify_cancelled"] },
    },
    confirmed: {
        in_progress: { actors: ["owner"], effects: ["issue_otp"] },
        cancelled: { actors: ["customer", "owner"], effects: ["release_slot", "start_refund", "notify_cancelled"] },
        no_show: { actors: ["owner", "system"], effects: ["start_refund"] },
    },
    in_progress: {
        completed: { actors: ["owner"], effects: ["verify_otp", "notify_completed"] },
        cancelled: { actors: ["owner"], effects: ["start_refund", "notify_cancelled"] },
    },
    cancelled: { refunded: { actors: ["system"], effects: ["notify_refunded"] } },
    no_show: { refunded: { actors: ["system"], effects: ["notify_refunded"] } },
    completed: {},
    expired: {},
    refunded: {},
};

export type CheckResult =
    | { ok: true; rule: Rule }
    | { ok: false; reason: "illegal_transition" | "actor_not_allowed"; httpStatus: 409 | 403 };

export function checkTransition(from: BookingStatus, to: BookingStatus, actor: Actor): CheckResult {
    const rule = TRANSITIONS[from]?.[to];
    if (!rule) return { ok: false, reason: "illegal_transition", httpStatus: 409 };
    if (actor !== "admin" && !rule.actors.includes(actor)) {
        return { ok: false, reason: "actor_not_allowed", httpStatus: 403 };
    }
    return { ok: true, rule };
}