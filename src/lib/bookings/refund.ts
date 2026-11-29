/** Business rule. Change these numbers if Mohit gives a different policy. */
export const REFUND_POLICY = {
    fullRefundHoursBefore: 24, // cancel at least this early = full refund
    lateRefundPercent: 50, // cancel later than that = this percent
};

export type RefundInput = {
    amount: number; // booking amount in rupees
    cancelledBy: "customer" | "owner" | "system";
    startMs: number; // when the service starts (epoch ms)
    nowMs: number;
};

export function calculateRefund(i: RefundInput): { refundAmount: number; percent: number } {
    if (!Number.isFinite(i.amount) || i.amount <= 0) {
        return { refundAmount: 0, percent: 0 };
    }

    let percent: number;
    if (i.cancelledBy !== "customer") {
        percent = 100; // owner or system cancelled, customer is not at fault
    } else {
        const hoursLeft = (i.startMs - i.nowMs) / 3_600_000;
        percent = hoursLeft >= REFUND_POLICY.fullRefundHoursBefore ? 100 : REFUND_POLICY.lateRefundPercent;
    }

    // round to whole paise
    const refundAmount = Math.round(i.amount * percent) / 100;
    return { refundAmount, percent };
}