# The design before the build

An AI model, Devin SWE-2, wrote this before anyone read a reference answer.
The [experiment](README.md) says what held and what did not.

## 1. Functional requirements

- A fan can open an event and see the venue's seats marked free, held or
  sold.
- A fan can pick exact seats and hold them for ten minutes while they pay.
- A fan can pay through the outside card processor; a successful payment
  turns the hold into tickets.
- A hold that lapses returns its seats to sale.
- The system admits fans in a controlled way when far more arrive at an
  on-sale than there are seats.
- A seat is never sold to two fans. This is an invariant, not a feature.

Out of scope: fan accounts and sign-in, seat-map rendering, refunds a fan
asks for, resale, pricing tiers, venue administration.

## 2. Non-functional requirements

- Seat state is strongly consistent: across every server, a seat has at most
  one owner at any moment. Order and payment state may lag by seconds.
- The map read adds under 5 ms at p99; it may be a few seconds stale, since
  it is advisory and the hold is authoritative.
- On-sale burst: 50,000 fans arrive in the first minutes for a 5,000-seat
  event. The store must see only the operations the gate admits, not the
  crowd.
- A hold or payment call adds under 300 ms at p99, excluding the processor's
  own time.
- When the card processor stops answering, orders resolve in bounded time;
  no charge happens twice and no fan is left charged without tickets.

Arithmetic: a seat record is an id, a state and an expiry, about 100 bytes;
5,000 seats per event is 0.5 MB, so every venue fits in memory anywhere. At
most one live hold exists per seat, so holds per event stay under 5,000.
None of this needs sharding for size; it needs sharding for correctness —
all writes for one seat must serialize in one place.

## 3. Core entities

- **Event**: id, venue, seat list, on-sale time.
- **Seat**: `(event, seat)` → `free | held(order, expires) | sold(order)`.
- **Order**: the booking attempt — fan, seats, state
  `holding | paying | confirmed | failed | expired | refunded`, hold expiry,
  payment id. Each transition has one owner, all inside the store's atomic
  step:
  - `holding` → `paying`: `pay`, on the first charge attempt; the order's
    deadline becomes hold expiry plus payment grace.
  - `paying` → `confirmed`: the payment callback (`applyPayment`), when the
    seats are still this order's or free.
  - `paying` → `failed`: the callback, on a decline; the holds stand so the
    fan can retry another card.
  - `failed` → `paying`: `pay` again, while the hold still lives.
  - `paying` → `refunded`: the callback, when a success arrives after the
    seats went elsewhere, and the charge is owed back.
  - `holding`/`failed` → `expired`: `pay` on entry or the sweeper, at the
    hold expiry.
  - `paying` → `expired`: the sweeper, at the grace deadline; a later
    success can then only trigger the refund path above.
  - `confirmed` is terminal: a late success for the same order refunds the
    money but leaves the tickets.
- **Payment**: processor-side record keyed by the order's idempotency key;
  one payment per order no matter how often we call.
- **Queue pass**: the admission gate's grant to enter an event's booking
  path; everyone else holds a queue position. One pass per fan, owned by the
  gate:
  - issued by `hold` when the gate admits the fan, and refreshed by every
    later hold;
  - released by the booking service when the fan's last open order
    (`holding`, `paying` or `failed`) becomes terminal, whichever of `pay`,
    the callback or the sweeper made it so;
  - lapses on its own after the pass TTL, for a fan who left without an
    order.
- **Callback receipt**: the processed processor callback, keyed by payment
  id, so a delivered-twice answer is applied once.

## 4. API

Fan identity comes from the session (`Authorization: Bearer <token>`);
queue position comes from the pass the gate issued.

- `POST /events/{id}/queue` → `{position}` or `{pass}` when admitted. The
  pass is a signed token the booking endpoints require during an on-sale.
- `GET /events/{id}/seats` → `200` with every seat and its state. Advisory:
  a seat shown free may be gone by the hold call.
- `POST /events/{id}/holds` with `{seats: [...]}` and the pass →
  `201 {orderId, expiresAt}`; `409 {conflicts: [...]}` when any seat is
  already taken, nothing held.
- `POST /orders/{id}/payment` → starts or retries the charge.
  `200 {status: confirmed | failed}` once decided; `202 {status: paying}`
  while the processor is still out. The client polls `GET /orders/{id}`.
- `POST /internal/payments/callback` — the processor's webhook, signed,
  body `{paymentId, key, status, amount}` → `200`. Idempotent: a repeated
  body is a no-op.
- `GET /orders/{id}` → `200` with the order state and its tickets when
  confirmed.

## 5. High-level design, one requirement at a time

### See the seat map

```mermaid
flowchart LR
  F[Fan] --> LB --> S[Booking service]
  S --> C[(Seat read cache)]
  C -.->|refresh ~1 s| DB[(Seat store)]
```

The map is a read of seat state, cached a second or two so a burst of
viewers does not hit the store per request. Stale by design: a fan may see
a seat free that another fan just held, and learns it at hold time. The
seat store owns the truth; readers refresh on a TTL because pushes of every
seat flip to every viewer would cost more than the reads save. Seat rows
live for the event's life, then the whole event is archived.

### Pick seats and hold them

```mermaid
sequenceDiagram
  participant F as Fan
  participant S as Booking service
  participant D as Seat store
  F->>S: POST /events/e/holds {seats}
  S->>D: hold all seats atomically (ttl = now + 10 min)
  D-->>S: ok, or conflict set
  S-->>F: 201 {orderId, expiresAt} or 409
```

The hold is one conditional write per seat, done as one transaction for the
whole pick: a seat takes the hold only when it is `free` or its existing
hold has expired. In Postgres that is
`UPDATE seat SET held_by, expires WHERE seat AND (state = 'free' OR expires < now())`;
in Redis a Lua script over the seat keys — either way the check and the
write are one step in the store that owns the seat, so two servers cannot
hold one seat. All-or-nothing per order: a fan never holds half a pick.
The order row is written in the same transaction.

The seat's held state carries the expiry; sweeps and other hold attempts
treat an expired hold as free, so cleanup is lazy at the seat and periodic
at the order.

### Pay through the outside processor

```mermaid
sequenceDiagram
  participant F as Fan
  participant S as Booking service
  participant P as Card processor
  participant D as Seat store
  F->>S: POST /orders/o/payment
  S->>P: charge(key = order:o, amount)
  Note over S: waits, bounded by a timeout
  P-->>S: callback {paymentId, key, status}
  S->>D: confirm: seats held by o → sold
  S-->>F: 200 confirmed / failed
```

The charge call carries an idempotency key derived from the order, so a
retry after a timeout is the same payment, never a second charge. The
processor answers by callback, possibly late or twice; the service records
the first callback per payment id and ignores repeats.

Applying a success is one atomic step per order: every seat still held by
this order, or free again after its lapse, becomes `sold` in the same
transaction. If any seat has since gone to another order, the order cannot
be fulfilled: the payment is refunded and the order marked refunded. The
invariant "sold implies still held by this order or unclaimed" is checked
where the seat state lives, not in the service.

A failure leaves the order `failed`; the holds stand until their expiry so
the fan can retry another card.

### Lapsed holds return to sale

```mermaid
flowchart LR
  H[Seat held, expires t] -->|t passes| F[Free at next hold attempt]
  O[Order paying past deadline] -->|sweeper| E[Order expired, seats released]
  E -->|late success| R[Refund]
```

Two mechanisms. Lazy: a hold attempt sees an expired hold as free, so a
lapsed seat needs no cleanup to sell again. Periodic: a sweeper walks
orders past their deadline, releases any seats they still hold, and marks
them expired — this covers orders stuck `paying` on a hung processor. A
payment success that arrives for an already-expired order is refunded,
since its seats were released.

### The on-sale burst

```mermaid
flowchart LR
  F[50,000 fans] --> G[Admission gate]
  G -->|admit at fixed rate, cap active| S[Booking service]
  G -->|position + wait| Q[Queue]
  S --> D[(Seat store)]
```

A waiting room in front of the booking path. Fans joining during an
on-sale get a pass only as slots free: the gate admits at a fixed rate and
caps the number of fans inside the booking path, so the seat store sees
bounded operations per second no matter the crowd. Everyone else holds a
queue position and a wait estimate. The gate is one counter and a pass
check at the booking endpoints — cheap enough to put on every request, and
it keeps the burst's cost at the gate, which scales by adding nodes, and
off the seat store, which must serialize per seat anyway.

## 6. Deep dives: what breaks first

**Two fans, one seat, same moment.** Fifty thousand fans pick from the same
best block; two holds for seat A12 land on different servers in the same
millisecond. If hold were read-then-write in the service, both read `free`
and both write — one seat, two tickets. The fix is the atomic check-and-set
of section 5: the store owns the seat, the condition and the write are one
operation, and only one order ever holds A12. Cost: every pick is a write
transaction, so the gate bounds picks per second; a fan who loses picks
another seat instead of retrying the lost one.

**The processor disappears mid-payment.** A charge call times out; the
processor may or may not have taken the card. If we abandon the call we
never learn; if we retry naively the card could be charged twice. The fix:
retry with the same idempotency key — the processor returns the same
payment, so retries are safe — and bound the wait, so a retry that also
goes quiet leaves the order `paying` until the deadline. Cost: the seat
stays held for the deadline even when the processor is dead, but that is
ten-plus-grace minutes of one seat, not an outage. When the processor is
truly down the sweeper expires the orders and refunds any success that
lands later, so the failure mode is a lost seat, not a stuck charge. For
the seat store itself the choice is different: it fails closed — no seat
write without the store, because a guessed write is how seats sell twice.

**The callback comes twice.** Processors retry webhooks. A naive confirm
would sell the seats, then on the repeat try to sell them again or create a
second ticket set. The first callback per payment id is recorded; repeats
are acknowledged and dropped. Cost: one small receipt row per payment.

**A hold lapses mid-payment.** Payment succeeds at ten minutes and one
second; the seat was released at ten minutes and has already sold to
another fan. Confirming anyway would sell the seat twice — the exact
invariant. The atomic confirm checks ownership, finds the seat gone,
refunds the charge and tells the fan. If the seat merely lapsed and is
still free, confirm takes it: the fan paid, the seat was unclaimed, the
sale stands. The residual harm is a paid fan losing seats to the deadline;
the fix that bounds it without weakening the invariant is auto-refund, and
it is measured below.

**All 50,000 fans hit the same block.** The best seats are a hot key range.
Seat writes already serialize correctly in the store, so contention is a
throughput problem, not a correctness one — and the gate bounds it. A
losers-retry loop on one hot seat is bounded by making each failed hold
cheap (one conditional write) and moving the fan to another seat.

## 7. Claims and measurement

Build the seat store in memory with the atomic boundary explicit, a fake
processor that can hang, retry and answer twice, and drive 50,000 fans at a
5,000-seat on-sale behind the gate.

1. A seat is sold to at most one order: double sales = 0 across the whole
   burst, including races and re-sales of lapsed seats.
2. An order is charged at most once: double charges = 0 across retries
   and duplicate callbacks.
3. Every captured charge ends as confirmed tickets or a refund:
   charged-but-seatless orders = 0.
4. Every lapsed hold returns to sale: seats free at the end = 0 and each
   lapsed seat can be traced to a new holder or buyer.
5. The gate bounds in-flight bookings at its cap and spreads admission:
   peak concurrent bookings ≤ cap, and the last fan's wait ≈ fans ÷
   admit rate.
