---
questions:
  - id: one-machine
    ask: >-
      There are 200 million places. An index entry holds an id, a position, a category and
      a name, about 42 bytes. How many machines does the index need for its size?
    options:
      - text: One. It fits in memory.
        right: true
        why: >-
          200 million × 42 bytes is 8.4 GB. You still run three, so that the peak is
          carried when machines fail. Size is not the reason.
      - text: About ten, because 200 million is a large number.
        why: Multiply before you split. The total is 8.4 GB, less than a laptop has.
      - text: One for each country.
        why: Splitting costs you a merge on every border. Do it when one machine is too small.
  - id: nine-cells
    ask: >-
      You read the person's map cell and the eight around it. Tests in Singapore are
      perfect. In Helsinki, some cafés inside the 5 km circle are missing. Why?
    options:
      - text: Helsinki has too few cafés to fill the list.
        why: The missing cafés exist, and they are inside the circle. They were never read.
      - text: Cells get narrower away from the equator, so nine of them do not cover the circle.
        right: true
        why: >-
          The same cell is 4.9 km wide in Singapore and 2.4 km in Helsinki. Work out which
          cells the circle touches. Do not assume nine.
      - text: The distance formula is wrong in the north.
        why: A wrong distance would sort badly or cut the edge. Here whole cells were never opened.
  - id: empty-index
    ask: >-
      An index machine restarts with nothing in memory and joins the others at once. What
      do travellers see?
    options:
      - text: An error, and the app tries again.
        why: An error would be better. The machine does not know that anything is wrong.
      - text: Slow answers, because the machine fills its memory from the database.
        why: The index is not a cache with a database behind it. What it lacks, it does not look up.
      - text: '"No places here", which looks like a true answer.'
        right: true
        why: >-
          An empty index answers fast and wrongly. The machine must load a snapshot and
          catch up on the changes before it takes any searches.
  - id: second-page
    ask: >-
      One step past the lesson. A traveller reads 20 cafés and asks for more. Meanwhile the third café closed. Page
      two means "skip 20". What goes wrong?
    options:
      - text: One café appears on both pages.
        why: That happens when a new café opens near the top. Here one was removed.
      - text: The café that was 21st is never shown.
        right: true
        why: >-
          Everything moved up by one, so it is now number 20 and gets skipped. Start page
          two after the last café shown, by its distance and id.
      - text: Page two is empty.
        why: The rest of the list is still there. It has only moved by one place.
  - id: split-map
    ask: >-
      One step past the lesson. The index has outgrown one machine. You can split places by a hash of their id, or by
      area of the map. What does a search cost with the hash?
    options:
      - text: It asks one machine, because a hash spreads places evenly.
        why: The spread is even, and that is the problem. Neighbours end up on different machines.
      - text: It asks the machines at the border of the circle.
        why: That describes a split by area. A hash knows nothing about borders.
      - text: It asks every machine and waits for the slowest.
        right: true
        why: >-
          Any machine may hold a café around the corner. Split by area, and most searches
          ask only one.
---
