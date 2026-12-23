---
concepts: [large-files, unique-ids, read-through-caching]
questions:
  - id: size
    ask: >-
      People create 2 million pastes a day, of 10 KB on average. How much text is that after a
      year, before copies?
    options:
      - text: About 7 TB
        right: true
        why: 2 million × 10 KB is 20 GB a day, and 365 days make 7.3 TB.
      - text: About 70 GB
        why: That is less than four days. One day brings 20 GB.
      - text: About 700 TB
        why: It would need pastes of 1 MB. Work out one day first, which is 20 GB.
  - id: where
    ask: Where do the texts go?
    options:
      - text: Into one database row each, next to the owner and the date.
        why: >-
          It works for a long time. The database, its backups and its replicas then grow by
          20 GB a day of text that no query ever searches.
      - text: Onto the disk of the server that took the request.
        why: The next request goes to another server, and a broken disk loses the pastes.
      - text: Into object storage, with a small row in the database that points to each.
        right: true
        why: >-
          The database and its backups stay small: in our test, 371 MB against 8.7 GB for one
          day. The texts lie where a terabyte is cheap.
  - id: guess
    ask: >-
      A paste is "unlisted": whoever has the link can read it. The links end in 1, 2, 3 and so
      on. What is wrong?
    options:
      - text: The links become long after some years.
        why: Two million a day still fits in ten digits for more than ten years.
      - text: Anybody can count through the links and read every unlisted paste.
        right: true
        why: >-
          The link is the only lock. It needs enough random characters, such as 22 of base 62,
          that nobody can try them all.
      - text: Two servers could hand out the same number.
        why: One counter in the database prevents this. The problem stays, even with correct numbers.
  - id: expiry
    ask: >-
      Pastes expire after an hour, a day or a year. A job deletes expired ones at night. At
      noon, a person opens a paste that ended at eleven. What should happen?
    options:
      - text: They see it, because the job has not run yet.
        why: The owner chose one hour. It must not depend on a cleaning schedule.
      - text: The read checks the date and answers that it is gone. The job only frees the space.
        right: true
        why: >-
          The rule belongs where people read. The job can then run late or fail for a day, and
          nobody sees an expired paste.
      - text: The job runs every second.
        why: >-
          With an index on the end date that costs almost nothing, but a paste can still be read
          for up to a second after it ended. Only a check in the read makes that zero.
          A CDN copy skips the check, so it must stop at the end of the paste too.
  - id: cached
    ask: >-
      Suppose a CDN keeps popular pastes for a day. An owner deletes a paste that contains a password.
      What else must you do?
    options:
      - text: Nothing. Only a few people know the link.
        why: Anyone who has the link still gets the password from the CDN for up to a day.
      - text: Tell the owner that it can take a day.
        why: That is honest and no help. The password stays readable.
      - text: Purge the link from the CDN as part of the delete, and keep short lifetimes there.
        right: true
        why: >-
          The purge removes the copy within seconds. If a purge is lost, a lifetime of some
          minutes limits the damage.
---
