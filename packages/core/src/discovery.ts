import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { Project } from "./types.js";
import { isBlacklisted } from "./blacklist.js";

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
  return {
    id: rel,
    name,
    domain,
    subdomain,
    path: projectPath,
    files: mdFilesIn(projectPath),
    status: { lastActivity: statSync(projectPath).mtime },
  };
}

function walk(root: string, path: string, domain: string, subdomain: string | undefined, out: Project[]): void {
  const subProjectDirs = nonBlacklistSubdirsWithMd(path);
  if (subProjectDirs.length === 0) {
    // leaf project
    if (dirHasMdRecursive(path)) out.push(makeProject(root, path, domain, subdomain));
    return;
  }
  // container — recurse
  for (const sub of subProjectDirs) {
    const childPath = join(path, sub);
    const childSubdomain = subdomain ?? (path === join(root, domain) ? undefined : relative(join(root, domain), path));
    const subSubdomains = nonBlacklistSubdirsWithMd(childPath);
    if (subSubdomains.length === 0) {
      out.push(makeProject(root, childPath, domain, childSubdomain));
    } else {
      const nextSubdomain = childSubdomain ? `${childSubdomain}/${sub}` : sub;
      for (const leaf of subSubdomains) {
        walk(root, join(childPath, leaf), domain, nextSubdomain, out);
      }
    }
  }
}

export function discoverProjects(root: string): Project[] {
  const out: Project[] = [];
  for (const entry of listDir(root)) {
    if (!entry.isDir || isBlacklisted(entry.name)) continue;
    const domainPath = join(root, entry.name);
    const subs = nonBlacklistSubdirsWithMd(domainPath);
    if (subs.length === 0) {
      // domain-as-project (e.g. heat-pump)
      if (dirHasMdRecursive(domainPath)) {
        out.push({
          ...makeProject(root, domainPath, entry.name),
          id: `${entry.name}/${entry.name}`,
        });
      }
    } else {
      walk(root, domainPath, entry.name, undefined, out);
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
