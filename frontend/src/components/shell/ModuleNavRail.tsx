"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  FileSearch,
  Inbox,
  ShieldAlert,
  ClipboardCheck,
  LayoutList,
} from "lucide-react";
import type { ActiveWorkspaceSection } from "./WorkspaceNav";

export interface ModuleProgressInfo {
  summary: string;
  ratio: number;
}

export interface ModuleNavRailProps {
  activeSection: ActiveWorkspaceSection;
  onSelectSection: (section: ActiveWorkspaceSection) => void;
  progressBySection: Record<ActiveWorkspaceSection, ModuleProgressInfo>;
}

interface RailDescriptor {
  id: ActiveWorkspaceSection;
  label: string;
  shortLabel: string;
  shortcut?: "1" | "2" | "3" | "4";
  description: string;
}

const RAIL_SECTIONS: RailDescriptor[] = [
  {
    id: "overview",
    label: "Incident Briefing",
    shortLabel: "Briefing",
    description: "Scenario mandate, telemetry, and workspace readiness.",
  },
  {
    id: "evidence",
    label: "Evidence Vault",
    shortLabel: "Evidence",
    shortcut: "1",
    description: "Inspect 10 cloud artifacts, flag signals, and log notes.",
  },
  {
    id: "triage",
    label: "Triage Workspace",
    shortLabel: "Triage",
    shortcut: "2",
    description: "Classify findings F1–F5, severity, regulations, and containment.",
  },
  {
    id: "inbox",
    label: "Stakeholder Inbox",
    shortLabel: "Inbox",
    shortcut: "3",
    description: "Respond to Legal/DPO, Client Security, and Marketing threads.",
  },
  {
    id: "summary",
    label: "Assessment Summary",
    shortLabel: "Summary",
    shortcut: "4",
    description: "Review persisted state, confirm final submit, and view results.",
  },
];

function renderRailIcon(id: ActiveWorkspaceSection, isActive: boolean) {
  const cls = isActive
    ? "h-4 w-4 shrink-0 text-[var(--cv-accent)]"
    : "h-4 w-4 shrink-0 text-[var(--cv-ink-secondary)] group-hover:text-[var(--cv-ink-primary)]";

  switch (id) {
    case "overview":
      return <LayoutList className={cls} aria-hidden="true" />;
    case "evidence":
      return <FileSearch className={cls} aria-hidden="true" />;
    case "triage":
      return <ShieldAlert className={cls} aria-hidden="true" />;
    case "inbox":
      return <Inbox className={cls} aria-hidden="true" />;
    case "summary":
      return <ClipboardCheck className={cls} aria-hidden="true" />;
  }
}

export function ModuleNavRail({
  activeSection,
  onSelectSection,
  progressBySection,
}: ModuleNavRailProps) {
  const listRef = useRef<HTMLUListElement | null>(null);
  const buttonRefs = useRef<
    Partial<Record<ActiveWorkspaceSection, HTMLButtonElement | null>>
  >({});
  const [indicator, setIndicator] = useState<{ top: number; height: number } | null>(
    null,
  );

  useLayoutEffect(() => {
    const activeBtn = buttonRefs.current[activeSection];
    if (!activeBtn || activeBtn.offsetHeight === 0) {
      return;
    }
    setIndicator({
      top: activeBtn.offsetTop,
      height: activeBtn.offsetHeight,
    });
  }, [activeSection]);

  useEffect(() => {
    const onResize = () => {
      const activeBtn = buttonRefs.current[activeSection];
      if (!activeBtn || activeBtn.offsetHeight === 0) {
        setIndicator(null);
        return;
      }
      setIndicator({
        top: activeBtn.offsetTop,
        height: activeBtn.offsetHeight,
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [activeSection]);

  return (
    <nav
      aria-label="Assessment workspaces"
      className="max-[899px]:fixed max-[899px]:inset-x-0 max-[899px]:bottom-0 max-[899px]:z-30 max-[899px]:border-t max-[899px]:border-[var(--cv-border-strong)] max-[899px]:bg-[var(--cv-surface-glass)] max-[899px]:px-2 max-[899px]:py-1.5 max-[899px]:backdrop-blur-md min-[900px]:cv-card min-[900px]:p-3.5"
    >
      <div className="mb-3 hidden items-center justify-between border-b border-[var(--cv-border)] pb-2.5 min-[900px]:flex">
        <h2 className="cv-section-label">Investigation Modules</h2>
        <span
          className="rounded-[var(--cv-radius-xs)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--cv-ink-tertiary)]"
          title="Press keys 1 through 4 outside text fields to switch modules"
        >
          1–4
        </span>
      </div>

      <div className="relative">
        {indicator ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 hidden rounded-[var(--cv-radius-sm)] border border-[var(--cv-accent-border)] bg-[var(--cv-accent-soft)] shadow-[inset_2px_0_0_var(--cv-accent)] transition-[transform,height] duration-[220ms] ease-[var(--cv-ease-spring)] motion-reduce:transition-none min-[900px]:block"
            style={{
              height: `${indicator.height}px`,
              transform: `translateY(${indicator.top}px)`,
            }}
          />
        ) : null}

        <ul
          ref={listRef}
          className="relative grid grid-cols-5 gap-1 min-[900px]:flex min-[900px]:flex-col min-[900px]:gap-1.5"
        >
          {RAIL_SECTIONS.map((section) => {
            const isCurrent = section.id === activeSection;
            const progress = progressBySection[section.id];
            const clampedRatio = Math.max(0, Math.min(1, progress.ratio));

            return (
              <li key={section.id} className="min-w-0">
                <button
                  ref={(el) => {
                    buttonRefs.current[section.id] = el;
                  }}
                  type="button"
                  aria-current={isCurrent ? "page" : undefined}
                  onClick={() => onSelectSection(section.id)}
                  className={`group relative z-10 flex w-full flex-col items-center justify-center gap-1 rounded-[var(--cv-radius-sm)] border px-1.5 py-2 text-center min-[900px]:items-stretch min-[900px]:justify-start min-[900px]:px-3 min-[900px]:py-2.5 min-[900px]:text-left ${
                    isCurrent
                      ? "border-[var(--cv-accent-border)] bg-[var(--cv-accent-soft)] text-[var(--cv-ink-primary)] min-[900px]:border-transparent min-[900px]:bg-transparent"
                      : "border-transparent bg-transparent text-[var(--cv-ink-secondary)] hover:border-[var(--cv-border)] hover:bg-[var(--cv-surface-elevated)]/60 hover:text-[var(--cv-ink-primary)]"
                  }`}
                >
                  <div className="flex w-full flex-col items-center justify-between gap-1 min-[900px]:flex-row min-[900px]:gap-2">
                    <span className="flex flex-col items-center gap-1 min-[900px]:flex-row min-[900px]:gap-2">
                      {renderRailIcon(section.id, isCurrent)}
                      <span className="sr-only min-[900px]:not-sr-only min-[900px]:text-sm min-[900px]:font-medium min-[900px]:text-[var(--cv-ink-primary)]">
                        {section.label}
                      </span>
                      <span
                        aria-hidden="true"
                        className="truncate text-[10px] font-medium min-[900px]:hidden"
                      >
                        {section.shortLabel}
                      </span>
                    </span>

                    <div className="hidden items-center gap-1.5 min-[900px]:flex">
                      {section.shortcut ? (
                        <kbd
                          aria-hidden="true"
                          className={`rounded-[var(--cv-radius-xs)] border px-1.5 py-0.5 font-mono text-[10px] leading-none ${
                            isCurrent
                              ? "border-[var(--cv-accent-border)] bg-[var(--cv-surface-terminal)] text-[var(--cv-accent)]"
                              : "border-[var(--cv-border)] bg-[var(--cv-surface-muted)] text-[var(--cv-ink-tertiary)]"
                          }`}
                        >
                          {section.shortcut}
                        </kbd>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-1.5 hidden w-full items-center justify-between gap-2 pl-6 min-[900px]:flex">
                    <span className="truncate font-mono text-[11px] text-[var(--cv-ink-tertiary)] tabular-nums">
                      {progress.summary}
                    </span>
                    <div
                      aria-hidden="true"
                      className="h-1 w-12 shrink-0 overflow-hidden rounded-full bg-[var(--cv-surface-terminal)]"
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-[220ms] ease-[var(--cv-ease-out)] ${
                          isCurrent
                            ? "bg-[var(--cv-accent)]"
                            : "bg-[var(--cv-ink-tertiary)]/70"
                        }`}
                        style={{ width: `${Math.round(clampedRatio * 100)}%` }}
                      />
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
