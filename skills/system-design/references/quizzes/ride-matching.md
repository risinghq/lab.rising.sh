---
topic:
  title: Ride matching
  summary: Find a driver nearby within seconds, offer the ride to one at a time, and never send two cars.
  group: money
  order: 5
concepts: [geospatial-indexes, atomic-check-and-set, holds-with-expiry]
questions:
  - id: positions
    ask: >-
      300,000 drivers send their position every 4 seconds. Where do you keep it?
    options:
      - text: In the main database, with an index on the place.
        why: It makes 75,000 changes of an index a second, for data that is worthless after 4 seconds.
      - text: In memory, under the cell of the map the driver is in.
        right: true
        why: >-
          75,000 small changes a second are easy for memory. After a crash, all positions are
          back within 4 seconds.
      - text: In a file for each driver.
        why: To find drivers near a person you would have to open all the files.
  - id: edge
    ask: >-
      You look for drivers in the cell of the person. The nearest driver is 50 metres away and is
      not found. Why?
    options:
      - text: The driver's position is 4 seconds old.
        why: In 4 seconds a car drives perhaps 50 metres. They would still be in the list.
      - text: The cells are too small, so make them larger.
        why: A large cell has an edge too. A person beside it has the same problem.
      - text: The driver is in the next cell. Search the cells around the person too.
        right: true
        why: A border can run between any two cars. The eight cells around cover the nearby ones.
  - id: best
    ask: Four drivers are near. Whom do you ask first?
    options:
      - text: The one with the shortest way by road, in minutes.
        right: true
        why: The nearest one in a straight line may be across the river. People wait for minutes and not for metres.
      - text: The one with the shortest distance in a straight line.
        why: It is a good first filter for the four. A river or a motorway makes it wrong.
      - text: All four at once. The fastest to tap gets the ride.
        why: Three drivers tap for nothing each time, and some tap while they drive.
  - id: two-rides
    ask: >-
      Two people ask for a ride in the same second, and the same driver is best for both. What
      prevents two offers?
    options:
      - text: Check that the driver is free, and then send the offer.
        why: Both checks say "free" before either offer is sent.
      - text: >-
          Change the driver from "free" to "offered to ride 81" in one step that works only if
          they are free.
        right: true
        why: One of the two changes fails, and that ride takes its next best driver.
      - text: Let one process handle all rides of the world.
        why: It prevents the doubles. Paris then stops when that process does.
  - id: silent
    ask: The driver does not react to the offer. The phone may be in a tunnel. What happens?
    options:
      - text: The offer stays until the driver answers.
        why: The person waits without end, and other drivers stand around the corner.
      - text: After 12 seconds the offer ends by itself, and the next driver gets it.
        right: true
        why: >-
          The limit is stored with the offer, so it ends even if your server dies. Another server
          finds the ride and asks the next driver. A late "yes" finds that the offer is over.
      - text: The ride is given to the driver, who will see it after the tunnel.
        why: Nobody knows whether the driver wants it, or whether the phone still has power.
---
