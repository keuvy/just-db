import type { Workspace } from "../app/state";
import type { Operations } from "../app/operations";
import { databasePicker } from "../components/database-picker";
import { bytes, emptyState, escape, icon, notice } from "../components/html";
import { operationResult } from "../components/shell";
import { exportView } from "./export";
import { restoreView } from "./restore";

export function workspaceView(state: Workspace, operations: Operations): string {
  if (state.mode === "export" && !state.profile) {
    if (state.profileLoading) return '<div class="workspace-loading"><span class="spinner"></span><p>Loading profile...</p></div>';
    if (state.profileError) return `${notice({ kind: "error", text: state.profileError })}<button data-action="retry-profile">Retry profile</button>`;
    return `<div class="welcome"><span class="eyebrow">Your database workspace</span>${emptyState(state.profiles.data.length ? "Choose a profile to get started" : "Your next dump starts here", state.profiles.data.length ? "Select a profile from the sidebar, then choose a database to export or restore." : "Add a PostgreSQL or MySQL profile to export a database or restore a dump.", `<button class="primary" data-action="new-profile">${icon("plus")} ${state.profiles.data.length ? "Add profile" : "Add your first profile"}</button>`)}</div><div class="welcome-capabilities"><div>${icon("export")}<strong>Export a database</strong><p>Create custom PostgreSQL archives or plain SQL dumps.</p></div><div>${icon("restore")}<strong>Restore with context</strong><p>Review the source, host, and target database before restoring.</p></div></div>${state.profiles.error ? notice({ kind: "error", text: state.profiles.error }) : ""}`;
  }
  return `<div class="workbench">${state.session?.test ? notice(state.session.test) : ""}<div class="operation-tabs" role="tablist" aria-label="Database operation"><button id="tab-export" role="tab" aria-selected="${state.mode === "export"}" aria-controls="operation-panel" tabindex="${state.mode === "export" ? 0 : -1}" data-action="operation-mode" data-mode="export">${icon("export")} Export</button><button id="tab-restore" role="tab" aria-selected="${state.mode === "restore"}" aria-controls="operation-panel" tabindex="${state.mode === "restore" ? 0 : -1}" data-action="operation-mode" data-mode="restore">${icon("restore")} Restore</button></div><div id="operation-panel" class="operation-layout" role="tabpanel" aria-labelledby="tab-${state.mode}"><div class="operation-main">${state.mode === "export" ? `${databasePicker(state)}<div id="export-content" class="operation-content">${exportView(state, operations)}</div>` : `<div id="restore-content" class="operation-content">${restoreView(state, operations)}</div>`}</div>${operationAside(state, operations)}</div></div>`;
}

// Wide screens show this beside the form; narrow screens stack it below.
function operationAside(state: Workspace, operations: Operations): string {
  const exporting = state.mode === "export";
  const result = operations.records.find(record => record.kind === state.mode && (!exporting || record.profileName === state.profile?.name));
  const storage = state.health.data?.backupsDir || state.defaults?.backupsDir;
  const title = exporting ? "Latest export" : "Latest restore";
  const latest = result
    ? `<section class="aside-section"><h3 class="eyebrow">${title}</h3><div class="latest-result" aria-live="polite">${operationResult(result, state.api.runtimeMode() === "desktop")}</div></section>`
    : `<section class="aside-section aside-empty"><h3 class="eyebrow">${title}</h3><p>${exporting ? "Dumps you create in this session appear here." : "Restores you run in this session appear here."}</p></section>`;
  const note = exporting ? `<div class="storage-note">${icon("folder")}<div><strong>Saved in your dump library</strong><p>${state.api.runtimeMode() === "desktop" ? "Then choose where to save a copy on your computer." : "Then downloaded to your computer. The original stays on the server."}</p>${storage ? `<code title="${escape(storage)}">${escape(storage)}</code>` : ""}</div></div>` : "";
  const plan = exporting ? "" : `<section class="aside-section aside-wide"><h3 class="eyebrow">Restore plan</h3><div id="restore-plan">${restorePlan(state)}</div></section>`;
  return `<aside class="operation-aside" aria-label="${exporting ? "Export details" : "Restore details"}">${plan}${latest}${recentDumps(state)}${note}</aside>`;
}

// What the restore will do so far, kept beside every step.
export function restorePlan(state: Workspace): string {
  const value = (text: string, mono = false) => text ? `<dd class="${mono ? "mono" : ""}">${escape(text)}</dd>` : '<dd class="muted">Not chosen</dd>';
  const target = state.profile ? `${state.profile.connection.host}:${state.profile.connection.port}` : "";
  const options = state.profile ? [state.createDatabase ? "Create database" : "", !state.createDatabase && state.dropExisting ? "Drop existing objects" : "", state.disableForeignKeys ? "Foreign key checks off" : ""].filter(Boolean).join(" · ") || "None" : "";
  return `<dl class="plan-list"><dt>Source</dt>${value(state.source?.name || "", true)}<dt>Profile</dt>${value(state.profile?.name || "")}<dt>Host</dt>${value(target, true)}<dt>Database</dt>${state.restoreDatabase ? `<dd class="mono target-database">${escape(state.restoreDatabase)}</dd>` : '<dd class="muted">Not chosen</dd>'}<dt>Options</dt>${value(options)}</dl>`;
}

function recentDumps(state: Workspace): string {
  const dumps = [...state.dumps.data].sort((a, b) => b.modTime.localeCompare(a.modTime)).slice(0, 6);
  if (!dumps.length) return "";
  return `<section class="aside-section aside-wide"><div class="aside-heading"><h3 class="eyebrow">Recent dumps</h3><button class="text-button" data-action="navigate" data-view="dumps">View all ${icon("chevron")}</button></div><ul class="recent-dumps">${dumps.map(dump => `<li>${icon("file")}<div><strong class="mono" title="${escape(dump.name)}">${escape(dump.name)}</strong><span>${bytes(dump.size)} · ${escape(new Date(dump.modTime).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }))}</span></div><button class="icon-button" data-action="restore-file" data-name="${escape(dump.name)}" aria-label="Restore ${escape(dump.name)}" title="Restore">${icon("restore")}</button></li>`).join("")}</ul></section>`;
}
