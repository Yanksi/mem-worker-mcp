import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";

export type RecordedRequest = {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
};

export type MockReply = {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  destroySocket?: boolean;
};

export class MockHttpServer {
  readonly requests: RecordedRequest[] = [];
  private server: Server | undefined;

  constructor(private readonly replies: MockReply[]) {}

  async start(): Promise<string> {
    this.server = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      this.requests.push({
        method: request.method ?? "",
        url: request.url ?? "",
        headers: request.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });

      const reply = this.replies.shift() ?? {
        status: 500,
        body: { error: "No mock reply configured" },
      };
      if (reply.destroySocket === true) {
        request.socket.destroy();
        return;
      }

      const body =
        typeof reply.body === "string"
          ? reply.body
          : JSON.stringify(reply.body ?? {});
      response.writeHead(reply.status ?? 200, {
        "content-type": "application/json",
        ...reply.headers,
      });
      response.end(body);
    });
    this.server.listen(0, "127.0.0.1");
    await once(this.server, "listening");
    const address = this.server.address();
    if (address === null || typeof address === "string") {
      throw new Error("mock server did not bind a TCP port");
    }
    return `http://127.0.0.1:${address.port}`;
  }

  async close(): Promise<void> {
    if (this.server === undefined) {
      return;
    }
    this.server.close();
    await once(this.server, "close");
  }
}
