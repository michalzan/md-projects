import { describe, it, expect, afterEach } from "vitest";
import { discoverProjects } from "../src/discovery.js";
import { makeTmpNotes } from "./fixtures.js";

let cleanupFns: Array<() => void> = [];
afterEach(() => { cleanupFns.forEach(fn => fn()); cleanupFns = []; });

describe("discoverProjects — flat project", () => {
  it("finds a single project directly under a domain", () => {
    const { root, cleanup } = makeTmpNotes({
      "bikes/vulcan/tech-spec.md": "# Tech spec",
    });
    cleanupFns.push(cleanup);

    const projects = discoverProjects(root);

    expect(projects).toHaveLength(1);
    expect(projects[0]).toMatchObject({
      id: "bikes/vulcan",
      name: "vulcan",
      domain: "bikes",
      subdomain: undefined,
    });
    expect(projects[0]!.files).toEqual(["tech-spec.md"]);
  });
});

describe("discoverProjects — domain-as-project", () => {
  it("treats a domain with only .md at top-level as its own project", () => {
    const { root, cleanup } = makeTmpNotes({
      "heat-pump/setup.md": "# Setup",
      "heat-pump/resources/README.md": "# resources",
    });
    cleanupFns.push(cleanup);

    const projects = discoverProjects(root);

    expect(projects).toHaveLength(1);
    expect(projects[0]!.id).toBe("heat-pump/heat-pump");
    expect(projects[0]!.domain).toBe("heat-pump");
    expect(projects[0]!.name).toBe("heat-pump");
    expect(projects[0]!.files).toContain("setup.md");
  });
});
