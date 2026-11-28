# Booking Lifecycle (WS06)

## Statuses

`draft`, `pending`, `confirmed`, `in_progress`, `completed`, `cancelled`, `no_show`, `expired`, `refunded`

Terminal states: `completed`, `expired`, `refunded`.

## Transitions

| From | To | Who can trigger | What it fires |
|---|---|---|---|
| draft | pending | customer | hold slot, notify created |
| draft | expired | system | nothing |
| pending | confirmed | owner | notify confirmed, schedule 24h and 2h reminders |
| pending | cancelled | customer, owner | release slot, notify cancelled |
| pending | expired | system | release slot, notify cancelled |
| confirmed | in_progress | owner | issue OTP to customer |
| confirmed | cancelled | customer, owner | release slot, start refund, notify cancelled |
| confirmed | no_show | owner, system | start refund |
| in_progress | completed | owner (valid OTP) | verify OTP, notify completed |
| in_progress | cancelled | owner | start refund, notify cancelled |
| cancelled | refunded | system | notify refunded |
| no_show | refunded | system | notify refunded |

Admin can trigger any transition that exists in the table.

## Rules

- Every transition is validated on the server. The client never sets status directly.
- An illegal transition returns HTTP 409 with no partial write.
- A transition by an actor who is not allowed returns HTTP 403.
- Every transition writes one event row to `booking_events` (from, to, actor, timestamp, reason).
- Bookings are never deleted. Cancel them and keep the record.
- Notifications are sent through a queue job, never inline in a request handler.

## OTP completion

- 6-digit code, generated when the job starts (`in_progress`) and sent to the customer.
- Stored hashed, never returned to the owner.
- Expires after 10 minutes, maximum 3 attempts, rate limited, every attempt audit-logged.

## Open questions

- Can an `in_progress` booking be cancelled by the customer, or does it go to a dispute path?
- On `no_show`, does the refund depend on who did not show up?
- Does `draft` hold the slot, or only `pending`?
- Storage: Firestore (transactions and slot-lock documents) or Postgres? Waiting for Mohit.