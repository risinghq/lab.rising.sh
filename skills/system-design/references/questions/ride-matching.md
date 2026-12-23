---
title: Ride matching
level: advanced
summary: Find a driver near a rider within seconds, while 300,000 drivers move, and never promise one driver to two people.
brief: >-
  A rider stands on the street and asks for a car. The app finds a free driver
  who can be there soon and offers the ride. The driver has a few seconds to
  accept. If the driver says no or says nothing, the next one is asked. Design
  the part from the request to the driver who accepts.
scale:
  - figure: 300K
    label: drivers are on the road at the busiest time
  - figure: 4s
    label: between two positions from each driver
  - figure: 2M
    label: rides a day
  - figure: "100"
    label: requests a second at the busiest time
  - figure: 12s
    label: is how long a driver can think about an offer
functional:
  - Ask for a ride from one place to another.
  - Offer the ride to a free driver nearby, who accepts it or not.
  - Show the rider who comes, and where the car is.
  - Cancel before the ride begins.
nonFunctional:
  - Most riders have a driver within 30 seconds.
  - A driver never has two rides at once, and a ride never has two drivers.
  - The position of a driver is at most some seconds old.
  - A ride that was asked for is never forgotten, although a server dies.
  - One city that is down does not stop the others.
outOfScope:
  - The price.
  - Payment.
  - The way that the driver takes.
  - Ratings.
  - Sharing a car with other riders.
concepts:
  - geospatial-indexes
  - atomic-check-and-set
  - holds-with-expiry
lesson: ride-matching
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the app must do, in three to five short sentences. Cover what the
      rider tells you, what the driver can do with an offer, and what the rider
      sees while the car is coming.
    points:
      - id: ask-for-ride
        required: true
        text: What the rider gives.
        ask: A rider opens the app on a street corner. What do they tell you?
        answer: Where they are and where they want to go.
      - id: driver-decides
        required: true
        text: What the driver does with a ride.
        ask: You have found a driver. Does the ride begin now? What if the driver is about to go home?
        answer: The driver gets an offer and accepts it or not. If not, another driver is asked.
      - id: see-the-car
        required: true
        text: What the rider sees while waiting.
        ask: A driver is on the way. What does the rider want to see?
        answer: Who comes, and where the car is now.
      - id: call-off
        required: false
        text: Either side can step back.
        answer: The rider or the driver can cancel before the ride begins. After a driver cancels, the search starts again.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Say how well the app must work, with a number where you can. Cover how
      long the rider may wait for a driver, which result is never allowed
      between rides and drivers, and how many positions and requests arrive a
      second.
    points:
      - id: time-to-driver
        required: true
        text: A time until somebody comes.
        ask: How long may the rider look at a spinning wheel? How many drivers can you ask in that time?
        answer: Most riders have a driver within 30 seconds. A driver has 12 seconds to answer, so there is time for about two drivers. The first choice has to be good.
      - id: one-to-one
        required: true
        text: What must never happen between drivers and rides.
        ask: Two riders stand at the same corner, with one car nearby. Which result is not allowed?
        answer: That both have the same driver. A driver has one ride at most, and a ride has one driver at most.
        concept: atomic-check-and-set
      - id: positions-a-second
        required: true
        text: The positions in numbers, next to the requests.
        ask: How many positions arrive each second, and how many requests? Which of the two decides the design?
        answer: 300,000 drivers every 4 seconds are 75,000 positions a second, and there are 100 requests. The positions decide where you can store them.
        concept: capacity-arithmetic
      - id: city-by-city
        required: false
        text: One city does not need another.
        answer: No driver in Lima takes a ride in Oslo. Each city can run on its own, and a failure stays there.
        concept: sharding
  - kind: entities
    minutes: 3
    prompt: >-
      Name each thing the app must remember. For a ride, say which states it
      goes through. For a driver, say how you know that they can be asked, and
      if that lives with their position.
    points:
      - id: ride
        required: true
        text: A ride, and its states.
        ask: What do you store about a ride? Through which states does it go until the rider sits in the car?
        answer: "Ride: id, rider, start, destination, driver, state (searching, accepted, on the way, riding, done, canceled)."
      - id: driver-state
        required: true
        text: If a driver can be asked, apart from where they are.
        ask: How do you know that a driver can get an offer? Does that live in the same place as the position?
        answer: "Driver: id, state (off, free, offered, busy), the ride. It must be exact and is in the database. The position is old after 4 seconds and is not."
      - id: offer
        required: false
        text: Each offer with its end.
        answer: "Offer: ride, driver, the time it ends, and the answer. It also shows whom we have asked already."
        concept: holds-with-expiry
  - kind: api
    minutes: 4
    prompt: >-
      Give the rider's call for a car and the driver's call to accept, with what
      goes in and what comes back. Say what the first returns when it is sent
      twice, and what the second returns when it comes too late.
    points:
      - id: ride-call
        required: true
        text: The request of the rider, and its repeat.
        ask: The rider presses the button, the network is bad, and the app tries again. What does your call look like, and how many cars come?
        answer: POST /rides with start, destination and a key. It returns 202 with the state "searching". The same key returns the same ride.
        concept: resource-apis
      - id: answer-call
        required: true
        text: The answer of the driver, also a late one.
        ask: How does a driver say yes? What comes back if the offer has gone to somebody else in the meantime?
        answer: POST /offers/{id}/accept returns 200 with the ride, or 409 if the offer is over.
        concept: resource-apis
      - id: position-call
        required: false
        text: The positions do not come as separate requests.
        answer: The driver's app keeps one connection open. It sends positions over it and gets offers through it.
        concept: live-delivery
  - kind: design
    title: Know where the drivers are
    minutes: 5
    scenario: >-
      300,000 drivers send their position every 4 seconds. Aroha drives through
      the city, and then her phone's battery dies.
    prompt: >-
      Follow one position from Aroha's phone. Say where you keep it and what a
      restart there loses. Say how the positions are arranged to answer "who is
      near", and what happens to hers when the phone dies.
    points:
      - id: in-memory
        required: true
        text: Where the positions are kept.
        ask: 75,000 positions arrive each second, and each is worthless 4 seconds later. Where do you put them, and what if that machine restarts?
        answer: In memory, one position for each driver, which the next one replaces. After a restart every driver has sent a new one within 4 seconds, so nothing needs a disk.
        concept: geospatial-indexes
      - id: by-cell
        required: true
        text: The positions are sorted for the question "who is here?".
        ask: A rider asks for a car. You cannot measure the distance to every driver. How are the positions arranged?
        answer: By the cell of a grid on the map. A new position moves the driver to another cell if it is in one.
        concept: geospatial-indexes
      - id: silent-driver
        required: true
        text: A driver who sends nothing is not asked.
        ask: Aroha's phone is off, and her last position is at the station. What happens to it?
        answer: Each position has its time. One that is older than 15 seconds does not count, and is removed.
  - kind: design
    title: Choose a driver
    minutes: 5
    scenario: >-
      Mateo stands at the edge of a cell, beside a river. The nearest car is 300 m
      away, on the other side of the water.
    prompt: >-
      Say which drivers you look at when Mateo stands at the edge of a cell. Say
      how you compare the car across the river with the others, and how you
      leave out drivers who cannot take a ride.
    points:
      - id: cells-around
        required: true
        text: The search does not end at the border of the cell.
        ask: The index gives you the drivers in Mateo's cell. Who is missing?
        answer: Drivers just across the border. Read the cells around it too, and go further out if there are too few.
        concept: geospatial-indexes
      - id: time-by-road
        required: true
        text: What "near" means for a car.
        ask: The car across the river is the nearest one on the map. Is it the best choice? How do you find out?
        answer: No. Take the 10 nearest by straight line, and ask the road map how many minutes each one needs. The fewest minutes win.
      - id: free-right-now
        required: true
        text: Only drivers who can take a ride.
        ask: Some of these drivers have a passenger. How do you leave them out, and how sure are you?
        answer: The index holds the state of each driver and leaves out busy ones. Otherwise the nearest ten can all be busy on a full evening. It may be a second old, so the offer checks the state again in the database.
  - kind: design
    title: Offer the ride
    minutes: 6
    scenario: >-
      Two riders ask in the same second, and two servers choose the same driver,
      Sefa, as the best one for both. Sefa is looking at the road.
    prompt: >-
      Follow both offers to Sefa. Say what lets only one of them succeed, what
      ends an offer that nobody answers even if the server crashed, and what
      happens to the rider next.
    points:
      - id: free-to-offered
        required: true
        text: Only one of the two rides gets Sefa.
        ask: Both servers have read that Sefa is free. What does each of them do next, so that only one succeeds?
        answer: One conditional change in the database, from free to offered for ride 81, only if the state is still free. The second server changes no row and takes its next driver.
        concept: atomic-check-and-set
      - id: offer-ends
        required: true
        text: An offer without an answer ends by itself.
        ask: Sefa does not answer, and the server that made the offer crashes. Who frees Sefa, and when?
        answer: The end of the offer is stored with it, 12 seconds ahead. After that time everyone treats Sefa as free, with no server that has to remember it.
        concept: holds-with-expiry
      - id: next-driver
        required: true
        text: The ride goes on to somebody else.
        ask: Sefa said no. What happens to the rider, and who is never asked again for this ride?
        answer: The search runs again at once with fresh positions. It leaves out the drivers who were asked already.
      - id: ride-is-found-again
        required: true
        text: The ride goes on when its server has died.
        ask: Sefa is free again. Who looks for the next driver for this rider?
        answer: The stored end frees Sefa, but nobody looks for the next driver. So every server asks the database each second for rides whose offer is over, and takes them on.
        concept: holds-with-expiry
      - id: yes-in-one-step
        required: false
        text: The yes changes both sides together.
        answer: One transaction sets the ride to accepted and the driver to busy. A crash cannot leave one without the other.
  - kind: deep-dive
    title: The late yes
    minutes: 4
    prompt: >-
      A driver gets an offer and drives into a tunnel. The driver presses "yes"
      after 10 seconds, and the message leaves the phone after 25. In the
      meantime the ride went to somebody else. What does your server do with
      this yes?
    points:
      - id: check-the-offer
        required: true
        text: The yes is compared with the offer as it is now.
        ask: What does the server look at before it accepts a yes? Whose clock counts?
        answer: The server accepts only if this offer is still open, by its own clock and in one step. Otherwise the answer is 409, and nothing changes.
        concept: holds-with-expiry
      - id: tell-the-driver
        required: true
        text: The driver learns what happened.
        ask: The driver believes that they have a ride, and turns around. What does the app show?
        answer: The app shows "waiting" until the server has confirmed. Then it says that the ride is gone, and the driver is free for the next one.
      - id: some-grace
        required: false
        text: Gives the network a little time.
        answer: The phone shows 12 seconds and the server waits 14. A yes at the last moment still counts.
  - kind: deep-dive
    title: The busy hour
    minutes: 5
    prompt: >-
      In a busy hour the drivers can just serve all the riders. Each request
      takes its nearest driver at once.
      Many servers fight for the same drivers, and some riders get a car from far
      away although one was around the corner. What do you change?
    points:
      - id: one-at-a-time-is-bad
        required: true
        text: Says why the best choice for each is not the best for all.
        ask: The first rider takes a driver who was 2 minutes away. The next rider had only that one nearby. What was lost?
        answer: The first rider had other drivers just as near. Choosing one by one ignores the riders who come a second later, so the sum of the waiting times is larger.
      - id: collect-and-match
        required: true
        text: Decides for many riders together.
        ask: What could you do if you waited two seconds before you decide?
        answer: One process for each area collects requests for two seconds and matches all riders and drivers together, for the least waiting in total. It also ends the fight over drivers.
      - id: say-how-long
        required: false
        text: Knows when matching cannot help.
        answer: After a concert, 2,000 people ask for 150 drivers in five minutes. Every driver is taken whatever you do, and planning together saved 8 seconds of 781. The rest get a place in a line with an honest time, and drivers further away are told where they are needed.
        concept: waiting-room
  - kind: deep-dive
    title: The map is empty
    minutes: 5
    prompt: >-
      The machine with all positions of one city restarts. For some seconds its
      index has no driver. 40 people ask for a car in that time, and all of them
      read "no cars near you". How do you treat this restart better?
    points:
      - id: empty-or-unknown
        required: true
        text: Separates "there is nobody" from "I do not know yet".
        ask: What did the index say, and what was true? How could the machine have known the difference?
        answer: The index said that nobody is there, and it was only not filled yet. It knows when it started, so it should say "not ready" until it has heard from the drivers once.
      - id: riders-wait
        required: true
        text: The 40 riders get a car after a few seconds.
        ask: The positions come back by themselves. How long does that take, and what do the riders see until then?
        answer: 4 seconds, because every driver sends again. The rides stay in the state "searching", and the search repeats until it finds somebody or the 30 seconds are over.
      - id: second-index
        required: false
        text: A second machine has the same positions.
        answer: Every position goes to two machines. If one restarts, the other answers.
        concept: replication
---

**Position servers** keep the place of every driver in memory, sorted into cells
of the map. **Postgres** has the rides, the offers and the state of each driver.
The **matching service** joins the two. Each city has its own set.

```mermaid
flowchart LR
  D[Driver] <-->|positions, offers| G[Connection servers]
  R[Rider] -->|POST /rides| M[Matching service]
  G -->|every 4 s| P[Positions in memory, by cell]
  M -->|free drivers around| P
  M -->|minutes by road| S[Road map service]
  M -->|free to offered, ends in 14 s| PG[(Postgres: rides, drivers, offers)]
  M -->|offer| G
  G -->|yes or no| M
```

## The positions

Each driver's app keeps a connection open and sends a position every 4 seconds.
It replaces the last one. A position older than 15 seconds does not count. After
a restart the index is complete again in 4 seconds, and until then it answers
"not ready".

## Finding a driver

The service reads the cell of the rider and the cells around it. It takes the 10
nearest free drivers, asks for the minutes by road, and begins with the fewest.
It reads further cells until it has ten and no unread cell can hold a nearer one. The index knows who is free, so a
busy evening does not fill the ten places with drivers who cannot come.

## The offer

One change turns the driver from free to offered, only if they are still free,
and stores the end of the offer. The driver's app shows it for 12 seconds, and the
service waits 14, so a yes at the last moment still arrives. A yes
sets the ride to accepted and the driver to busy in one transaction. After a no,
or after the end, the search runs again without the drivers who were asked.

## Many riders at one place

In a busy area one process collects the requests of two seconds and matches all
of them together. This gives a shorter wait in total than taking the best
driver for each, one after the other. It helps most when there are about as many
drivers as riders. With far too few drivers, no way of matching helps, and the
riders need an honest line.

The shortest wait in total is not fair to everybody: a rider at the edge can be
passed over again and again. So there is a limit on how often that may happen to one
person. Serving the longest wait first would be fair, but then most of the gain is lost.

## When something fails

If a position server dies, a second one has the same positions. If a matching
server dies, its rides are still "searching" in Postgres. Each ride stores the
time at which somebody must look at it again. Every server looks for rides past
that time and takes them on for a few seconds. A timer in the memory of one
server is not enough: the ride would search forever when that server dies. If Postgres is down in a city,
nobody there gets a new ride, and running rides go on.

## Trade-offs

- A driver is asked alone, so no answer costs the rider 14 seconds. Asking
  three at once is faster, and two of them are told that they came too late.
- Waiting two seconds to match many riders together gains nothing in a quiet
  street. So we do it only where many riders want the same drivers.
- Positions in memory are lost in a restart. Nothing else needs them.
