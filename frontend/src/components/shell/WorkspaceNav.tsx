import React from "react";
import { FileSearch, Inbox, ShieldAlert, ClipboardCheck, LayoutList } from "lucide-react";

export interface WorkspaceSectionDescriptor {
  id: "overview" | "evidence" | "triage" | "inbox" | "summary";
  label: string;
  description: string;
  phaseNote: string;
  active?: boolean;
}

const WORKSPACE_SECTIONS: WorkspaceSectionDescriptor[] = [
  {
    id: "overview",
    label: "Incident Briefing",
    description: "Scenario mandate, attempt telemetry, and workspace readiness.",
    phaseNote: "Active",
    active: true,
  },
  {
    id: "evidence",
    label: "Evidence Vault",
    description: "Inspect 10 cloud telemetry artifacts, flag key evidence, and log notes.",
    phaseNote: "Upcoming",
  },
  {
    id: "triage",
    label: "Triage Workspace",
    description: "Classify findings, assign severity, and align evidence.",
    phaseNote: "Upcoming",
  },
  {
    id: "inbox",
    label: "Stakeholder Inbox",
    description: "Review legal, engineering, and executive threads and compose replies.",
    phaseNote: "Upcoming",
  },
  {
    id: "summary",
    label: "Assessment Summary",
    description: "Finalize containment ordering, regulatory posture, and final submission.",
    phaseNote: "Upcoming",
  },
];

function renderIcon(id: WorkspaceSectionDescriptor["id"]) {
  const iconClass = "h-4 w-4 shrink-0 text-[var(--cv-ink-secondary)]";
  switch (id) {
    case "overview":
      return <LayoutList className={iconClass} aria-hidden="true" />;
    case "evidence":
      return <FileSearch className={iconClass} aria-hidden="true" />;
    case "triage":
      return <ShieldAlert className={iconClass} aria-hidden="true" />;
    case "inbox":
      return <Inbox className={iconClass} aria-hidden="true" />;
    case "summary":
      return <ClipboardCheck className={iconClass} aria-hidden="true" />;
  }
}

export function WorkspaceNav() {
  return (
    <nav
      aria-label="Assessment workspaces"
      className="rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-3 shadow-[var(--cv-shadow-hairline)]"
    >
      <div className="mb-2.5 flex items-center justify-between border-b border-[var(--cv-border)] pb-2">
        <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
          Investigation Modules
        </h2>
        <span className="font-mono text-[11px] text-[var(--cv-ink-muted)]">
          Shell Foundation
        </span>
      </div>
      <ul className="space-y-1.5">
        {WORKSPACE_SECTIONS.map((section) => {
          const isCurrent = Boolean(section.active);
          return (
            <li
              key={section.id}
              aria-current={isCurrent ? "page" : undefined}
              className={`rounded-[var(--cv-radius-sm)] border px-3 py-2.5 ${
                isCurrent
                  ? "border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)]"
                  : "border-transparent bg-[var(--cv-surface-muted)]/60 opacity-80"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-medium text-[var(--cv-ink-primary)]">
                  {renderIcon(section.id)}
                  <span>{section.label}</span>
                </span>
                <span
                  className={`rounded-[var(--cv-radius-sm)] border px-1.5 py-0.5 font-mono text-[11px] ${
                    isCurrent
                      ? "border-[var(--cv-border-strong)] bg-[var(--cv-surface-subtle)] text-[var(--cv-ink-primary)]"
                      : "border-[var(--cv-border)] bg-[var(--cv-surface-paper)] text-[var(--cv-ink-muted)]"
                  }`}
                >
                  {section.phaseNote}
                </span>
              </div>
              <p className="mt-1 pl-6 text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
                {section.description}
              </p>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
