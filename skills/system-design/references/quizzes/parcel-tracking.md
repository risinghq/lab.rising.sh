---
topic:
  title: Parcel tracking
  summary: Scans from trucks and warehouses arrive late, twice and in the wrong order. The customer must still see one true story.
  group: scale
  order: 5
concepts: [queues-and-retries, read-through-caching]
questions:
  - id: events
    ask: A parcel is scanned about 12 times on its way. What do you store?
    options:
      - text: One row for the parcel, with its newest state.
        why: When a customer asks where it was on Tuesday, nobody knows. A wrong scan also destroys the right one.
      - text: Every scan as an entry that never changes, and the newest state worked out from them.
        right: true
        why: The scans are what happened. The state can be worked out again whenever a rule changes.
      - text: One row with twelve columns, one for each scan.
        why: Some parcels have 5 scans and others 30. Each new country would need new columns.
  - id: late
    ask: >-
      A truck has no signal for an hour. "Delivered" arrives at 15:00. Then "loaded on the truck"
      arrives, scanned at 9:00. What does the customer see?
    options:
      - text: '"On the truck", because it came last.'
        why: The parcel is on the table in front of them.
      - text: An error, because the sequence is wrong.
        why: Late scans are normal. The customer can do nothing about them.
      - text: '"Delivered", because the time of the scan decides.'
        right: true
        why: >-
          Store both times, the one of the scan and the one of its arrival. The late scan goes to
          its place in the history.
  - id: repeat
    ask: A scanner sends its 200 scans, gets no answer and sends all 200 again. How do you notice?
    options:
      - text: Each scan has an id from the scanner, and the table accepts each id once.
        right: true
        why: The scanner can repeat as often as it likes. It need not know what has arrived.
      - text: Scans of one parcel within a minute count as one.
        why: A parcel can have two real scans in a minute, such as "arrived" and "sorted".
      - text: The scanner sends only once.
        why: When the request is lost, all 200 scans are lost.
  - id: readers
    ask: >-
      Before the holidays, people look at their parcel 30 times a day. There are 20 million
      parcels on the way. Which number should worry you?
    options:
      - text: The scans. 20 million parcels bring 240 million scans a day.
        why: They take several days for their 12 scans. It is less than 1,000 a second.
      - text: The storage of the scans for a year.
        why: A scan is some 200 bytes. A year of them fits on a few disks.
      - text: The reads, about 7,000 a second on average. A state that is a minute old is fine.
        right: true
        why: >-
          20 million × 30 ÷ 86,400. Nearly all show the same state as before, so keep the finished
          answer and renew it when a scan arrives.
  - id: tell
    ask: The app must tell people when the parcel is delivered. Who sends that message?
    options:
      - text: A job that looks every minute for parcels with a new state.
        why: It goes over 20 million parcels to find those that changed.
      - text: The service that stores the scan sends the push message before it answers the scanner.
        why: When the push provider is slow, the drivers stand in front of doors and wait.
      - text: >-
          The stored scan puts an event on a queue. The service for messages reads it and decides.
        right: true
        why: >-
          The scanner gets its answer at once. Billing and statistics can read the same events,
          and nobody changes the service for scans.
---
