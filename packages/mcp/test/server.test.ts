import { describe, it, expect, afterEach } from "vitest";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildMcpServer } from "../src/server.js";

let cleanupFns: Array<() => void> = [];
afterEach(() => { cleanupFns.forEach(fn => fn()); cleanupFns = []; });

function makeNotes() {
  const root = mkdtempSync(join(tmpdir(), "mudrovacky-mcp-"));
  mkdirSync(join(root, "bikes/vulcan"), { recursive: true });
  writeFileSync(join(root, "bikes/vulcan/README.md"), "# Vulcan\n\nStatus: Build phase\n");
  cleanupFns.push(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

describe("mcp server smoke", () => {
  it("list_projects returns the seeded project", async () => {
    const notesDir = makeNotes();
    const server = buildMcpServer(notesDir);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "test", version: "1" }, { capabilities: {} });
    await client.connect(clientTransport);

    const result = await client.callTool({ name: "list_projects", arguments: {} });
    const content = result.content as Array<{ text: string }>;
    const text = content[0]!.text;
    const projects = JSON.parse(text);
    expect(projects).toHaveLength(1);
    expect(projects[0].id).toBe("bikes/vulcan");
    expect(projects[0].status.phase).toBe("Build phase");
  });
});
