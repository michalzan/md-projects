import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { discoverProjects } from "@mudrovacky/core";

const notesDir = process.env.MUDROVACKY_NOTES_DIR ?? join(homedir(), "git/michalzan/notes");

const server = new Server(
  { name: "mudrovacky", version: "0.1.0" },
  { capabilities: { tools: {} } },
);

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
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOL_DEFS }));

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
  throw new Error(`unknown tool: ${name}`);
});

await server.connect(new StdioServerTransport());
