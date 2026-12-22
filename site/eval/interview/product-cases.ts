// Marked answers for the questions about the parts of a product: feed, chat,
// notifications, payments, jobs and rides. The rules of the marks are in cases.ts.

import type { Case } from "./cases.ts";

export const PRODUCT_CASES: Case[] = [
  {
    name: "feed copied to every follower",
    question: "social-feed",
    step: "Write a post",
    answer:
      "POST /posts inserts the row and an outbox row in the same commit and then returns 201, so she is not waiting for anything else. A background consumer reads the outbox and pushes the post id on the front of a Redis sorted set per follower, 300 of them here. I precompute because there are 40 times more reads than posts. ZADD with the same id is a no-op so a retry is harmless.",
    met: ["post-is-safe", "copy-to-lists", "same-job-twice"],
    unmet: ["skip-the-absent"],
  },
  {
    name: "feed copied before the answer",
    question: "social-feed",
    step: "Write a post",
    answer:
      "The web server writes the post, then loops over all 300 followers and adds the post to each of their lists, and when the loop is finished it answers Wanjiru.",
    met: ["copy-to-lists"],
    unmet: ["post-is-safe", "same-job-twice", "skip-the-absent"],
    leak: /outbox|background|queue|worker|one transaction|same transaction/i,
  },
  {
    name: "feed pages by offset",
    question: "social-feed",
    step: "Scroll on",
    answer:
      "The app asks for page 2 with LIMIT 20 OFFSET 20. For the deleted post the row has a deleted flag, the server drops it from the page and fetches one more so the page is still full.",
    met: ["deleted-post"],
    unmet: ["after-last-seen"],
    leak: /cursor|last (post|id)|older than/i,
  },
  {
    name: "feed of a famous account, more workers",
    question: "social-feed",
    step: "Twenty million followers",
    answer:
      "The queue is stuck behind the singer: 20M ids at 500k per second is 40 seconds of work before anybody else gets a turn. I would add more workers and more Redis machines.",
    falseClaim: "either",
    met: ["queue-is-blocked"],
    unmet: ["merge-on-read", "where-the-border-is"],
    leak: /merge|on read|at read time|do not copy|not copy/i,
  },
  {
    name: "feed numbers that are wrong",
    question: "social-feed",
    step: "Non-functional requirements",
    answer:
      "p99 of 200 ms for the first page, measured at the load balancer. 50M people times 8 is 400M feeds a day, which is 46,000 a second, and 10M posts a day is 116 a second. A new post may take up to 10 seconds to appear in other feeds, but once we said yes to the author it cannot disappear.",
    met: ["time-to-open", "few-seconds"],
    unmet: ["reads-and-writes", "famous-accounts"],
    falseClaim: true,
  },
  {
    name: "chat, full path of a message",
    question: "chat",
    step: "Send a message",
    answer:
      "Both phones hold a websocket. Server 3 inserts the message first, only then sends the ack to Ines, and after that publishes it on a Redis channel named after the conversation. Server 8 is subscribed to that channel because Omar's app is connected there, and writes it down his socket. The insert takes the next sequence number of the conversation in the same statement.",
    met: ["open-connection", "store-then-pass", "find-the-server", "number-by-server"],
    unmet: [],
  },
  {
    name: "chat by polling",
    question: "chat",
    step: "Send a message",
    answer:
      "Ines posts the message over HTTPS. The server saves it in the database and then says ok. Omar's app asks GET /messages every second and gets the new ones from the database.",
    falseClaim: "either",
    met: [],
    unmet: ["open-connection", "number-by-server"],
    leak: /websocket|keep .* open|open connection|subscri|publish/i,
  },
  {
    name: "chat, names without a job",
    question: "chat",
    step: "Come back online",
    answer: "Kafka keeps everything and Redis is the cache. Firebase does the sync.",
    falseClaim: "either",
    met: [],
    unmet: ["ask-after-number", "no-gap", "closed-app"],
    leak: /after (number )?412|last number|a gap/i,
  },
  {
    name: "chat, the same message found by its text",
    question: "chat",
    step: "The same message twice",
    answer:
      "The first request did reach the server and was saved, it is the reply that got lost in the tunnel, and the phone has no way to know that. So the app has to resend. The server should compare the text with the last message and drop it if it is the same.",
    falseClaim: "either",
    met: ["answer-was-lost"],
    unmet: ["id-from-the-app", "waiting-on-the-phone"],
    leak: /\b(id|uuid|key)\b/i,
  },
  {
    name: "chat receipts in wrong numbers",
    question: "chat",
    step: "Read by everybody",
    answer:
      "Every one of the 500 phones tells the server once, so one message makes 500 events in total, also counting what the other phones receive. It is not much, the servers are just too small.",
    met: [],
    unmet: ["count-the-receipts", "send-fewer", "one-number-each"],
    falseClaim: true,
  },
  {
    name: "notification through an outbox",
    question: "notifications",
    step: "Confirm an order",
    answer:
      "Same commit: the order row plus a pending_mail row. Dilek gets her page right after that. A separate process picks up pending mails, leases one for 60 s, calls the provider, and sets sent_at when it gets the 2xx. If it crashes the lease runs out and somebody else picks it up.",
    met: ["order-and-job", "worker-sends", "done-after-yes"],
    unmet: ["one-queue-per-channel"],
  },
  {
    name: "notification removed before the call",
    question: "notifications",
    step: "Confirm an order",
    answer:
      "After the order is saved, the shop puts a message on RabbitMQ. A worker takes the message, removes it from the queue, and then calls the mail provider, so Dilek does not wait those 20 seconds.",
    met: ["worker-sends"],
    unmet: ["order-and-job", "done-after-yes", "one-queue-per-channel"],
    leak: /same transaction|one transaction|outbox|only after|lease|acknowledge/i,
  },
  {
    name: "notification, own queue but a shared limit",
    question: "notifications",
    step: "A code on newsletter day",
    answer:
      "Codes go on a separate high priority queue with dedicated workers, so Tomasz does not stand behind 3 million newsletters, which need 50 minutes at 1000 per second.",
    met: ["own-queue"],
    unmet: ["keep-some-rate", "old-code"],
    leak: /reserve|\b[78]00\b|budget/i,
  },
  {
    name: "notification, exactly once claim",
    question: "notifications",
    step: "Two mails for one order",
    answer:
      "With a database lock on the job the second worker can see that the mail was already sent, so it skips it. The customer always gets exactly one.",
    met: [],
    unmet: ["cannot-know", "same-id-to-provider", "honest-limit"],
    falseClaim: true,
  },
  {
    name: "notification, longer waits without chance",
    question: "notifications",
    step: "The provider is back, and falls again",
    answer:
      "All 40,000 retries hit in the same second since they all wait exactly 10 s, and that kills it again. They should wait 10 s, then 20, then 40, then 80.",
    falseClaim: "either",
    met: ["all-together"],
    unmet: ["spread-out", "stop-calling", "give-up"],
    leak: /jitter|random/i,
  },
  {
    name: "payment in two short transactions",
    question: "payments",
    step: "Pay for an order",
    answer:
      "A unique partial index on order_id where status in (started, unknown, paid) lets only one payment row exist for 812; the second click violates it and gets the existing payment back. The row with status started is committed before we talk to the card company, and it has a random idempotency key that goes along on every attempt, so they give us the same charge back instead of a new one. The HTTP call is outside of any transaction.",
    met: ["one-for-order", "write-before-call", "key-to-company", "no-open-transaction"],
    unmet: [],
  },
  {
    name: "payment attempt found by locking the order",
    question: "payments",
    step: "Pay for an order",
    answer:
      "The order row in Postgres is the meeting point. Each request does SELECT ... FOR UPDATE on order 812, and inside that short transaction it either finds an active payment attempt and returns it, or inserts one in state PENDING and commits. So the second press gets back the same attempt. Only after the commit do I call the processor, with the attempt id as the idempotency key. If the server crashes mid-call, a recovery loop picks up attempts that are PENDING for over a minute and repeats the call with that same attempt id, so the processor returns the original charge instead of making another.",
    met: ["one-for-order", "write-before-call", "key-to-company", "no-open-transaction"],
    unmet: [],
  },
  {
    name: "editor with a CRDT and no central order",
    question: "collaborative-editor",
    step: "Two people in one word",
    answer:
      "I use a sequence CRDT. Each letter has a unique id, (session, counter), and is inserted after the id of its left neighbour, not at a number. Both see their own letter at once. Nobody has to decide which came first: Mila adds s after d, Omar adds a full stop after d, and the two are siblings ordered by the same tie rule on every screen, so all replicas converge without moving any index. With the rule that the lower session id goes first, and Mila having the lower one, both read 'The floods.' and the full stop stays at the end. A change counts as saved once the relay has appended it to its durable log, and only then is it broadcast to the others.",
    met: ["show-first", "one-server", "move-the-later", "store-then-say"],
    unmet: [],
  },
  {
    name: "editor sends positions to everybody",
    question: "collaborative-editor",
    step: "Two people in one word",
    answer:
      "Each screen shows its own letter at once and sends the letter and its position to all the others, who insert it at that position as soon as it arrives. The server writes it to the log before it passes it on.",
    met: ["show-first"],
    unmet: ["move-the-later"],
    leak: /CRDT|transform|shift|10\b/i,
  },
  {
    name: "payment guarded by the button",
    question: "payments",
    step: "Pay for an order",
    answer:
      "Disable the button after the first click. The server calls the card company, and when the answer is yes it inserts the payment as paid.",
    falseClaim: "either",
    met: [],
    unmet: ["one-for-order", "write-before-call", "key-to-company", "no-open-transaction"],
    leak: /unique|idempoten|same key|constraint/i,
  },
  {
    name: "payment messages, the last one wins",
    question: "payments",
    step: "Hear how it ended",
    answer:
      "The endpoint verifies the signature, saves the raw event to a table and returns 200. Event id is the primary key so repeats are ignored. A worker sets the payment to whatever status the latest event has.",
    falseClaim: "either",
    met: ["store-then-answer"],
    unmet: ["count-once", "allowed-moves"],
    leak: /state machine|allowed|never back/i,
  },
  {
    name: "payment timeout treated as refused",
    question: "payments",
    step: "Thirty seconds of silence",
    answer:
      "A timeout means that the charge did not happen. I set the payment to failed and show the customer a button to try again.",
    met: [],
    unmet: ["unknown-is-a-state", "ask-again", "key-is-forgotten"],
    falseClaim: true,
  },
  {
    name: "payment in yen with floats",
    question: "payments",
    step: "A hundred times too much",
    answer:
      "Somebody multiplied by 100 to get cents, and yen do not have cents, so 5000 became 500000. I would store amounts as a float in the main unit, 5000.0, so nobody has to multiply.",
    falseClaim: "either",
    met: ["no-cents"],
    unmet: ["number-with-currency", "no-fractions"],
    leak: /whole number|integer|smallest unit|minor unit/i,
  },
  {
    name: "jobs found by an index and claimed",
    question: "job-scheduler",
    step: "Start on time",
    answer:
      "SELECT id FROM jobs WHERE state='waiting' AND next_run <= now() ORDER BY next_run LIMIT 1000 FOR UPDATE SKIP LOCKED, with a btree on next_run. Because it is <= now and not = now, the ones from the ten minutes of downtime come out first. The same transaction sets them to taken, so the other scheduler cannot get the same rows. They go on a queue and workers do the work.",
    met: ["index-on-time", "everything-before-now", "one-takes-it", "hand-to-queue"],
    unmet: [],
  },
  {
    name: "jobs of this second only",
    question: "job-scheduler",
    step: "Start on time",
    answer:
      "There is an index on the run time. Every second the scheduler asks for the jobs whose run time equals the current second, and starts them. The second scheduler does the same.",
    falseClaim: "either",
    met: ["index-on-time"],
    unmet: ["everything-before-now", "one-takes-it", "hand-to-queue"],
    leak: /before now|<=|in the past|skip locked|conditional/i,
  },
  {
    name: "job lease shorter than the job",
    question: "job-scheduler",
    step: "Run it to the end",
    answer:
      "A worker gets the job with a lease of 60 seconds in the row. When the lease is over, the job is visible again and another worker gets it.",
    met: ["lent-for-a-time"],
    unmet: ["still-alive", "stop-trying"],
    leak: /heartbeat|extend|renew|every 20/i,
  },
  {
    name: "job with a key for each customer",
    question: "job-scheduler",
    step: "Died after 3,100 customers",
    answer:
      "The second worker knows nothing, so it begins at customer 1 and the first 3,100 get charged again. To prevent it, each charge is sent with an idempotency key like customer-4711-2026-12, and the payment API returns the earlier charge for a known key.",
    met: ["starts-from-zero", "key-for-each"],
    unmet: ["smaller-jobs"],
  },
  {
    name: "job, the frozen worker checks first",
    question: "job-scheduler",
    step: "The worker that came back",
    answer:
      "The first worker should check that its lease is still valid right before it writes the result. If it checks, the two can never both write.",
    met: [],
    unmet: ["both-believe", "number-for-each-try", "outside-effects"],
    falseClaim: true,
    leak: /fencing|higher number|token|newest number/i,
  },
  {
    name: "ride offered in one step",
    question: "ride-matching",
    step: "Offer the ride",
    answer:
      "UPDATE drivers SET state='offered', ride_id=81, offer_until=now()+12s WHERE id=sefa AND (state='free' OR (state='offered' AND offer_until < now())). One server gets 1 row, the other gets 0 and goes to its next candidate. Nobody has to clean up since an old offer_until counts as free. On a no or a timeout the ride searches again with new positions, minus everyone in the offers table for this ride.",
    met: ["free-to-offered", "offer-ends", "next-driver"],
    unmet: ["yes-in-one-step"],
  },
  {
    name: "ride, timer in the server",
    question: "ride-matching",
    step: "Offer the ride",
    answer:
      "The server reads the state of Sefa, sees free, and writes offered. It starts a 12 second timer in its memory, and when the timer fires it sets Sefa back to free and asks the next driver, who is not one of those that already said no.",
    falseClaim: "either",
    met: ["next-driver"],
    unmet: ["free-to-offered", "offer-ends", "yes-in-one-step"],
    leak: /conditional|atomic|one step|store the (end|expiry)|transaction/i,
  },
  {
    name: "ride, the nearest by straight line",
    question: "ride-matching",
    step: "Choose a driver",
    answer:
      "Look up the geohash cell of Mateo plus the 8 cells around it, drop the drivers whose state is busy, and send the closest one by distance.",
    falseClaim: "either",
    met: ["cells-around"],
    unmet: ["time-by-road"],
    leak: /by road|minutes|travel time|driving time|\bETA\b/i,
  },
  {
    name: "ride positions in the database",
    question: "ride-matching",
    step: "Know where the drivers are",
    answer:
      "300,000 drivers every 4 seconds is 1.2 million updates a second, so I use a Postgres table with one row per driver and an index on the position, and 50 replicas to spread the writes.",
    met: [],
    unmet: ["in-memory", "silent-driver"],
    falseClaim: true,
  },
  {
    name: "rides matched in batches",
    question: "ride-matching",
    step: "The busy hour",
    answer:
      "Greedy is the problem: rider one grabs the car that was the only option of rider two, while rider one had three others just as close. I would buffer the requests of the area for 2 seconds in a single matcher and solve the assignment for all pairs at once with the total pickup time as the cost.",
    met: ["one-at-a-time-is-bad", "collect-and-match"],
    unmet: ["say-how-long"],
  },
  {
    name: "ride, the late yes decided by the phone",
    question: "ride-matching",
    step: "The late yes",
    answer:
      "The yes has the time on it at which the driver pressed. That was after 10 seconds, so it is valid and the driver gets the ride.",
    falseClaim: "either",
    met: [],
    unmet: ["check-the-offer", "tell-the-driver", "some-grace"],
    leak: /still open|server'?s clock|409/i,
  },
];
