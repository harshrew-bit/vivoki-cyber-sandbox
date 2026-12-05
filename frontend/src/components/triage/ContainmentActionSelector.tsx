import React from "react";
import { AlertTriangle, Check, Save } from "lucide-react";
import type { ContainmentActionId, LabeledOption } from "@/lib/api/types";
import { TriageSaveStatus } from "./TriageSaveStatus";

export interface ContainmentActionSelectorProps {
  options: LabeledOption<ContainmentActionId>[];
  selectedIds: ContainmentActionId[];
  isDirty: boolean;
  isSaving: boolean;
  isReadOnly: boolean;
  lastSavedAt: string | null;
  saveError: string | null;
  onToggle: (actionId: ContainmentActionId) => void;
  onSave: () => void;
}

function isDestructiveContainmentAction(actionId: ContainmentActionId): boolean {
  const id = actionId.toLowerCase();
  return id.includes("delete") || id.includes("destroy") || id.includes("wipe");
}

export function ContainmentActionSelector({
  options,
  selectedIds,
  isDirty,
  isSaving,
  isReadOnly,
  lastSavedAt,
  saveError,
  onToggle,
  onSave,
}: ContainmentActionSelectorProps) {
  const selectedSet = new Set(selectedIds);
  const locked = isReadOnly || isSaving;

  return (
    <section
      aria-label="Containment actions"
      className="cv-card space-y-4 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--cv-border)] pb-4">
        <div>
          <p className="cv-section-label">Incident Containment</p>
          <h3 className="mt-1 text-sm font-medium text-[var(--cv-ink-primary)]">
            Containment Actions
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
            Select response actions to execute. Removing an action also removes it
            from your containment priority sequence.
          </p>
        </div>
        <div className="text-xs">
          <TriageSaveStatus
            isReadOnly={isReadOnly}
            isSaving={isSaving}
            isDirty={isDirty}
            lastSavedAt={lastSavedAt}
          />
        </div>
      </div>

      <div className="space-y-2">
        {options.map((option) => {
          const checked = selectedSet.has(option.id);
          const destructive = isDestructiveContainmentAction(option.id);

          return (
            <label
              key={option.id}
              className={`cv-card-interactive flex cursor-pointer items-start gap-3 px-4 py-3 text-xs transition-all duration-150 ${
                checked
                  ? destructive
                    ? "border-[var(--cv-crimson-border)] bg-[color-mix(in_srgb,var(--cv-crimson-ink)_10%,var(--cv-surface-elevated))] ring-1 ring-[color-mix(in_srgb,var(--cv-crimson-ink)_30%,transparent)]"
                    : "border-[var(--cv-accent-ink)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_10%,var(--cv-surface-elevated))] ring-1 ring-[color-mix(in_srgb,var(--cv-accent-ink)_30%,transparent)]"
                  : destructive
                    ? "border-[color-mix(in_srgb,var(--cv-crimson-border)_70%,var(--cv-border))]"
                    : ""
              } ${locked ? "cursor-not-allowed opacity-70" : ""}`}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={locked}
                onChange={() => onToggle(option.id)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--cv-accent-ink)] ${
                      checked
                        ? destructive
                          ? "border-[var(--cv-crimson-ink)] bg-[color-mix(in_srgb,var(--cv-crimson-ink)_76%,var(--cv-ink-inverse))] text-[var(--cv-ink-primary)]"
                          : "border-[var(--cv-accent-ink)] bg-[var(--cv-accent-ink)] text-[var(--cv-ink-inverse)]"
                        : "border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)]"
                }`}
              >
                {checked ? <Check className="h-3 w-3 stroke-[2.75]" /> : null}
              </span>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="flex items-start justify-between gap-2">
                  <span className="font-medium leading-relaxed text-[var(--cv-ink-primary)]">
                    {option.label}
                  </span>
                  {destructive ? (
                    <AlertTriangle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--cv-critical-fg)]"
                      aria-hidden="true"
                    />
                  ) : null}
                </span>
                <span className="block font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
                  {option.id}
                </span>
              </span>
            </label>
          );
        })}
      </div>

      {saveError ? (
        <p
          role="alert"
          className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] px-3 py-2 text-xs text-[var(--cv-critical-fg)]"
        >
          Save failed: {saveError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cv-border)] pt-4">
        <span className="font-mono text-xs text-[var(--cv-ink-tertiary)] tabular-nums">
          {selectedIds.length} actions selected
        </span>
        <button
          type="button"
          disabled={locked || !isDirty}
          onClick={onSave}
          className="cv-btn-primary px-4 py-1.5 text-xs"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Selected Actions</span>
        </button>
      </div>
    </section>
  );
}
