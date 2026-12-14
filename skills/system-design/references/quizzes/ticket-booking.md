---
questions:
  - id: two-fans
    ask: >-
      Two fans tap seat F12 in the same second. Each server reads "free" and then writes
      "held". Both fans get the seat. What is the smallest fix?
    options:
      - text: Refresh the seat map every second, so that fans see taken seats sooner.
        why: >-
          The map is a hint. However fresh it is, two fans can still tap in the same
          moment.
      - text: Make one write that changes the seat only if it is still free.
        right: true
        why: >-
          The database handles the two writes one after the other. The second one changes
          no row, so that fan hears "taken".
      - text: Check the seat again after writing it.
        why: Both fans find their own hold or the other's, and neither knows who was first.
      - text: Put the seats in a cache, because it is faster.
        why: Speed makes the gap shorter. Read first and write later is still two steps.
  - id: lapsed-hold
    ask: >-
      A hold lasts ten minutes. A job runs every minute and frees the old ones. One night
      the job stops. What should happen to seats whose time is over?
    options:
      - text: They can be sold, because a hold past its time counts as free.
        right: true
        why: >-
          Every read and write compares the time itself. The job only tidies up, so
          nothing is lost when it stops.
      - text: They stay held until the job runs again, because the job owns that change.
        why: The sale then depends on a job that nobody watches. A full hall looks sold out.
      - text: The fan's browser frees them when its clock ends.
        why: Browsers close, crash and lose their connection. The seats would never come back.
  - id: slow-bank
    ask: >-
      A fan presses Pay nine minutes into a ten minute hold. The bank takes two minutes to
      answer. How do you keep the seats from being sold to someone else?
    options:
      - text: Make every hold last 30 minutes.
        why: Seats that fans walk away from then stay off sale three times as long.
      - text: Refuse to take a payment after the eighth minute.
        why: A bank can take longer than any margin you choose, and honest fans are sent away.
      - text: Sell the seats, and refund the first fan if the payment succeeds.
        why: The fan paid in time and has no ticket. That breaks the one promise of the service.
      - text: Mark the seats "paying" before you call the bank.
        right: true
        why: >-
          A seat that is being paid for does not lapse. Something must then end that state,
          so a job asks the bank about payments that never got an answer.
  - id: charged-twice
    ask: >-
      The call to the payment company times out. You do not know if the card was charged.
      What do you send next?
    options:
      - text: Nothing. Tell the fan that the payment failed.
        why: The charge may have gone through. The fan pays and gets no ticket.
      - text: The same charge with a new id, so it is not mistaken for the old one.
        why: A new id is a new charge. If the first one worked, the fan pays twice.
      - text: The same charge with the same idempotency key.
        right: true
        why: >-
          The company has seen the key. It returns the first result if there is one, and
          charges once if there is none.
  - id: the-crowd
    ask: >-
      Two million fans arrive for 50,000 seats. The database that keeps the seats takes
      about 10,000 holds a second. What goes in front of it?
    options:
      - text: More web servers, so that no fan waits.
        why: >-
          They pass the crowd on faster. The seats still live in one database, and now it
          gets every fan at once.
      - text: A waiting room that lets fans in at the rate the database can take.
        right: true
        why: >-
          Waiting is cheap, and you can add machines for it. The database sees only the
          fans who were let in.
      - text: A copy of the seat database for each region, so that each takes part of the crowd.
        why: Two copies can each sell the same seat. A seat needs one place that decides.
---
