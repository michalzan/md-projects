export type Project = {
  id: string;
  name: string;
  domain: string;
  subdomain?: string;
  path: string;
  files: string[];
  status: ProjectStatus;
};

export type ProjectStatus = {
  phase?: string;
  lastActivity: Date;
  checkboxes?: { done: number; total: number };
  nextAction?: string;
  recentBuildLog?: { date: string; preview: string };
  openIssues?: number;
};

export type SSEMessage =
  | { type: "project-updated"; project: Project }
  | { type: "project-added"; project: Project }
  | { type: "project-removed"; id: string }
  | { type: "ping" };
