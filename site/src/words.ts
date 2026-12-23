// The words that a lesson uses before it explains them, in the order a new
// reader needs them. /concepts/words/ lists them, and markdown/words.ts opens
// the meaning where a page first uses the word.

export interface Word {
  word: string;
  meaning: string;
  /** Other forms in the text that mean the same. */
  also?: string[];
  /** The concept page that explains it in full. */
  concept?: string;
}

export const WORDS: { title: string; words: Word[] }[] = [
  {
    title: "The parts of a service",
    words: [
      {
        word: "server",
        also: ["servers"],
        meaning: "A computer that waits for requests over the network and answers them.",
      },
      {
        word: "database",
        also: ["databases"],
        meaning: "A program that keeps data on disk, so it is still there after a restart.",
      },
      {
        word: "Postgres",
        meaning: "A widely used, free database that keeps data in tables of rows and columns.",
      },
      {
        word: "cache",
        also: ["cached", "caches"],
        meaning:
          "A copy of an answer, kept where it is quick to read, so the slow source is asked less often.",
        concept: "read-through-caching",
      },
      {
        word: "Redis",
        meaning:
          "A program that keeps data in memory. It answers much faster than a database, and can lose data when it stops. Many teams use it as a cache.",
      },
      {
        word: "load balancer",
        also: ["load balancers"],
        meaning:
          "The machine in front of many servers. It gives each request to one of them, and stops using a server that does not answer.",
      },
      {
        word: "queue",
        also: ["queues"],
        meaning:
          "A line of things that wait, such as jobs. One program adds to it, and others take from it later.",
        concept: "queues-and-retries",
      },
      {
        word: "worker",
        also: ["workers"],
        meaning:
          "A program, or the machine that runs it, that takes jobs and does them while nobody waits at a screen.",
        concept: "queues-and-retries",
      },
      {
        word: "replica",
        also: ["replicas"],
        meaning:
          "A copy of a database on another machine. It follows the changes of the main one, called the primary.",
        concept: "replication",
      },
      {
        word: "node",
        also: ["nodes"],
        meaning:
          "One machine in a group that does a job together. In a tree of data, it is one point of the tree.",
      },
      {
        word: "CDN",
        meaning:
          "A company's servers in many cities that keep copies of your files, so each visitor gets them from nearby.",
      },
      {
        word: "region",
        also: ["regions"],
        meaning:
          "A part of the world where a cloud company has its machines, such as Virginia or Tokyo.",
        concept: "replication",
      },
      {
        word: "thread",
        also: ["threads"],
        meaning:
          "One line of work inside a program. A program with several threads does several things at once, one on each core.",
      },
      {
        word: "process",
        also: ["processes"],
        meaning: "One running copy of a program, with memory of its own.",
      },
      {
        word: "core",
        also: ["cores"],
        meaning:
          "One of the parts of a processor that do the work. A machine with 8 cores can do 8 things at the same moment.",
        concept: "capacity-arithmetic",
      },
      {
        word: "object storage",
        meaning:
          "A service that keeps files of any size under a name, such as Amazon S3. It is cheaper than a database and does not search inside the files.",
        concept: "large-files",
      },
      {
        word: "key-value store",
        also: ["key-value stores"],
        meaning:
          "A database that finds a value by its exact name, the key. It is quick, and it can answer few other questions.",
      },
    ],
  },
  {
    title: "Asking and answering",
    words: [
      {
        word: "API",
        meaning:
          "The list of requests that a service accepts from other programs, and what it answers to each.",
        concept: "resource-apis",
      },
      {
        word: "GET",
        meaning:
          "The kind of web request that reads something. POST is the kind that makes something new.",
        concept: "resource-apis",
      },
      {
        word: "POST",
        meaning:
          "The kind of web request that makes something new. GET is the kind that only reads.",
        concept: "resource-apis",
      },
      {
        word: "pub/sub",
        meaning:
          "Short for publish and subscribe. One program sends a message to a named channel, and every program that listens there gets it.",
        concept: "live-delivery",
      },
      {
        word: "redirect",
        also: ["redirects"],
        meaning:
          "An answer that sends the browser on to another address. The visitor sees only the last page.",
      },
      {
        word: "status code",
        also: ["status codes"],
        meaning:
          "A number at the start of each web answer. 200s mean it worked, 300s look elsewhere, 400s the request is wrong, 500s the server failed.",
        concept: "resource-apis",
      },
      {
        word: "session",
        meaning:
          "What a service remembers between requests, about one visitor who signed in or one open window.",
      },
      {
        word: "connection",
        also: ["connections"],
        meaning:
          "An open line between two programs, such as an app and a server, or a server and its database. Each side can hold only so many.",
      },
      {
        word: "connection pool",
        also: ["connection pools"],
        meaning:
          "Connections to a database that a server keeps open and lends to one request after another, because opening a new one is slow.",
        concept: "capacity-arithmetic",
      },
      {
        word: "server-sent events",
        meaning:
          "One web answer that stays open, so the server can send news at any moment. Only the server speaks.",
        concept: "live-delivery",
      },
      {
        word: "webhook",
        also: ["webhooks"],
        meaning:
          "A request that another company sends to your server when something happens there, such as a card payment.",
        concept: "idempotent-payments",
      },
      {
        word: "ETag",
        meaning:
          "A short name for one version of a page. A client sends it back to ask whether the page has changed.",
      },
      {
        word: "DNS",
        meaning: "The system that turns a name such as example.com into the address of a machine.",
      },
      {
        word: "WebSocket",
        also: ["WebSockets"],
        meaning:
          "A connection between an app and a server that stays open, so either side can send at any moment.",
        concept: "live-delivery",
      },
      {
        word: "timeout",
        also: ["time out"],
        meaning: "How long a program waits for an answer before it gives up.",
        concept: "dependency-failure",
      },
    ],
  },
  {
    title: "How well it works",
    words: [
      {
        word: "functional requirements",
        meaning: "What people can do with the service.",
      },
      {
        word: "non-functional requirements",
        meaning:
          "How well the service must do it: how fast, for how many, and what may never go wrong.",
      },
      {
        word: "p99",
        meaning:
          "The time that 99 of 100 requests stay under. It shows how bad the slow ones are, which an average hides.",
      },
      {
        word: "percentile",
        also: ["percentiles"],
        meaning:
          "The value that a given share of the readings stay under. Half of them stay under the 50th percentile, and 99 of 100 under the 99th.",
      },
      {
        word: "scale",
        meaning: "How much there is of everything: people, requests a second and stored data.",
      },
      {
        word: "median",
        meaning: "The value in the middle. Half of the requests are quicker, and half are slower.",
      },
      {
        word: "round trip",
        also: ["round trips"],
        meaning: "The time for a message to get there and for the answer to come back.",
      },
      {
        word: "dependency",
        also: ["dependencies"],
        meaning: "Another program that yours needs, such as its database.",
        concept: "dependency-failure",
      },
      {
        word: "circuit breaker",
        also: ["circuit breakers"],
        meaning:
          "A switch in a program. After many failed calls to another program, it stops calling for a while, so nobody waits for an answer that will not come.",
        concept: "dependency-failure",
      },
      {
        word: "load test",
        also: ["load tests"],
        meaning: "Sending a service as many requests as a busy day would, to see what breaks.",
      },
    ],
  },
  {
    title: "Storing data",
    words: [
      {
        word: "index",
        also: ["indexes"],
        meaning:
          "A sorted list that a database keeps beside a table, so it finds a row without reading them all.",
      },
      {
        word: "primary key",
        meaning: "The column that finds one row of a table. No two rows may share its value.",
      },
      {
        word: "unique constraint",
        also: ["unique constraints"],
        meaning:
          "A rule in the database: two rows can never have the same value there. The second one is refused.",
      },
      {
        word: "transaction",
        also: ["transactions"],
        meaning: "Several changes to a database that all happen, or none of them does.",
      },
      {
        word: "commit",
        also: ["commits", "committed"],
        meaning:
          "The moment when a database has stored a change for good. Before it, the change can still be undone.",
      },
      {
        word: "deadlock",
        also: ["deadlocks"],
        meaning:
          "Two programs each hold what the other one waits for, so neither can go on. A database ends it by stopping one of them.",
      },
      {
        word: "rolls back",
        also: ["roll back", "rolled back", "rollback"],
        meaning: "Undoes every change of a transaction, as if it never began.",
      },
      {
        word: "snapshot",
        also: ["snapshots"],
        meaning: "A full copy of the data as it was at one moment.",
      },
      {
        word: "atomic",
        meaning: "Done in one step that nobody can interrupt or see half finished.",
        concept: "atomic-check-and-set",
      },
      {
        word: "lock",
        also: ["locks"],
        meaning: "A sign that says “in use”. Others who want the same thing wait until it is gone.",
      },
      {
        word: "hash",
        meaning:
          "A number or a short text worked out from any data. The same data always gives the same hash, and similar data gives very different ones.",
      },
      {
        word: "sorted set",
        also: ["sorted sets"],
        meaning:
          "A list in Redis where each name has a score. Redis keeps it in the order of the scores, so the top ten are quick to read.",
      },
      {
        word: "shard",
        also: ["shards", "sharding"],
        meaning: "One part of data that is too big for a single database.",
        concept: "sharding",
      },
      {
        word: "sequence",
        meaning:
          "Numbers given out in order, 1, 2, 3. A database can keep such a counter and give out the next number each time it is asked.",
        concept: "unique-ids",
      },
    ],
  },
  {
    title: "Caches and promises that end",
    words: [
      {
        word: "cache hit",
        also: ["hit rate"],
        meaning:
          "The cache has the answer. When it does not, that is a miss, and the slow source is asked. The hit rate is the share of requests that hit.",
        concept: "read-through-caching",
      },
      {
        word: "on a miss",
        meaning: "When the cache does not have the answer, so the slow source is asked.",
        concept: "read-through-caching",
      },
      {
        word: "time to live",
        also: ["TTL"],
        meaning: "How long a copy is kept before it is thrown away. Also written TTL.",
        concept: "read-through-caching",
      },
      {
        word: "stale",
        meaning: "Out of date: the copy is kept, but the original has changed since.",
        concept: "read-through-caching",
      },
      {
        word: "lease",
        also: ["leases", "leased"],
        meaning:
          "Something lent for a limited time, to one program at a time. Another may take it when it is given back, or when the time ends.",
      },
      {
        word: "base62",
        meaning:
          "A way to write a number with 62 signs, 0 to 9, a to z and A to Z, so it gets short.",
        concept: "unique-ids",
      },
      {
        word: "idempotent",
        also: ["idempotency key"],
        meaning:
          "Safe to repeat: asking twice has the same effect as asking once. An idempotency key is a name for one request, so the server sees the repeat.",
        concept: "idempotent-payments",
      },
    ],
  },
];

export const wordId = (word: string) => word.toLowerCase().replace(/\W+/g, "-");

const forms = new Map(
  WORDS.flatMap(({ words }) =>
    words.flatMap((entry) =>
      [entry.word, ...(entry.also ?? [])].map((form) => [form.toLowerCase(), entry] as const),
    ),
  ),
);

export const findWord = (text: string): Word | undefined => forms.get(text.trim().toLowerCase());

/** Every form, the longest first, so "cache hit" wins over "cache". */
export const FORMS = [...forms.keys()].sort((a, b) => b.length - a.length);
