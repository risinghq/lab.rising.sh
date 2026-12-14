---
topic:
  title: Video streaming
  summary: Take uploads of any format, and play them without a pause on a fast TV and on a slow phone.
  group: media
  order: 3
concepts: [large-files, queues-and-retries]
questions:
  - id: bandwidth
    ask: >-
      400,000 people watch at the same time, at 5 Mbit a second each. A server sends 10 Gbit a
      second. What does this tell you?
    options:
      - text: 200 servers are enough, so put them next to the database.
        why: >-
          The sum is right. All the video would still travel from one place to the whole world,
          which is slow for the far ones and costly.
      - text: It is 2 Tbit a second. The video must come from many places near the viewers.
        right: true
        why: >-
          400,000 × 5 Mbit. A CDN keeps the popular videos in each region, so most viewers never
          reach your storage.
      - text: It is 2 Gbit a second, so one server can do it.
        why: 400,000 × 5 is 2 million Mbit, which is 2 Tbit. It is a thousand times more.
  - id: upload
    ask: A person uploads 6 GB over a home connection. It breaks at 90%. What should happen?
    options:
      - text: The upload begins again.
        why: They lose an hour, and it may break again at the same point.
      - text: The server turns what it has into a shorter video.
        why: Nobody asked for a film without its end.
      - text: The app asks which parts have arrived and sends the missing ones.
        right: true
        why: >-
          The file goes to storage in parts of some megabytes. Only the parts that are missing
          go again.
  - id: quality
    ask: >-
      A viewer rides a train and the connection gets worse every minute. How does the film keep
      playing?
    options:
      - text: The player loads the whole film before it begins.
        why: It takes minutes to begin, and most people do not watch to the end.
      - text: >-
          The video exists in several sizes, cut into pieces of some seconds. The player picks
          the size for each next piece.
        right: true
        why: The player knows how fast the last piece came. It takes a smaller one before its buffer runs dry.
      - text: The server watches the connection and converts the film to fit while it plays.
        why: It would convert once for every viewer. Five ready sizes serve all of them.
  - id: convert
    ask: >-
      One computer needs 2 hours to convert a film of 2 hours. The author wants it online in
      about 5 minutes. What do you do?
    options:
      - text: Cut it into pieces of 10 seconds and convert them on many computers at once.
        right: true
        why: >-
          The film has 720 pieces, and they do not depend on each other. If a computer dies, one
          piece is done again.
      - text: Buy the fastest computer there is.
        why: It may be four times as fast, which makes 30 minutes. It also stands idle between films.
      - text: Put the film online first and convert it when someone watches.
        why: The first viewer then waits for it, and a phone may not play the original at all.
  - id: views
    ask: >-
      A video gets 20,000 views a second. The page shows the count. How exact must it be, and
      how do you store it?
    options:
      - text: Exact at every moment, with one update of the row for each view.
        why: The views of one video wait in line for one row. It manages some hundreds a second.
      - text: It need not be shown, because nobody trusts such numbers.
        why: Authors are paid by it. They need a right number, and it may be some minutes old.
      - text: Write each view to a log, and add the sums to the total every minute.
        right: true
        why: >-
          A log takes 20,000 small entries a second with ease. The total is a minute old, and
          the log lets you count again without false views.
---
