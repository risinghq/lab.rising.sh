---
topic:
  title: Several regions
  summary: Serve Lima and Tokyo from nearby, survive the loss of a whole region, and say what may be lost.
  group: scale
  order: 3
concepts: [replication, crdts, dependency-failure]
questions:
  - id: distance
    ask: >-
      Your servers are in Virginia. A page in Tokyo makes 6 requests, one after the other. Each
      needs 160 ms there and back. What helps most?
    options:
      - text: Faster servers in Virginia.
        why: The servers need perhaps 20 ms of each request. The other 160 are distance.
      - text: Compress the answers.
        why: Small answers travel just as far. The 960 ms are six trips and no bytes.
      - text: >-
          Answer reads from Tokyo, and join the 6 requests to one where they must go to Virginia.
        right: true
        why: >-
          A read nearby takes some milliseconds. For the rest, one trip of 160 ms takes the place
          of six.
  - id: lost-region
    ask: >-
      Virginia copies its writes to Ohio, 2 seconds behind. Virginia is gone, and Ohio takes
      over. What do you tell the owner of the shop?
    options:
      - text: Nothing was lost, because there is a copy.
        why: The copy was 2 seconds old. Orders from those seconds are not in Ohio.
      - text: >-
          The orders of about 2 seconds are missing. They come from the payment provider's list or
          from Virginia later.
        right: true
        why: >-
          This is the price of not waiting for Ohio. Agree on it before the bad day, and write
          down how the missing orders are found.
      - text: The shop must stay closed until Virginia is back.
        why: That may take a day. A shop that loses 2 seconds is better off open.
  - id: split
    ask: >-
      The link between two regions breaks. Both are healthy, and each believes the other is dead.
      Both accept writes to the stock of the same shoes. How do you prevent it?
    options:
      - text: >-
          Add a third place that votes. A region that cannot reach a majority stops accepting
          writes.
        right: true
        why: >-
          Only one side can have two votes of three. The other shows the shop without selling,
          until the link is back.
      - text: Make the link redundant.
        why: It makes the day rarer. GitHub's two coasts lost each other for 43 seconds, and that was enough.
      - text: Compare the two lists when the link is back, and the newer entry wins.
        why: Both have sold the last pair. The comparison tells you whom to disappoint.
  - id: which-data
    ask: Which of these can every region change on its own, and merge later?
    options:
      - text: The balance of a gift card.
        why: Two regions could each spend the same 50 dollars.
      - text: The products in a cart.
        right: true
        why: >-
          If both regions added something, the cart has both. At worst a removed product is back,
          and the customer sees it before paying.
      - text: The last room in a hotel.
        why: Both regions sell it, and one guest has no bed.
      - text: A username at sign-up.
        why: Two people can take the same name in two regions. Merging cannot give both what they chose.
  - id: practice
    ask: >-
      The plan for losing a region is written down. It was never tried. What is the most likely
      surprise on the real day?
    options:
      - text: The plan has spelling mistakes.
        why: They do no harm. A step that no longer works does.
      - text: There is none, if two people have checked the plan.
        why: The plan was right when it was written. The system has changed every week since.
      - text: >-
          Ohio needs something that only ran in Virginia, or is too small for the full load.
        right: true
        why: >-
          The login, a key or a queue is easily forgotten. Move the traffic on purpose twice a
          year, on a quiet day, and you find it while Virginia still runs.
---
