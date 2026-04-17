import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";
import { discoverProjects } from "@mudrovacky/core";

export type AppDeps = { notesDir: string };

export function buildApp(deps: AppDeps): Hono {
  const app = new Hono();
  app.get("/api/projects", c => c.json({ projects: discoverProjects(deps.notesDir) }));
  app.get("/*", serveStatic({ root: "./packages/web/public" }));
  return app;
}
