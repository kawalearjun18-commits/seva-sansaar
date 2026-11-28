import { describe, it, expect } from "vitest";
import {
    BOOKING_STATUSES,
    TRANSITIONS,
    checkTransition,
    type Actor,
    type BookingStatus,
} from "./stateMachine";

describe("checkTransition", () => {
    it("allows owner to confirm a pending booking", () => {
        const r = checkTransition("pending", "confirmed", "owner");
        expect(r.ok).toBe(true);
    });

    it("returns 403 when customer tries to confirm", () => {
        const r = checkTransition("pending", "confirmed", "customer");
        expect(r).toMatchObject({ ok: false, httpStatus: 403 });
    });

    it("returns 409 for pending -> completed", () => {
        const r = checkTransition("pending", "completed", "owner");
        expect(r).toMatchObject({ ok: false, httpStatus: 409 });
    });

    it("returns 409 when reviving a cancelled booking", () => {
        const r = checkTransition("cancelled", "confirmed", "owner");
        expect(r).toMatchObject({ ok: false, httpStatus: 409 });
    });

    it("lets admin trigger any transition that exists", () => {
        const r = checkTransition("pending", "confirmed", "admin");
        expect(r.ok).toBe(true);
    });

    it("admin still cannot trigger a transition that does not exist", () => {
        const r = checkTransition("completed", "pending", "admin");
        expect(r).toMatchObject({ ok: false, httpStatus: 409 });
    });
});

describe("terminal states", () => {
    it.each(["completed", "expired", "refunded"] as BookingStatus[])(
        "%s has no exits",
        (status) => {
            expect(Object.keys(TRANSITIONS[status])).toHaveLength(0);
        }
    );
});

describe("every pair", () => {
    const actors: Actor[] = ["customer", "owner", "system", "admin"];

    it("any pair not in the table returns 409 for every actor", () => {
        for (const from of BOOKING_STATUSES) {
            for (const to of BOOKING_STATUSES) {
                if (TRANSITIONS[from][to]) continue;
                for (const actor of actors) {
                    const r = checkTransition(from, to, actor);
                    expect(r).toMatchObject({ ok: false, httpStatus: 409 });
                }
            }
        }
    });
});