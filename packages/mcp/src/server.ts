import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  discoverProjects,
  appendBuildLogEntry,
  toggleCheckbox,
  setStatus,
  addIssue,
  markProjectInactive,
  archiveDeadEnd,
  bumpVersion,
} from "@mudrovacky/core";

const TOOL_DEFS = [
  {
    name: "list_projects",
    description: "List all discovered projects with their parsed status.",
    inputSchema: {
      type: "object",
      properties: {
        filter: {
          type: "object",
          properties: {
            domain: { type: "string" },
            phase: { type: "string" },
          },
        },
      },
    },
  },
  {
    name: "get_project",
    description: "Return a single project by id.",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: { id: { type: "string" } },
    },
  },
  {
    name: "read_project_file",
    description: "Read a markdown file from the project.",
    inputSchema: {
      type: "object",
      required: ["id", "file"],
      properties: { id: { type: "string" }, file: { type: "string" } },
    },
  },
  {
    name: "append_build_log_entry",
    description: "Append a dated entry to build-log.md in the project. Creates file if missing.",
    inputSchema: {
      type: "object",
      required: ["id", "text"],
      properties: { id: { type: "string" }, text: { type: "string" }, date: { type: "string" } },
    },
  },
  {
    name: "toggle_checkbox",
    description: "Flip - [ ] <-> - [x] at a specific line of a project file.",
    inputSchema: {
      type: "object",
      required: ["id", "file", "line"],
      properties: { id: { type: "string" }, file: { type: "string" }, line: { type: "number" } },
    },
  },
  {
    name: "set_status",
    description: "Set the Status: line on the project's primary file.",
    inputSchema: {
      type: "object",
      required: ["id", "phase"],
      properties: { id: { type: "string" }, phase: { type: "string" } },
    },
  },
  {
    name: "add_issue",
    description: "Add a row to the project's issues table. Creates table if missing.",
    inputSchema: {
      type: "object",
      required: ["id", "problem"],
      properties: { id: { type: "string" }, problem: { type: "string" }, solution: { type: "string" }, file: { type: "string" } },
    },
  },
  {
    name: "mark_project_inactive",
    description: "Set Status: Inactive and append a dated line to Status history.",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: { id: { type: "string" }, reason: { type: "string" } },
    },
  },
  {
    name: "archive_dead_end",
    description: "Wrap a line range in ~~...~~ strikethrough per dead-end convention.",
    inputSchema: {
      type: "object",
      required: ["id", "file", "line_range"],
      properties: {
        id: { type: "string" },
        file: { type: "string" },
        line_range: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 },
        reason: { type: "string" },
      },
    },
  },
  {
    name: "bump_version",
    description: "Rename design-vN.md to design-v{new_version}.md.",
    inputSchema: {
      type: "object",
      required: ["id", "file", "new_version"],
      properties: { id: { type: "string" }, file: { type: "string" }, new_version: { type: "number" } },
    },
  },
];

export function buildMcpServer(notesDir: string): Server {
  const server = new Server(
    { name: "mudrovacky", version: "0.1.0" },
    { capabilities: { tools: {} } },
  );

  function findProject(id: string) {
    const p = discoverProjects(notesDir).find(x => x.id === id);
    if (!p) throw new Error(`project not found: ${id}`);
    return p;
  }

  function safeFilePath(projectPath: string, file: string): string {
    const abs = resolve(projectPath, file);
    const projectAbs = resolve(projectPath);
    if (!abs.startsWith(projectAbs + "/") && abs !== projectAbs) {
      throw new Error(`path outside project: ${file}`);
    }
    return abs;
  }

  function ok(msg: string) { return { content: [{ type: "text" as const, text: msg }] }; }

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOL_DEFS }));

  server.setRequestHandler(CallToolRequestSchema, async req => {
    const { name, arguments: args } = req.params;
    if (name === "list_projects") {
      const f = (args as { filter?: { domain?: string; phase?: string } })?.filter ?? {};
      let projects = discoverProjects(notesDir);
      if (f.domain) projects = projects.filter(p => p.domain === f.domain);
      if (f.phase) projects = projects.filter(p => p.status.phase === f.phase);
      return { content: [{ type: "text", text: JSON.stringify(projects, null, 2) }] };
    }
    if (name === "get_project") {
      const p = findProject((args as { id: string }).id);
      return { content: [{ type: "text", text: JSON.stringify(p, null, 2) }] };
    }
    if (name === "read_project_file") {
      const a = args as { id: string; file: string };
      const p = findProject(a.id);
      const path = safeFilePath(p.path, a.file);
      return { content: [{ type: "text", text: readFileSync(path, "utf8") }] };
    }
    if (name === "append_build_log_entry") {
      const a = args as { id: string; text: string; date?: string };
      const p = findProject(a.id);
      await appendBuildLogEntry({ projectPath: p.path, text: a.text, date: a.date });
      return ok(`appended to ${p.id}/build-log.md`);
    }
    if (name === "toggle_checkbox") {
      const a = args as { id: string; file: string; line: number };
      const p = findProject(a.id);
      await toggleCheckbox({ filePath: safeFilePath(p.path, a.file), line: a.line });
      return ok(`toggled ${p.id}/${a.file}:${a.line}`);
    }
    if (name === "set_status") {
      const a = args as { id: string; phase: string };
      const p = findProject(a.id);
      const readme = p.files.includes("README.md") ? "README.md" : p.files[0];
      if (!readme) throw new Error(`${p.id} has no md file to update`);
      await setStatus({ filePath: safeFilePath(p.path, readme), phase: a.phase });
      return ok(`set_status ${p.id} -> ${a.phase}`);
    }
    if (name === "add_issue") {
      const a = args as { id: string; file?: string; problem: string; solution?: string };
      const p = findProject(a.id);
      const targetFile = a.file ?? (p.files.includes("build-log.md") ? "build-log.md" : p.files.includes("README.md") ? "README.md" : p.files[0]);
      if (!targetFile) throw new Error(`${p.id} has no md file to update`);
      await addIssue({ filePath: safeFilePath(p.path, targetFile), problem: a.problem, solution: a.solution });
      return ok(`add_issue ${p.id}`);
    }
    if (name === "mark_project_inactive") {
      const a = args as { id: string; reason?: string };
      const p = findProject(a.id);
      const readme = p.files.includes("README.md") ? "README.md" : p.files[0];
      if (!readme) throw new Error(`${p.id} has no md file to update`);
      await markProjectInactive({ readmePath: safeFilePath(p.path, readme), reason: a.reason });
      return ok(`inactive: ${p.id}`);
    }
    if (name === "archive_dead_end") {
      const a = args as { id: string; file: string; line_range: [number, number]; reason?: string };
      const p = findProject(a.id);
      await archiveDeadEnd({ filePath: safeFilePath(p.path, a.file), lineRange: a.line_range, reason: a.reason });
      return ok(`archived ${p.id}/${a.file}:${a.line_range[0]}-${a.line_range[1]}`);
    }
    if (name === "bump_version") {
      const a = args as { id: string; file: string; new_version: number };
      const p = findProject(a.id);
      const newPath = await bumpVersion({ filePath: safeFilePath(p.path, a.file), newVersion: a.new_version });
      return ok(`bumped: ${newPath}`);
    }
    throw new Error(`unknown tool: ${name}`);
  });

  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const notesDir = process.env.MUDROVACKY_NOTES_DIR ?? join(homedir(), "git/michalzan/notes");
  const server = buildMcpServer(notesDir);
  await server.connect(new StdioServerTransport());
}
