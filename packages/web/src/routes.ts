import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { serveStatic } from "@hono/node-server/serve-static";
import { discoverProjects } from "@mudrovacky/core";
import { SSEHub } from "./sse.js";

export type AppDeps = { notesDir: string; hub: SSEHub; publicDir: string };

export function buildApp(deps: AppDeps): Hono {
  const app = new Hono();

  app.get("/api/projects", c => c.json({ projects: discoverProjects(deps.notesDir) }));

  app.get("/api/sse", c => streamSSE(c, async stream => {
    const send = (msg: unknown) => stream.writeSSE({ data: JSON.stringify(msg) });
    send({ type: "ping" });
    const unsubscribe = deps.hub.subscribe(send);
    const keepalive = setInterval(() => send({ type: "ping" }), 20_000);
    await new Promise<void>(resolve => {
      c.req.raw.signal.addEventListener("abort", () => {
        clearInterval(keepalive);
        unsubscribe();
        resolve();
      });
    });
  }));

  app.get("/", serveStatic({ root: deps.publicDir, path: "index.html" }));
  app.get("/*", serveStatic({ root: deps.publicDir }));
  return app;
}
