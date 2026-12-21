import type { Server, ServerWebSocket, WebSocketHandler } from "bun";
import { Connection } from "./connection";
import type { DocumentStore } from "./store";
import { Documents } from "./documents";
import type { LiveDocument } from "./live-document";
import { Closed, parseMessage, type ToServer } from "./messages";

export interface ServerOptions {
  port: number;
  store: DocumentStore;
  tickMs: number;
  snapshotEvery: number;
}

interface SocketData {
  documentId: number;
  /** Set by the first message, which has to be a join. */
  connection: Connection | null;
  document: LiveDocument | null;
  closed: boolean;
}

const LONGEST_MESSAGE = 4_000_000;
/** What may wait for a slow connection before it is closed. */
const MOST_UNSENT = 1_000_000;
const SILENT_S = 30;

/** Serves documents over HTTP, and their live edits over WebSockets. */
export function serve({ port, store, tickMs, snapshotEvery }: ServerOptions) {
  const documents = new Documents({
    store,
    tickMs,
    snapshotEvery,
    publish: (id, message) =>
      void server.publish(topicOf(id), JSON.stringify(message)),
  });

  const server: Server<SocketData> = Bun.serve({
    port,
    hostname: "0.0.0.0",
    routes: {
      "/docs": {
        POST: async (request) => {
          const text = await request.text();
          if (!text.isWellFormed() || text.includes("\0"))
            return new Response(null, { status: 400 });
          return Response.json(
            { id: await store.create(text) },
            { status: 201 },
          );
        },
      },
      "/docs/:id": async ({ params }) => {
        const document = await store.read(Number(params.id) || 0);
        return document
          ? Response.json(document)
          : new Response(null, { status: 404 });
      },
      "/docs/:id/close": {
        POST: async (request) => {
          await documents.close(Number(request.params.id) || 0);
          return new Response(null, { status: 204 });
        },
      },
      "/docs/:id/live": (request, server) => {
        const documentId = Number(request.params.id) || 0;
        const data = {
          documentId,
          connection: null,
          document: null,
          closed: false,
        };
        if (server.upgrade(request, { data })) return;
        return new Response(null, { status: 426 });
      },
    },
    fetch: () => new Response(null, { status: 404 }),
    error: () => new Response(null, { status: 503 }),
    websocket: sockets(documents),
  });
  return server;
}

function sockets(documents: Documents): WebSocketHandler<SocketData> {
  return {
    maxPayloadLength: LONGEST_MESSAGE,
    backpressureLimit: MOST_UNSENT,
    closeOnBackpressureLimit: true,
    // Bun pings before this, and a connection that does not answer is closed.
    idleTimeout: SILENT_S,

    message(socket, data) {
      const { connection, document } = socket.data;
      const message = typeof data === "string" ? parseMessage(data) : null;
      if (!message || "join" in message === (connection !== null))
        return socket.close(Closed.invalid);

      if ("join" in message) void join(documents, socket, message.join);
      // What is still on its way when the server closes a connection is dropped.
      else if (!connection!.live) return;
      else if ("edit" in message) document!.edit(connection!, message.edit);
      else document!.moveCursor(connection!, message.cursor);
    },

    drain: ({ data }) => data.connection?.onDrain(),

    close({ data }) {
      data.closed = true;
      data.connection?.onDrain();
      if (data.connection) data.document?.leave(data.connection);
    },
  };
}

async function join(
  documents: Documents,
  socket: ServerWebSocket<SocketData>,
  { session, name, from }: Extract<ToServer, { join: unknown }>["join"],
) {
  const { data } = socket;
  const topic = topicOf(data.documentId);
  const connection = new Connection(socket, topic, session, name);
  data.connection = connection;
  try {
    data.document = await documents.find(data.documentId);
    if (!data.document) return socket.close(Closed.unknownDocument);
    const joined = data.document.join(connection, from);
    if (data.closed) data.document.leave(connection);
    await joined;
  } catch (error) {
    console.error("A document did not open:", error);
    connection.close(Closed.again);
  }
}

function topicOf(id: number): string {
  return String(id);
}
