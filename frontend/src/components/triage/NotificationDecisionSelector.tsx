import React from "react";
import { Check, Save } from "lucide-react";
import type { LabeledOption, NotificationDecisionId } from "@/lib/api/types";
import { TriageSaveStatus } from "./TriageSaveStatus";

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
  const locked = isReadOnly || isSaving;

  return (
    <section
      aria-label="Notification and DPO escalation decision"
      className="cv-card space-y-4 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--cv-border)] pb-4">
        <div>
          <p className="cv-section-label">Escalation Path</p>
          <h3 className="mt-1 text-sm font-medium text-[var(--cv-ink-primary)]">
            Escalation &amp; Notification Determination
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
            Select the governance escalation and external notification path
            supported by your investigation and internal incident-response policy.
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

      <fieldset className="space-y-2.5">
        <legend className="sr-only">Notification decision</legend>
        <div className="space-y-2">
          {options.map((option) => {
            const checked = value === option.id;
            return (
              <label
                key={option.id}
                className={`cv-card-interactive flex cursor-pointer items-start gap-3 px-4 py-3 text-xs transition-all duration-150 ${
                  checked
                    ? "border-[var(--cv-accent-ink)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_10%,var(--cv-surface-elevated))] ring-1 ring-[color-mix(in_srgb,var(--cv-accent-ink)_30%,transparent)]"
                    : ""
                } ${locked ? "cursor-not-allowed opacity-70" : ""}`}
              >
                <input
                  type="radio"
                  name="notification-decision"
                  value={option.id}
                  checked={checked}
                  disabled={locked}
                  onChange={() => onChange(option.id)}
                  className="peer sr-only"
                />
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--cv-accent-ink)] ${
                    checked
                      ? "border-[var(--cv-accent-ink)] bg-[var(--cv-accent-ink)] text-[var(--cv-ink-inverse)]"
                      : "border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)]"
                  }`}
                >
                  {checked ? <Check className="h-2.5 w-2.5 stroke-[3]" /> : null}
                </span>
                <span className="space-y-1">
                  <span className="block font-medium leading-relaxed text-[var(--cv-ink-primary)]">
                    {option.label}
                  </span>
                  <span className="block font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
                    {option.id}
                  </span>
                </span>
              </label>
            );
          })}

          <label
            className={`cv-card-interactive flex cursor-pointer items-center gap-3 px-4 py-2.5 text-xs ${
              value === null
                ? "border-[var(--cv-border-strong)] bg-[var(--cv-surface-subtle)] font-medium text-[var(--cv-ink-primary)]"
                : "text-[var(--cv-ink-tertiary)]"
            } ${locked ? "cursor-not-allowed opacity-70" : ""}`}
          >
            <input
              type="radio"
              name="notification-decision"
              value=""
              checked={value === null}
              disabled={locked}
              onChange={() => onChange(null)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--cv-accent-ink)] ${
                value === null
                  ? "border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)]"
                  : "border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)]"
              }`}
            >
              {value === null ? (
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--cv-ink-secondary)]" />
              ) : null}
            </span>
            <span>Not selected</span>
          </label>
        </div>
      </fieldset>

      {saveError ? (
        <p
          role="alert"
          className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] px-3 py-2 text-xs text-[var(--cv-critical-fg)]"
        >
          Save failed: {saveError}
        </p>
      ) : null}

      <div className="flex justify-end border-t border-[var(--cv-border)] pt-4">
        <button
          type="button"
          disabled={locked || !isDirty}
          onClick={onSave}
          className="cv-btn-primary px-4 py-1.5 text-xs"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Notification Decision</span>
        </button>
      </div>
    </section>
  );
}
