import chokidar from "chokidar";
import { discoverProjects, BLACKLISTED_DIR_NAMES } from "@mudrovacky/core";
import type { Project } from "@mudrovacky/core";
import type { SSEHub } from "./sse.js";

export function startWatcher(notesDir: string, hub: SSEHub): void {
  const cache = new Map<string, Project>();
  let debounceTimer: NodeJS.Timeout | undefined;

  const reparse = () => {
    const fresh = discoverProjects(notesDir);
    const freshMap = new Map(fresh.map(p => [p.id, p]));

    for (const [id] of cache) {
      if (!freshMap.has(id)) {
        hub.broadcast({ type: "project-removed", id });
        cache.delete(id);
      }
    }
    for (const p of fresh) {
      const prev = cache.get(p.id);
      if (!prev) {
        hub.broadcast({ type: "project-added", project: p });
      } else if (JSON.stringify(prev) !== JSON.stringify(p)) {
        hub.broadcast({ type: "project-updated", project: p });
      }
      cache.set(p.id, p);
    }
  };

  reparse();

  const ignored = (path: string): boolean => {
    const parts = path.split("/");
    return parts.some(p => BLACKLISTED_DIR_NAMES.has(p));
  };

  chokidar
    .watch(notesDir, {
      ignoreInitial: true,
      ignored,
      awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 },
    })
    .on("all", () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(reparse, 200);
    });
}
