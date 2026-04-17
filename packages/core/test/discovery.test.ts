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

describe("discoverProjects — sub-domain", () => {
  it("recurses through sub-domain when intermediate dir has sibling projects", () => {
    const { root, cleanup } = makeTmpNotes({
      "physics/qs/boundary/drafts/thesis.md": "# Thesis",
      "physics/qs/resolution/paper.md": "# Paper",
      "physics/qs/README.md": "# qs shared",
      "physics/qs/thermal/plan.md": "# Plan",
    });
    cleanupFns.push(cleanup);

    const projects = discoverProjects(root).map(p => p.id).sort();

    expect(projects).toEqual([
      "physics/qs/boundary",
      "physics/qs/resolution",
      "physics/qs/thermal",
    ]);
  });

  it("records subdomain on projects nested under a sub-domain", () => {
    const { root, cleanup } = makeTmpNotes({
      "guitar/pedals/fuzz/design.md": "# fuzz",
      "guitar/pedals/violin/design.md": "# violin",
      "guitar/pedals/branding.md": "# shared",
    });
    cleanupFns.push(cleanup);

    const projects = discoverProjects(root);
    for (const p of projects) {
      expect(p.domain).toBe("guitar");
      expect(p.subdomain).toBe("pedals");
    }
  });
});

describe("discoverProjects — .mudrovackyignore", () => {
  it("excludes paths matching ignore globs", () => {
    const { root, cleanup } = makeTmpNotes({
      ".mudrovackyignore": "wargaming/**\n",
      "bikes/vulcan/tech-spec.md": "#",
      "wargaming/trench/army.md": "#",
      "wargaming/wh40k/list.md": "#",
    });
    cleanupFns.push(cleanup);

    const ids = discoverProjects(root).map(p => p.id);
    expect(ids).toEqual(["bikes/vulcan"]);
  });
});

describe("discoverProjects — end-to-end real-ish structure", () => {
  it("produces the 16 projects matching the spec", () => {
    const { root, cleanup } = makeTmpNotes({
      "assistant/PERSONA.md": "#", "assistant/PROJECT.md": "#",
      "assistant/plan/DAY_ZERO.md": "#",
      "bikes/README.md": "#", "bikes/docs/brand.md": "#",
      "bikes/vulcan-bobber-project/tech-spec.md": "#",
      "digital-content/recommendation-engine/plan.md": "#",
      "gamedev/power-cycle/01_CONCEPT.md": "#",
      "guitar/marshall-rebuild/build-log.md": "#",
      "guitar/pedals/branding.md": "#",
      "guitar/pedals/dirty-violin-pedal/design.md": "#",
      "guitar/pedals/fuzz-pedal/design.md": "#",
      "guitar/pedals/white-voicing-pedal/design.md": "#",
      "heat-pump/setup.md": "#", "heat-pump/resources/README.md": "#",
      "physics/quantum-synthesis/README.md": "#",
      "physics/quantum-synthesis/boundary-of-time/drafts/thesis.md": "#",
      "physics/quantum-synthesis/resolution-theorem/paper.md": "#",
      "physics/quantum-synthesis/spectral-edge-anomaly/results.md": "#",
      "physics/quantum-synthesis/thermal-time/plan.md": "#",
      "talks/plan.md": "#",
      "wargaming/trench-crusade/army.md": "#",
      "wargaming/wh40k/list.md": "#",
    });
    cleanupFns.push(cleanup);

    const ids = discoverProjects(root).map(p => p.id).sort();

    expect(ids).toEqual([
      "assistant/assistant",
      "bikes/vulcan-bobber-project",
      "digital-content/recommendation-engine",
      "gamedev/power-cycle",
      "guitar/marshall-rebuild",
      "guitar/pedals/dirty-violin-pedal",
      "guitar/pedals/fuzz-pedal",
      "guitar/pedals/white-voicing-pedal",
      "heat-pump/heat-pump",
      "physics/quantum-synthesis/boundary-of-time",
      "physics/quantum-synthesis/resolution-theorem",
      "physics/quantum-synthesis/spectral-edge-anomaly",
      "physics/quantum-synthesis/thermal-time",
      "talks/talks",
      "wargaming/trench-crusade",
      "wargaming/wh40k",
    ]);
  });
});

describe("discoverProjects — includes parsed status", () => {
  it("populates status fields on every discovered project", () => {
    const { root, cleanup } = makeTmpNotes({
      "p/README.md": "Status: Build phase\n\n- [x] a\n- [ ] b\n",
    });
    cleanupFns.push(cleanup);
    const [proj] = discoverProjects(root);
    expect(proj!.status.phase).toBe("Build phase");
    expect(proj!.status.checkboxes).toEqual({ done: 1, total: 2 });
  });
});
