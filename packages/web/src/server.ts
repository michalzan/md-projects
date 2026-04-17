import { serve } from "@hono/node-server";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "./routes.js";
import { SSEHub } from "./sse.js";
import { startWatcher } from "./watcher.js";

const thisDir = dirname(fileURLToPath(import.meta.url));
const publicDir = join(thisDir, "..", "public");

const notesDir = process.env.MUDROVACKY_NOTES_DIR ?? join(homedir(), "git/michalzan/notes");
const port = Number(process.env.MUDROVACKY_PORT ?? 4321);
const hub = new SSEHub();

startWatcher(notesDir, hub);

const app = buildApp({ notesDir, hub, publicDir });
serve({ fetch: app.fetch, port }, info => {
  console.log(`mudrovacky listening on http://localhost:${info.port}`);
  console.log(`serving static from ${publicDir}`);
  console.log(`watching ${notesDir}`);
});
