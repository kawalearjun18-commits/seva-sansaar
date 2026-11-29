export type NotificationType =
    | "created"
    | "confirmed"
    | "reminder"
    | "completed"
    | "cancelled"
    | "refunded"
    | "otp";

export type NotificationData = {
    customerName: string;
    businessName: string;
    service: string;
    date: string; // YYYY-MM-DD
    timeSlot: string;
    bookingId: string;
    otp?: string; // only for type "otp"
    refundAmount?: number; // only for type "refunded"
    hoursBefore?: number; // only for type "reminder"
};

export type Rendered = { subject: string; text: string };

const ref = (d: NotificationData) => `Ref: ${d.bookingId}`;
const when = (d: NotificationData) => `${d.date} ${d.timeSlot}`;

export function renderTemplate(type: NotificationType, d: NotificationData): Rendered {
    switch (type) {
        case "created":
            return {
                subject: "Booking request received – Seva Sansaar",
                text: `Hi ${d.customerName}, we received your request for ${d.service} with ${d.businessName} on ${when(d)}. It is waiting for the provider to confirm.\n${ref(d)}`,
            };
        case "confirmed":
            return {
                subject: "Booking confirmed – Seva Sansaar",
                text: `Hi ${d.customerName}, your booking is confirmed.\n${d.service} with ${d.businessName}\nWhen: ${when(d)}\n${ref(d)}`,
            };
        case "reminder":
            return {
                subject: "Booking reminder – Seva Sansaar",
                text: `Reminder: your ${d.service} with ${d.businessName} is in ${d.hoursBefore ?? 24} hours (${when(d)}).\n${ref(d)}`,
            };
        case "otp":
            return {
                subject: "Your service code – Seva Sansaar",
                text: `Your code is ${d.otp}. Share it with ${d.businessName} only when the service is finished. It expires in 10 minutes.\n${ref(d)}`,
            };
        case "completed":
            return {
                subject: "Service completed – Seva Sansaar",
                text: `Hi ${d.customerName}, your ${d.service} with ${d.businessName} is complete. Thank you!\n${ref(d)}`,
            };
        case "cancelled":
            return {
                subject: "Booking cancelled – Seva Sansaar",
                text: `Hi ${d.customerName}, your booking for ${d.service} on ${when(d)} has been cancelled.\n${ref(d)}`,
            };
        case "refunded":
            return {
                subject: "Refund processed – Seva Sansaar",
                text: `Hi ${d.customerName}, a refund of Rs ${(d.refundAmount ?? 0).toFixed(2)} for your booking on ${when(d)} has been processed.\n${ref(d)}`,
            };
    }
}