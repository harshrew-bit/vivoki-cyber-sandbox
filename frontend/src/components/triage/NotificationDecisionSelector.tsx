import React from "react";
import { Save } from "lucide-react";
import type { LabeledOption, NotificationDecisionId } from "@/lib/api/types";
import { formatUtcTimestamp } from "@/components/evidence/evidence-helpers";

export interface NotificationDecisionSelectorProps {
  options: LabeledOption<NotificationDecisionId>[];
  value: NotificationDecisionId | null;
  isDirty: boolean;
  isSaving: boolean;
  isReadOnly: boolean;
  lastSavedAt: string | null;
  saveError: string | null;
  onChange: (next: NotificationDecisionId | null) => void;
  onSave: () => void;
}

export function NotificationDecisionSelector({
  options,
  value,
  isDirty,
  isSaving,
  isReadOnly,
  lastSavedAt,
  saveError,
  onChange,
  onSave,
}: NotificationDecisionSelectorProps) {
  return (
    <section
      aria-label="Notification and DPO escalation decision"
      className="space-y-3 border-b border-[var(--cv-border)] pb-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium text-[var(--cv-ink-primary)]">
            Escalation &amp; Notification Determination
          </h3>
          <p className="mt-0.5 text-xs text-[var(--cv-ink-secondary)]">
            Select the governance escalation and external notification path
            supported by your investigation and internal incident-response policy.
          </p>
        </div>
        <div className="text-xs">
          {isReadOnly ? (
            <span className="font-mono text-[var(--cv-ink-muted)]">Read-only</span>
          ) : isSaving ? (
            <span className="font-mono text-[var(--cv-ink-primary)]">Saving...</span>
          ) : isDirty ? (
            <span className="font-medium text-[var(--cv-amber-ink)]">
              Unsaved edits
            </span>
          ) : lastSavedAt ? (
            <span className="font-mono text-[var(--cv-ink-muted)] tabular-nums">
              Saved · {formatUtcTimestamp(lastSavedAt)}
            </span>
          ) : null}
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="sr-only">Notification decision</legend>
        <div className="divide-y divide-[var(--cv-border)] rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)]">
          {options.map((option) => {
            const checked = value === option.id;
            return (
              <label
                key={option.id}
                className={`flex cursor-pointer items-start gap-3 px-3.5 py-2.5 text-xs ${
                  checked
                    ? "bg-[var(--cv-surface-paper)] font-medium text-[var(--cv-ink-primary)]"
                    : "text-[var(--cv-ink-secondary)] hover:bg-[var(--cv-surface-paper)]/70"
                } ${isReadOnly || isSaving ? "cursor-not-allowed opacity-70" : ""}`}
              >
                <input
                  type="radio"
                  name="notification-decision"
                  value={option.id}
                  checked={checked}
                  disabled={isReadOnly || isSaving}
                  onChange={() => onChange(option.id)}
                  className="mt-0.5 accent-[var(--cv-accent-ink)]"
                />
                <span className="space-y-0.5">
                  <span className="block leading-relaxed text-[var(--cv-ink-primary)]">
                    {option.label}
                  </span>
                  <span className="block font-mono text-[11px] text-[var(--cv-ink-muted)]">
                    {option.id}
                  </span>
                </span>
              </label>
            );
          })}
          <label
            className={`flex cursor-pointer items-center gap-3 px-3.5 py-2 text-xs text-[var(--cv-ink-muted)] ${
              isReadOnly || isSaving
                ? "cursor-not-allowed opacity-70"
                : "hover:bg-[var(--cv-surface-paper)]/70"
            }`}
          >
            <input
              type="radio"
              name="notification-decision"
              value=""
              checked={value === null}
              disabled={isReadOnly || isSaving}
              onChange={() => onChange(null)}
              className="accent-[var(--cv-accent-ink)]"
            />
            <span>Not selected</span>
          </label>
        </div>
      </fieldset>

      {saveError ? (
        <p role="alert" className="text-xs text-[var(--cv-crimson-ink)]">
          Save failed: {saveError}
        </p>
      ) : null}

      <div className="flex justify-end">
        <button
          type="button"
          disabled={isReadOnly || isSaving || !isDirty}
          onClick={onSave}
          className="inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] bg-[var(--cv-accent-ink)] px-3.5 py-1.5 text-xs font-medium text-[var(--cv-ink-inverse)] hover:bg-[var(--cv-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Notification Decision</span>
        </button>
      </div>
    </section>
  );
}
