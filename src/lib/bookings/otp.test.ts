import { describe, it, expect } from "vitest";
import {
    generateOtp,
    hashOtp,
    createOtpRecord,
    checkOtp,
    OTP_TTL_MS,
    OTP_MAX_ATTEMPTS,
} from "./otp";

const NOW = 1_800_000_000_000;

describe("generateOtp", () => {
    it("is always 6 digits", () => {
        for (let i = 0; i < 200; i++) {
            expect(generateOtp()).toMatch(/^\d{6}$/);
        }
    });
});

describe("hashOtp", () => {
    it("does not contain the plain code", () => {
        expect(hashOtp("123456", "b1")).not.toContain("123456");
    });

    it("differs per booking", () => {
        expect(hashOtp("123456", "b1")).not.toBe(hashOtp("123456", "b2"));
    });
});

describe("checkOtp", () => {
    const rec = () => createOtpRecord("123456", "b1", NOW);

    it("accepts the right code", () => {
        expect(checkOtp(rec(), "123456", "b1", NOW + 1000)).toEqual({ ok: true });
    });

    it("rejects a wrong code and counts attempts left", () => {
        expect(checkOtp(rec(), "000000", "b1", NOW + 1000)).toEqual({
            ok: false,
            reason: "wrong",
            attemptsLeft: OTP_MAX_ATTEMPTS - 1,
        });
    });

    it("rejects the right code after expiry", () => {
        const r = checkOtp(rec(), "123456", "b1", NOW + OTP_TTL_MS + 1);
        expect(r).toMatchObject({ ok: false, reason: "expired" });
    });

    it("locks after max attempts, even with the right code", () => {
        const locked = { ...rec(), attempts: OTP_MAX_ATTEMPTS };
        expect(checkOtp(locked, "123456", "b1", NOW + 1000)).toMatchObject({
            ok: false,
            reason: "locked",
        });
    });

    it("a code for another booking does not work", () => {
        expect(checkOtp(rec(), "123456", "b2", NOW + 1000)).toMatchObject({
            ok: false,
            reason: "wrong",
        });
    });
});