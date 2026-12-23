---
concepts: [queues-and-retries, capacity-arithmetic]
questions:
  - id: rate
    ask: >-
      You want 1 billion pages in 30 days. A page needs 2 seconds from question to answer. How
      many must be in progress at any moment?
    options:
      - text: About 390
        why: That is the number of pages a second. Each one is in progress for two seconds.
      - text: About 770
        right: true
        why: >-
          1 billion ÷ 2.6 million seconds is 386 a second, times 2 seconds. A few computers can
          do it, because the crawler mostly waits.
      - text: About 33 million
        why: That is the number of pages for one day.
  - id: polite
    ask: >-
      Your queue happens to hold 50,000 pages of one small shop in a row. What happens, and
      what do you do?
    options:
      - text: Nothing special. A queue is worked off in its order.
        why: The shop gets hundreds of requests at once and goes down. You did that.
      - text: Keep a queue for each site, and take from each only after a pause.
        right: true
        why: >-
          The pause protects the site. Thousands of other sites keep the crawler busy meanwhile.
      - text: Mix the pages of the queue at random.
        why: It spreads them by luck. A site with many pages still gets too many at once.
      - text: Skip sites with more than 10,000 pages.
        why: The pages that people look for are often on the large sites.
  - id: seen
    ask: >-
      A page holds 88 links. For each one you must know whether you have it already, among
      ten billion addresses. What fits in the memory of one computer?
    options:
      - text: All addresses in a set.
        why: >-
          A real address is about 72 characters, and a set in memory took 134 bytes for each.
          Ten billion of them need 1,340 GB.
      - text: Nothing. Ask the database for each address.
        why: >-
          It means about 34,000 questions a second. On a rented machine Postgres answered 95,000
          a second in one hour and 3,300 in the next, waiting on its disk.
      - text: A Bloom filter, of about 12.5 GB. It is sometimes wrong when it says "seen".
        right: true
        why: >-
          With 10 bits for each address, about 1 in 120 new pages is skipped by mistake. It is
          never wrong when it says "new", so no page is fetched twice because of it.
  - id: trap
    ask: >-
      One site has a calendar with a link to the next month, for ever. Your crawler is in the
      year 4812. What stops it?
    options:
      - text: A limit on pages for each site, and on how many links deep you go.
        right: true
        why: >-
          The limits work for every endless site, and you do not have to recognise the calendar.
          The pause for each site only slows it down.
      - text: A check whether you have seen the address.
        why: Each month has a new address, so it is always new.
      - text: A rule that skips all addresses with a date.
        why: News sites have dates in every address. The next trap has none.
  - id: again
    ask: A news page changes every hour, and a manual from 2009 never does. When do you fetch each again?
    options:
      - text: Both every day, which is fair.
        why: The news is a day old, and you load the manual 365 times a year for nothing.
      - text: Each by how often it changed before.
        right: true
        why: >-
          If a page was the same, wait twice as long. If it changed, come sooner. Ask with the
          date of your copy, and an unchanged page costs almost nothing.
      - text: Only when its owner asks for it.
        why: Some owners send such a signal. Most do not, and you would keep old pages for ever.
---
