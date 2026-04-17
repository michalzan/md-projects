import type { Project, SSEMessage } from "@mudrovacky/core";

const countEl = document.getElementById("count")!;
const syncedEl = document.getElementById("synced")!;
const appEl = document.getElementById("app")!;
const toggleBtn = document.getElementById("theme-toggle") as HTMLButtonElement;

const stored = localStorage.getItem("theme");
if (stored === "light") document.documentElement.setAttribute("data-theme", "light");
toggleBtn.addEventListener("click", () => {
  const cur = document.documentElement.getAttribute("data-theme");
  const next = cur === "light" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("theme", next);
  toggleBtn.textContent = next === "dark" ? "☾" : "☀";
});

type State = Map<string, Project>;
const state: State = new Map();

async function initialFetch(): Promise<void> {
  const res = await fetch("/api/projects");
  const data: { projects: Project[] } = await res.json();
  data.projects.forEach(p => state.set(p.id, p));
  render();
}

function render(): void {
  countEl.textContent = String(state.size);
  const projects = [...state.values()].sort((a, b) => a.id.localeCompare(b.id));

  appEl.innerHTML = "";
  const grid = document.createElement("div");
  grid.className = "grid";
  projects.forEach(p => grid.appendChild(renderCard(p)));
  appEl.appendChild(grid);
}

function renderCard(p: Project): HTMLElement {
  const card = document.createElement("article");
  card.className = `card phase-${phaseClass(p.status.phase)} domain-${domainSlug(p.domain)}`;
  card.dataset.projectId = p.id;
  const location = p.subdomain ? `${p.domain} / ${p.subdomain}` : p.domain;
  card.innerHTML = `
    <div class="domain-label">${escape(location)}</div>
    <h3>${escape(p.name)}</h3>
    ${p.status.phase ? `<div class="phase">${escape(p.status.phase)}</div>` : ""}
    ${p.status.checkboxes ? `
      <div class="progress"><div style="width:${Math.round(100 * p.status.checkboxes.done / Math.max(1, p.status.checkboxes.total))}%"></div></div>` : ""}
    ${p.status.nextAction ? `<div class="next">→ ${escape(truncate(p.status.nextAction, 60))}</div>` : ""}
    <div class="foot">
      ${p.status.openIssues ? `<span class="issues">⚠ ${p.status.openIssues}</span> · ` : ""}
      ${timeAgo(new Date(p.status.lastActivity))}
    </div>
  `;
  return card;
}

function domainSlug(domain: string): string {
  return domain.replace(/[^a-z0-9]/gi, "-").toLowerCase();
}

function phaseClass(phase?: string): string {
  if (!phase) return "concept";
  const p = phase.toLowerCase();
  if (p.includes("inactive")) return "inactive";
  if (p.includes("build")) return "build";
  if (p.includes("research")) return "research";
  return "concept";
}

function timeAgo(d: Date): string {
  const secs = Math.round((Date.now() - d.getTime()) / 1000);
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.round(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.round(secs / 3600)}h ago`;
  return `${Math.round(secs / 86400)}d ago`;
}

function truncate(s: string, n: number): string { return s.length > n ? `${s.slice(0, n - 1)}…` : s; }
function escape(s: string): string {
  return s.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]!));
}

function startSSE(): void {
  const es = new EventSource("/api/sse");
  es.onmessage = ev => {
    const msg: SSEMessage = JSON.parse(ev.data);
    syncedEl.textContent = `synced · ${new Date().toLocaleTimeString()}`;
    if (msg.type === "project-added" || msg.type === "project-updated") {
      state.set(msg.project.id, msg.project);
      render();
    } else if (msg.type === "project-removed") {
      state.delete(msg.id);
      render();
    }
  };
  es.onerror = () => { syncedEl.textContent = "reconnecting…"; };
}

initialFetch().then(startSSE);
