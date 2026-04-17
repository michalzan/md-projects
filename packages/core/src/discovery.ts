import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import type { Project } from "./types.js";
import { isBlacklisted } from "./blacklist.js";
import { parseProjectStatus } from "./parser.js";

type DirEntry = { name: string; isDir: boolean };

function listDir(path: string): DirEntry[] {
  return readdirSync(path, { withFileTypes: true })
    .filter(e => !e.name.startsWith(".") || e.name === ".mudrovackyignore")
    .map(e => ({ name: e.name, isDir: e.isDirectory() }));
}

function mdFilesIn(path: string): string[] {
  return listDir(path).filter(e => !e.isDir && e.name.endsWith(".md")).map(e => e.name);
}

function nonBlacklistSubdirsWithMd(path: string): string[] {
  const out: string[] = [];
  for (const e of listDir(path)) {
    if (!e.isDir || isBlacklisted(e.name)) continue;
    if (dirHasMdRecursive(join(path, e.name))) out.push(e.name);
  }
  return out;
}

function dirHasMdRecursive(path: string): boolean {
  const entries = listDir(path);
  if (entries.some(e => !e.isDir && e.name.endsWith(".md"))) return true;
  for (const e of entries) {
    if (e.isDir && dirHasMdRecursive(join(path, e.name))) return true;
  }
  return false;
}

function makeProject(root: string, projectPath: string, domain: string, subdomain?: string): Project {
  const rel = relative(root, projectPath);
  const name = rel.split("/").pop()!;
  const files = mdFilesIn(projectPath);
  return {
    id: rel,
    name,
    domain,
    subdomain,
    path: projectPath,
    files,
    status: parseProjectStatus(projectPath, files),
  };
}

function globToRegex(glob: string): RegExp {
  const re = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "§§")
    .replace(/\*/g, "[^/]*")
    .replace(/§§/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${re}$`);
}

function loadIgnore(root: string): (relPath: string) => boolean {
  const path = join(root, ".mudrovackyignore");
  if (!existsSync(path)) return () => false;
  const patterns = readFileSync(path, "utf8")
    .split("\n")
    .map(l => l.trim())
    .filter(l => l && !l.startsWith("#"));
  const regexes = patterns.map(globToRegex);
  return (relPath: string) => regexes.some(re => re.test(relPath));
}

function walk(root: string, path: string, domain: string, subdomain: string | undefined, out: Project[], ignore: (r: string) => boolean): void {
  const subProjectDirs = nonBlacklistSubdirsWithMd(path).filter(s => {
    const rel = relative(root, join(path, s));
    return !ignore(rel) && !ignore(`${rel}/**`);
  });
  if (subProjectDirs.length === 0) {
    // leaf project
    if (dirHasMdRecursive(path)) out.push(makeProject(root, path, domain, subdomain));
    return;
  }
  // container — recurse
  for (const sub of subProjectDirs) {
    const childPath = join(path, sub);
    const childSubdomain = subdomain ?? (path === join(root, domain) ? undefined : relative(join(root, domain), path));
    const subSubdomains = nonBlacklistSubdirsWithMd(childPath).filter(s => {
      const rel = relative(root, join(childPath, s));
      return !ignore(rel) && !ignore(`${rel}/**`);
    });
    if (subSubdomains.length === 0) {
      out.push(makeProject(root, childPath, domain, childSubdomain));
    } else {
      const nextSubdomain = childSubdomain ? `${childSubdomain}/${sub}` : sub;
      for (const leaf of subSubdomains) {
        walk(root, join(childPath, leaf), domain, nextSubdomain, out, ignore);
      }
    }
  }
}

export function discoverProjects(root: string): Project[] {
  const ignore = loadIgnore(root);
  const out: Project[] = [];
  for (const entry of listDir(root)) {
    if (!entry.isDir || isBlacklisted(entry.name)) continue;
    if (ignore(entry.name) || ignore(`${entry.name}/**`)) continue;
    const domainPath = join(root, entry.name);
    const subs = nonBlacklistSubdirsWithMd(domainPath).filter(s => !ignore(`${entry.name}/${s}`) && !ignore(`${entry.name}/${s}/**`));
    if (subs.length === 0) {
      // domain-as-project (e.g. heat-pump)
      if (dirHasMdRecursive(domainPath)) {
        out.push({
          ...makeProject(root, domainPath, entry.name),
          id: `${entry.name}/${entry.name}`,
        });
      }
    } else {
      walk(root, domainPath, entry.name, undefined, out, ignore);
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
