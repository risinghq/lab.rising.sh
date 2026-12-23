---
title: Large files
family: storage
lesson: file-sync
summary: Keep bytes out of the database and away from your servers. Cut them into parts, name each part by its content, and serve them from near the reader.
---

# Large files

A photo, a video or a synced folder has two kinds of data. The facts about the
file are small and change often, such as its name, its owner and its state. The
bytes are large and never change once written. Keep them apart.

## Facts in the database, bytes in object storage

The database has one row for each file, with the key of the object that holds
the bytes. Object storage keeps the bytes on several machines for a fraction of
the price of a database disk.

With the bytes in the database, its backup, its cache and its replicas all grow
with every video.

## Let the client talk to the storage

A text of 10 KB can go through your server. A video cannot: 2 GB fill its connections and its network twice,
on the way in and on the way out. Give the client a signed address instead. The
address allows one upload of one object for some minutes.

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Your server
  participant O as Object storage
  C->>S: I want to upload a file of 2 GB
  S-->>C: a signed address
  C->>O: the bytes
  C->>S: it is there
  S->>O: check the size
  S-->>C: the file is ready
```

The server checks the person, the size and the type before it signs. It marks
the file as ready only after it has looked at the object.

## Cut it into parts

A phone loses its connection at 1.9 GB of 2. In one piece, it starts again at
zero. In parts of 8 MB, it repeats one part out of 250. (Smaller parts, such as 4 MB, suit files that change
often.)

The server now signs one address for each part, and the storage joins them at the end.
Parts can also go at the same time, and the client can ask the server which
parts it already has. Some uploads never finish, so a rule deletes loose parts after a
day.

## Serve it from near the reader

Put a CDN in front of the storage. The first reader in a city fetches the file
from far away, and the next ones get the copy nearby.

For private files, the server signs an address that ends soon. The CDN checks
the signature and does not need to ask you.

> **A good place to stop the first time.** Facts in the database, bytes in object storage, parts for a
> lost connection, and a CDN. The next parts are for files that change, such as a synced folder.

## Name a part by its content

A hash is a short text worked out from the bytes. The same bytes always give the same hash, and other
bytes give another one. Take it as the name of a part. Then:

- The same part is stored once in an account, however often it is uploaded.
- A part never changes, so every cache may keep it for ever.
- A changed file needs only its changed parts. The new version is a new list of
  names.

## One byte at the front

Cut parts at a fixed size, and one byte added at the front shifts every part after it. All names change.

**Fix:** cut where the content has a certain pattern. The cuts then move with the content, and an added
byte changes one part or two.

## When people share parts

If the server answers "I already have this one" to anybody, a stranger can test whether a certain file
exists. So share parts inside one account or one company only.

## In the interview

Say which data goes where, and then follow one upload that breaks halfway. "The
client sends parts straight to storage. After a lost connection it asks which
parts are there and sends the rest."
