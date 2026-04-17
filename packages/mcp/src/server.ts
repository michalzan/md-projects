import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { homedir } from "node:os";
import { join } from "node:path";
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
];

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
  throw new Error(`unknown tool: ${name}`);
});

await server.connect(new StdioServerTransport());
