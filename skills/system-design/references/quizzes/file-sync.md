---
topic:
  title: File sync
  summary: A folder that is the same on a laptop, a phone and a colleague's computer, even after a flight without internet.
  group: media
  order: 4
concepts: [large-files, crdts]
questions:
  - id: small-change
    ask: >-
      A person changes one line in the middle of a file of 800 MB. The text keeps its length.
      What goes over the network?
    options:
      - text: The whole file, because files are stored as a whole.
        why: Each save then costs 800 MB. On a home connection that is several minutes.
      - text: The one part of some megabytes that changed, and a new list of parts.
        right: true
        why: >-
          The file is cut into parts that are named by their content. All other parts keep their
          name, so the server has them.
      - text: Only the line that changed.
        why: The server sees bytes and no lines. A video or a zip file has none.
  - id: shifted
    ask: >-
      Parts are cut every 4 MB. A person adds one word at the start of the file, and the whole
      file is sent again. Why?
    options:
      - text: The word is in the first part, and the first part holds the list.
        why: The list is stored apart. Every part changed here, and the reason is their borders.
      - text: The parts are too large, so cut every 1 MB.
        why: Each smaller part is shifted in the same way, and all of them change.
      - text: Every byte moved, so every part has new content. Cut where the content has a pattern.
        right: true
        why: The borders then move together with the text. One or two parts change.
  - id: conflict
    ask: >-
      Ana and Ben both change the same spreadsheet on two flights. Both land and connect. What
      does the service do?
    options:
      - text: It keeps both. One gets the name, and the other is saved beside it as a conflicted copy.
        right: true
        why: >-
          The service cannot read the meaning of a spreadsheet. Two files are a nuisance, and no
          work is lost.
      - text: The later one wins.
        why: One of them loses hours of work and is not even told.
      - text: It locks the file while somebody has it open.
        why: A laptop on a flight cannot ask for the lock. Online it helps, and here it came too late.
      - text: It merges the bytes of both.
        why: The result of mixing two spreadsheets byte by byte does not open any more.
  - id: noticed
    ask: >-
      Ten million computers are online. A folder changes on 1 in 1,000 of them each minute. How
      do the others learn of it?
    options:
      - text: Each asks for changes every 5 seconds.
        why: That makes 2 million requests a second, and nearly all answers are "nothing".
      - text: Each keeps a line open. The server says "something changed", and the computer then asks what.
        right: true
        why: >-
          The note is tiny and may be lost. The computer asks for all changes after the last
          one it knows, so it also catches up after a flight.
      - text: The server sends the changed file through the open line.
        why: >-
          A computer may be on a train, or may have the parts already. It should decide what to
          load and when.
  - id: deleted
    ask: A program deletes all 9,000 files of a person, and the sync removes them everywhere. What do you need?
    options:
      - text: A question before each delete.
        why: The program, or the hurried person, confirms that as well.
      - text: A copy on every computer that does not sync.
        why: Then nothing is the same any more, and that was the purpose.
      - text: A delete that only marks. The parts stay for 30 days, and the folder can go back to any day.
        right: true
        why: >-
          Parts never change, so an old version is only an old list. A job removes parts that no
          list has used for 30 days.
---
