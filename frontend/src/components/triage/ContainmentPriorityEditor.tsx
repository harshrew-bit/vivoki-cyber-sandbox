import React from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import type { ContainmentActionId, LabeledOption } from "@/lib/api/types";

export interface ContainmentPriorityEditorProps {
  options: LabeledOption<ContainmentActionId>[];
  orderedIds: ContainmentActionId[];
  disabled: boolean;
  onMove: (index: number, direction: "up" | "down") => void;
  onRemoveAction: (actionId: ContainmentActionId) => void;
}

export function ContainmentPriorityEditor({
  options,
  orderedIds,
  disabled,
  onMove,
  onRemoveAction,
}: ContainmentPriorityEditorProps) {
  const labelById = new Map<ContainmentActionId, string>();
  for (const option of options) {
    labelById.set(option.id, option.label);
  }

  return (
    <div className="cv-card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cv-border)] pb-3.5">
        <div>
          <p className="cv-section-label">Sequencing</p>
          <h3 className="mt-1 text-sm font-medium text-[var(--cv-ink-primary)]">
            Containment Execution Priority Order
          </h3>
        </div>
        <span className="rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--cv-ink-tertiary)] tabular-nums">
          {orderedIds.length} ranked
        </span>
      </div>

      {orderedIds.length === 0 ? (
        <p className="cv-panel px-4 py-4 text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
          Select one or more containment actions above to arrange their execution
          priority order.
        </p>
      ) : (
        <ol
          aria-label="Containment priority order"
          className="space-y-2"
        >
          {orderedIds.map((actionId, index) => {
            const label = labelById.get(actionId) ?? actionId;
            return (
              <li
                key={actionId}
                className="cv-panel flex flex-col gap-3 px-4 py-3 transition-all duration-150 hover:border-[var(--cv-border-strong)] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--cv-accent-ink)_40%,transparent)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_12%,var(--cv-surface-elevated))] font-mono text-xs font-semibold text-[var(--cv-accent-ink)] tabular-nums">
                    {index + 1}
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium leading-relaxed text-[var(--cv-ink-primary)]">
                      {label}
                    </p>
                    <p className="font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
                      {actionId}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-center">
                  <button
                    type="button"
                    disabled={disabled || index === 0}
                    aria-label={`Move ${actionId} up`}
                    onClick={() => onMove(index, "up")}
                    className="cv-btn-secondary px-2 py-1 text-xs"
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sr-only">Up</span>
                  </button>
                  <button
                    type="button"
                    disabled={disabled || index === orderedIds.length - 1}
                    aria-label={`Move ${actionId} down`}
                    onClick={() => onMove(index, "down")}
                    className="cv-btn-secondary px-2 py-1 text-xs"
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sr-only">Down</span>
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`Remove ${actionId} from containment actions`}
                    onClick={() => onRemoveAction(actionId)}
                    className="inline-flex items-center rounded-[var(--cv-radius-sm)] border border-transparent p-1.5 text-[var(--cv-ink-tertiary)] transition-colors hover:border-[var(--cv-crimson-border)] hover:bg-[var(--cv-crimson-bg)] hover:text-[var(--cv-critical-fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cv-accent-ink)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
