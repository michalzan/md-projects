export const BLACKLISTED_DIR_NAMES = new Set<string>([
  "docs",
  "assets",
  "resources",
  "references",
  "sources",
  "plan",
  "session-notes",
  "build-log",
  "kicad",
  ".venv",
  "drafts",
  "output",
  "tex",
  "analysis",
  "analytics",
  "computation",
  "images",
  ".git",
  "node_modules",
]);

export function isBlacklisted(dirName: string): boolean {
  return BLACKLISTED_DIR_NAMES.has(dirName);
}
