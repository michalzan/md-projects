import { serve } from "@hono/node-server";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildApp } from "./routes.js";
import { SSEHub } from "./sse.js";
import { startWatcher } from "./watcher.js";

const notesDir = process.env.MUDROVACKY_NOTES_DIR ?? join(homedir(), "git/michalzan/notes");
const port = Number(process.env.MUDROVACKY_PORT ?? 4321);
const hub = new SSEHub();

startWatcher(notesDir, hub);

const app = buildApp({ notesDir, hub });
serve({ fetch: app.fetch, port }, info => {
  console.log(`mudrovacky listening on http://localhost:${info.port}`);
});
