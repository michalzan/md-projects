import { serve } from "@hono/node-server";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildApp } from "./routes.js";

const notesDir = process.env.MUDROVACKY_NOTES_DIR ?? join(homedir(), "git/michalzan/notes");
const port = Number(process.env.MUDROVACKY_PORT ?? 4321);

const app = buildApp({ notesDir });
serve({ fetch: app.fetch, port }, info => {
  console.log(`mudrovacky listening on http://localhost:${info.port}`);
  console.log(`watching ${notesDir}`);
});
