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
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-[var(--cv-ink-primary)]">
          Containment Execution Priority Order
        </h3>
        <span className="font-mono text-xs text-[var(--cv-ink-muted)] tabular-nums">
          {orderedIds.length} ranked
        </span>
      </div>

      {orderedIds.length === 0 ? (
        <p className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)]/60 px-3.5 py-3 text-xs text-[var(--cv-ink-secondary)]">
          Select one or more containment actions above to arrange their execution
          priority order.
        </p>
      ) : (
        <ol
          aria-label="Containment priority order"
          className="divide-y divide-[var(--cv-border)] rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)]"
        >
          {orderedIds.map((actionId, index) => {
            const label = labelById.get(actionId) ?? actionId;
            return (
              <li
                key={actionId}
                className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-xs font-medium text-[var(--cv-ink-primary)] tabular-nums">
                    {index + 1}
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium leading-relaxed text-[var(--cv-ink-primary)]">
                      {label}
                    </p>
                    <p className="font-mono text-[11px] text-[var(--cv-ink-muted)]">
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
                    className="inline-flex items-center gap-1 rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] px-2 py-1 text-xs text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sr-only">Up</span>
                  </button>
                  <button
                    type="button"
                    disabled={disabled || index === orderedIds.length - 1}
                    aria-label={`Move ${actionId} down`}
                    onClick={() => onMove(index, "down")}
                    className="inline-flex items-center gap-1 rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] px-2 py-1 text-xs text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sr-only">Down</span>
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`Remove ${actionId} from containment actions`}
                    onClick={() => onRemoveAction(actionId)}
                    className="inline-flex items-center rounded-[var(--cv-radius-sm)] border border-transparent p-1 text-[var(--cv-ink-muted)] hover:border-[var(--cv-border)] hover:text-[var(--cv-ink-primary)] disabled:cursor-not-allowed disabled:opacity-40"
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
