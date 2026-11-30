"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarPlus, CalendarClock, Loader2, Phone, RotateCcw, XCircle } from "lucide-react";
import { getStoredBookingIds } from "@/lib/customerBookingIds";
import type { Booking } from "@/lib/types";

type Filter = "upcoming" | "past" | "cancelled";
type Action = { id: string; kind: "cancel" | "reschedule" | "calendar" } | null;

const BADGE: Record<string, string> = {
  pending: "bg-orange-100 text-orange-700",
  confirmed: "bg-blue-100 text-blue-700",
  in_progress: "bg-indigo-100 text-indigo-700",
  completed: "bg-emerald-100 text-emerald-700",
  cancelled: "bg-red-100 text-red-700",
  no_show: "bg-gray-200 text-gray-700",
  expired: "bg-gray-200 text-gray-700",
  refunded: "bg-purple-100 text-purple-700",
};

const CANCELLED_STATES = ["cancelled", "no_show", "expired", "refunded"];

function errorText(code?: string) {
  switch (code) {
    case "slot_taken":
      return "That time is already taken. Pick another.";
    case "not_confirmed":
      return "Only confirmed bookings can be rescheduled.";
    case "already_pending":
      return "A reschedule request is already waiting for the provider.";
    case "same_slot":
      return "That is the same time as your booking.";
    case "Forbidden":
      return "Phone number does not match this booking.";
    case "Booking is not active":
      return "This booking is no longer active.";
    default:
      return code ? `Could not complete: ${code}` : "Something went wrong.";
  }
}

export default function MyBookingsPage() {
  const [rows, setRows] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("upcoming");
  const [action, setAction] = useState<Action>(null);
  const [phone, setPhone] = useState("");
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const ids = getStoredBookingIds();
    if (ids.length === 0) {
      setRows([]);
      setLoading(false);
      return;
    }
    const res = await fetch("/api/bookings/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    if (res.ok) {
      const data = (await res.json()) as { bookings: Booking[] };
      setRows(data.bookings.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const today = new Date().toISOString().slice(0, 10);

  const visible = useMemo(() => {
    return rows.filter((b) => {
      if (filter === "cancelled") return CANCELLED_STATES.includes(b.status);
      if (CANCELLED_STATES.includes(b.status)) return false;
      const isPast = b.status === "completed" || b.date < today;
      return filter === "past" ? isPast : !isPast;
    });
  }, [rows, filter, today]);

  const openAction = (id: string, kind: "cancel" | "reschedule" | "calendar") => {
    setAction({ id, kind });
    setPhone("");
    setNewDate("");
    setNewTime("");
    setMessage("");
  };

  const closeAction = () => {
    setAction(null);
    setMessage("");
  };

  const cancel = async (id: string) => {
    if (!phone.trim()) return setMessage("Enter the phone number used for the booking.");
    setBusy(true);
    const res = await fetch(`/api/bookings/${id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "cancelled", guestPhone: phone }),
    });
    setBusy(false);
    if (res.ok) {
      closeAction();
      void load();
    } else {
      const d = await res.json().catch(() => null);
      setMessage(errorText(d?.error));
    }
  };

  const reschedule = async (id: string) => {
    if (!phone.trim()) return setMessage("Enter the phone number used for the booking.");
    if (!newDate || !newTime) return setMessage("Choose a new date and time.");
    setBusy(true);
    const res = await fetch(`/api/bookings/${id}/reschedule`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: newDate, timeSlot: newTime, guestPhone: phone }),
    });
    setBusy(false);
    if (res.ok) {
      setMessage("Request sent. The provider will confirm the new time.");
    } else {
      const d = await res.json().catch(() => null);
      setMessage(errorText(d?.error));
    }
  };

  const calendar = (id: string, format: "ics" | "google") => {
    if (!phone.trim()) return setMessage("Enter the phone number used for the booking.");
    const url = `/api/bookings/${id}/calendar?format=${format}&guestPhone=${encodeURIComponent(phone)}`;
    window.open(url, "_blank");
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-gray-600">
        <Loader2 className="animate-spin" size={20} /> Loading your bookings...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-gray-900">My bookings</h1>
        <p className="mt-1 text-sm text-gray-600">
          Bookings created on this device are listed below. Sign in with Firebase later for a full account history.
        </p>
      </div>

      <div className="flex gap-2">
        {(["upcoming", "past", "cancelled"] as Filter[]).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full px-4 py-1.5 text-xs font-black capitalize ${filter === f ? "bg-[#1a2d5c] text-white" : "border border-gray-300 bg-white text-gray-700"
              }`}
          >
            {f}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600">
          {rows.length === 0 ? "No bookings yet. Book a service from a business page." : `No ${filter} bookings.`}
        </p>
      ) : (
        <ul className="space-y-4">
          {visible.map((b) => {
            const id = b.id!;
            const open = action?.id === id ? action.kind : null;
            const canChange = b.status === "pending" || b.status === "confirmed";
            const hasRequest = Boolean((b as unknown as { rescheduleRequest?: unknown }).rescheduleRequest);
            return (
              <li key={id} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-black text-navy">{b.businessName}</p>
                    <p className="text-sm text-gray-600">{b.service}</p>
                    <p className="mt-1 text-xs text-gray-500">
                      {b.date} · {b.timeSlot}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <span
                        className={`inline-block rounded-full px-2.5 py-1 text-xs font-black capitalize ${BADGE[b.status] ?? "bg-gray-100 text-gray-700"
                          }`}
                      >
                        {b.status.replace("_", " ")}
                      </span>
                      {hasRequest && (
                        <span className="inline-block rounded-full bg-yellow-100 px-2.5 py-1 text-xs font-black text-yellow-800">
                          Reschedule requested
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <a
                      href={`tel:${b.userPhone.replace(/\s+/g, "")}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-bold text-gray-700"
                    >
                      <Phone size={14} /> Support
                    </a>
                    {canChange && (
                      <button
                        type="button"
                        onClick={() => openAction(id, "calendar")}
                        className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-bold text-gray-700"
                      >
                        <CalendarPlus size={14} /> Calendar
                      </button>
                    )}
                    {b.status === "confirmed" && !hasRequest && (
                      <button
                        type="button"
                        onClick={() => openAction(id, "reschedule")}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-800"
                      >
                        <CalendarClock size={14} /> Reschedule
                      </button>
                    )}
                    {canChange && (
                      <button
                        type="button"
                        onClick={() => openAction(id, "cancel")}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-800"
                      >
                        <XCircle size={14} /> Cancel
                      </button>
                    )}
                  </div>
                </div>

                {open && (
                  <div className="mt-4 space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
                    <input
                      placeholder="Phone on booking"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full rounded border px-3 py-2 text-sm sm:w-64"
                    />

                    {open === "reschedule" && (
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="date"
                          min={today}
                          value={newDate}
                          onChange={(e) => setNewDate(e.target.value)}
                          className="rounded border px-3 py-2 text-sm"
                        />
                        <input
                          type="time"
                          value={newTime}
                          onChange={(e) => setNewTime(e.target.value)}
                          className="rounded border px-3 py-2 text-sm"
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {open === "cancel" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void cancel(id)}
                          className="rounded bg-red-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
                        >
                          {busy ? "Cancelling..." : "Confirm cancel"}
                        </button>
                      )}
                      {open === "reschedule" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void reschedule(id)}
                          className="rounded bg-[#1a2d5c] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
                        >
                          {busy ? "Sending..." : "Request new time"}
                        </button>
                      )}
                      {open === "calendar" && (
                        <>
                          <button
                            type="button"
                            onClick={() => calendar(id, "ics")}
                            className="rounded bg-[#1a2d5c] px-3 py-1.5 text-xs font-bold text-white"
                          >
                            Download .ics
                          </button>
                          <button
                            type="button"
                            onClick={() => calendar(id, "google")}
                            className="rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-bold text-gray-700"
                          >
                            Google Calendar
                          </button>
                        </>
                      )}
                      <button type="button" onClick={closeAction} className="text-xs text-gray-500">
                        Back
                      </button>
                    </div>

                    {message && <p className="text-xs font-semibold text-gray-700">{message}</p>}
                  </div>
                )}

                <button
                  type="button"
                  className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-[#1a2d5c] hover:underline"
                  onClick={() => alert("Rebook: open the business page and book again.")}
                >
                  <RotateCcw size={12} /> Rebook
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}