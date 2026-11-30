import { bookingStartMs } from "../notifications/enqueueForTransition";

/** Shape the owner dashboard expects. Kept loose on purpose (see BookingRecord). */
export type OwnerBookingView = {
    id: string;
    businessId: string;
    customerName: string;
    customerPhone?: string;
    serviceAddress?: string;
    serviceLabel: string;
    scheduledAt: string;
    status: string;
    createdAt: string;
    estimatedAmount?: number;
    beforePhotoUrls?: string[];
    afterPhotoUrls?: string[];
    rescheduleRequest?: { date: string; startTime: string; timeSlot: string };
};

/**
 * Turns a Firestore booking document (customer shape OR old owner shape)
 * into what the owner dashboard shows. Never exposes OTP fields.
 */
export function toOwnerView(id: string, d: Record<string, unknown>): OwnerBookingView {
    const str = (v: unknown) => (typeof v === "string" ? v : undefined);

    let scheduledAt = str(d.scheduledAt);
    if (!scheduledAt && str(d.date) && str(d.timeSlot)) {
        const ms = bookingStartMs(String(d.date), String(d.timeSlot));
        if (ms !== null) scheduledAt = new Date(ms).toISOString();
    }

    const req = d.rescheduleRequest as OwnerBookingView["rescheduleRequest"] | undefined;

    return {
        id,
        businessId: String(d.businessId ?? ""),
        customerName: str(d.customerName) ?? str(d.userName) ?? "Customer",
        customerPhone: str(d.customerPhone) ?? str(d.userPhone),
        serviceAddress: str(d.serviceAddress) ?? str(d.address),
        serviceLabel: str(d.serviceLabel) ?? str(d.service) ?? "Service",
        scheduledAt: scheduledAt ?? str(d.createdAt) ?? new Date(0).toISOString(),
        status: str(d.status) ?? "pending",
        createdAt: str(d.createdAt) ?? "",
        estimatedAmount: typeof d.estimatedAmount === "number" ? d.estimatedAmount : undefined,
        beforePhotoUrls: Array.isArray(d.beforePhotoUrls) ? (d.beforePhotoUrls as string[]) : undefined,
        afterPhotoUrls: Array.isArray(d.afterPhotoUrls) ? (d.afterPhotoUrls as string[]) : undefined,
        ...(req ? { rescheduleRequest: req } : {}),
    };
}