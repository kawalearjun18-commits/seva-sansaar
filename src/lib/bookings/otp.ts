import { createHash, randomInt, timingSafeEqual } from "crypto";

export const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const OTP_MAX_ATTEMPTS = 3;

export type OtpRecord = {
    hash: string;
    expiresAt: number; // epoch ms
    attempts: number;
};

export type OtpCheck =
    | { ok: true }
    | { ok: false; reason: "expired" | "locked" | "wrong"; attemptsLeft: number };

/** 6-digit code, no modulo bias. */
export function generateOtp(): string {
    return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** Bound to the booking id, so a hash from one booking never works on another. */
export function hashOtp(code: string, bookingId: string): string {
    return createHash("sha256").update(`${bookingId}:${code}`).digest("hex");
}

export function createOtpRecord(code: string, bookingId: string, now: number): OtpRecord {
    return { hash: hashOtp(code, bookingId), expiresAt: now + OTP_TTL_MS, attempts: 0 };
}

/**
 * Pure check. Returns the verdict only; the caller decides how to
 * store the new attempts count (attempts + 1 on every "wrong").
 */
export function checkOtp(
    record: OtpRecord,
    submitted: string,
    bookingId: string,
    now: number
): OtpCheck {
    if (record.attempts >= OTP_MAX_ATTEMPTS) {
        return { ok: false, reason: "locked", attemptsLeft: 0 };
    }
    if (now > record.expiresAt) {
        return { ok: false, reason: "expired", attemptsLeft: OTP_MAX_ATTEMPTS - record.attempts };
    }

    const a = Buffer.from(hashOtp(submitted, bookingId), "hex");
    const b = Buffer.from(record.hash, "hex");
    if (a.length === b.length && timingSafeEqual(a, b)) {
        return { ok: true };
    }
    return {
        ok: false,
        reason: "wrong",
        attemptsLeft: Math.max(0, OTP_MAX_ATTEMPTS - record.attempts - 1),
    };
}