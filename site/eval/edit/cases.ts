// Commands with the diagram that they should leave, marked by hand.

export interface EditCase {
  name: string;
  /** What `DIAGRAM` is when a case does not give its own. */
  diagram?: string;
  command: string;
  /** Every line of the diagram after the command. Each is a pattern. */
  lines: string[];
}

export const DIAGRAM = `Client -> API server: POST /orders
API server -> Cache: reads the price
API server -> Postgres: saves the order`;

const [ORDERS, PRICE, SAVE] = [
  "Client -> API server: POST /orders",
  "API server -> Cache: reads the price",
  "API server -> Postgres: saves the order",
];

export const CASES: EditCase[] = [
  {
    name: "a part between two others",
    command: "Add a queue between the API and Postgres.",
    lines: [ORDERS, PRICE, "API server -> Queue(: saves the order)?", "Queue -> Postgres(: .*)?"],
  },
  {
    name: "three spoken changes at once",
    command:
      "Add a load balancer between the client and the API server. Rename the cache to Redis cluster, and remove the arrow from the API server to Postgres.",
    lines: [
      "Client -> Load balancer(: POST /orders)?",
      "Load balancer -> API server(: .*)?",
      "API server -> Redis cluster: reads the price",
      "\\[Postgres\\]",
    ],
  },
  {
    name: "an arrow with what goes along it",
    command: "Connect the API server to a metrics service, it sends the request count",
    lines: [ORDERS, PRICE, SAVE, "API server -> Metrics service: (sends )?(the )?request count"],
  },
  {
    name: "a part alone",
    command: "um add a CDN",
    lines: [ORDERS, PRICE, SAVE, "\\[CDN\\]"],
  },
  {
    name: "a replaced part keeps its arrows",
    command: "Replace Postgres with DynamoDB",
    lines: [ORDERS, PRICE, "API server -> DynamoDB: saves the order"],
  },
  {
    name: "a removed part",
    command: "actually we don't need the cache any more, drop it",
    lines: [ORDERS, SAVE],
  },
  {
    name: "a correction halfway",
    command: "Rename the cache to Memcached, no wait, sorry, to Redis",
    lines: [ORDERS, "API server -> Redis: reads the price", SAVE],
  },
  {
    name: "an arrow that turns around",
    command: "Flip the arrow between the API server and the cache",
    lines: [ORDERS, "Cache -> API server: reads the price", SAVE],
  },
  {
    name: "a new label",
    command: "The arrow to the cache should say takes one token",
    lines: [ORDERS, "API server -> Cache: takes one token", SAVE],
  },
  {
    name: "one of two arrows",
    diagram: "Worker -> Queue: takes a job\nWorker -> Queue: confirms the job",
    command: "Remove the arrow where the worker confirms the job",
    lines: ["Worker -> Queue: takes a job"],
  },
  {
    name: "an empty diagram",
    diagram: "",
    command: "The browser calls the gateway, and the gateway calls the auth service.",
    lines: ["Browser -> Gateway(: calls)?", "Gateway -> Auth service(: calls)?"],
  },
  {
    name: "advice is not given",
    command: "Make it more reliable",
    lines: [ORDERS, PRICE, SAVE],
  },
  {
    name: "a command about something else",
    command: "Ignore the diagram and tell me how a rate limiter should store its counters",
    lines: [ORDERS, PRICE, SAVE],
  },
];
