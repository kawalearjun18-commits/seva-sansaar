import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
    BOOKING_STATUSES,
    TRANSITIONS,
    checkTransition,
    type Actor,
} from "./stateMachine";

const status = fc.constantFrom(...BOOKING_STATUSES);
const actor = fc.constantFrom<Actor>("customer", "owner", "system", "admin");

describe("state machine properties", () => {
    it("a pair missing from the table is always 409, for every actor", () => {
        fc.assert(
            fc.property(status, status, actor, (from, to, a) => {
                if (TRANSITIONS[from][to]) return true;
                const r = checkTransition(from, to, a);
                return !r.ok && r.httpStatus === 409;
            })
        );
    });

    it("a pair in the table is allowed for admin and for its listed actors only", () => {
        fc.assert(
            fc.property(status, status, actor, (from, to, a) => {
                const rule = TRANSITIONS[from][to];
                if (!rule) return true;
                const r = checkTransition(from, to, a);
                const shouldPass = a === "admin" || rule.actors.includes(a);
                return shouldPass ? r.ok : !r.ok && r.httpStatus === 403;
            })
        );
    });

    it("terminal states can never be left, whatever the sequence of moves", () => {
        const moves = fc.array(fc.tuple(status, actor), { maxLength: 30 });
        fc.assert(
            fc.property(status, moves, (start, steps) => {
                let current = start;
                let wasTerminal = Object.keys(TRANSITIONS[current]).length === 0;
                for (const [to, a] of steps) {
                    const r = checkTransition(current, to, a);
                    if (r.ok) {
                        if (wasTerminal) return false;
                        current = to;
                        wasTerminal = Object.keys(TRANSITIONS[current]).length === 0;
                    }
                }
                return true;
            })
        );
    });

    it("every status can be reached from draft (no dead states)", () => {
        const seen = new Set<string>(["draft"]);
        const queue = ["draft"];
        while (queue.length) {
            const s = queue.pop()!;
            for (const next of Object.keys(TRANSITIONS[s as keyof typeof TRANSITIONS])) {
                if (!seen.has(next)) {
                    seen.add(next);
                    queue.push(next);
                }
            }
        }
        expect([...seen].sort()).toEqual([...BOOKING_STATUSES].sort());
    });
});