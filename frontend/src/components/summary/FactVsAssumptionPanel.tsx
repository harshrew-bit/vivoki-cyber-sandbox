import React from "react";
import { Save } from "lucide-react";
import type {
  CandidateFVAStatementSchema,
  FactOrAssumption,
  FactStatementId,
} from "@/lib/api/types";
import { TriageSaveStatus } from "@/components/triage/TriageSaveStatus";

export interface FactVsAssumptionPanelProps {
  statements: CandidateFVAStatementSchema[];
  values: Partial<Record<FactStatementId, FactOrAssumption | null>>;
  isDirty: boolean;
  isSaving: boolean;
  isReadOnly: boolean;
  lastSavedAt: string | null;
  saveError: string | null;
  onChangeStatement: (
    statementId: FactStatementId,
    choice: FactOrAssumption | null,
  ) => void;
  onSave: () => void;
}

const CHOICES: Array<{ value: FactOrAssumption | null; label: string }> = [
  { value: "fact", label: "Fact" },
  { value: "assumption", label: "Assumption" },
  { value: null, label: "Unset" },
];

export function FactVsAssumptionPanel({
  statements,
  values,
  isDirty,
  isSaving,
  isReadOnly,
  lastSavedAt,
  saveError,
  onChangeStatement,
  onSave,
}: FactVsAssumptionPanelProps) {
  return (
    <section
      aria-label="Fact versus assumption classification"
      className="cv-card space-y-5 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--cv-border)] pb-4">
        <div>
          <p className="cv-section-label">Analytical Discipline (Skill 1)</p>
          <h2 className="mt-1 text-base font-medium text-[var(--cv-ink-primary)]">
            Fact vs. Assumption Classification
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
            Classify each investigative statement strictly on whether it is directly
            verified by telemetry or relies on an unconfirmed assumption.
          </p>
        </div>

        <div className="text-xs">
          <TriageSaveStatus
            isReadOnly={isReadOnly}
            isSaving={isSaving}
            isDirty={isDirty}
            lastSavedAt={lastSavedAt}
            readOnlyLabel="Read-only (submitted)"
            emptyLabel="Not yet saved"
          />
        </div>
      </div>

      <ol className="space-y-3">
        {statements.map((st, idx) => {
          const current = values[st.id] ?? null;
          return (
            <li
              key={st.id}
              className="cv-panel cv-stagger-item p-4"
              style={{ "--cv-stagger-idx": Math.min(idx, 7) } as React.CSSProperties}
            >
              <div className="flex flex-col gap-3.5 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1.5">
                  <span className="inline-block rounded bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--cv-ink-primary)] ring-1 ring-inset ring-[var(--cv-border)]">
                    {st.id}
                  </span>
                  <p className="text-sm leading-relaxed text-[var(--cv-ink-primary)]">
                    {st.statement}
                  </p>
                </div>

                <fieldset
                  aria-label={`Classification for ${st.id}`}
                  className="inline-flex shrink-0 items-center gap-1 self-start rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] p-1 sm:self-center"
                >
                  <legend className="sr-only">
                    Fact or assumption selection for {st.id}
                  </legend>
                  {CHOICES.map((choice) => {
                    const selected = current === choice.value;
                    return (
                      <button
                        key={choice.label}
                        type="button"
                        disabled={isReadOnly || isSaving}
                        aria-pressed={selected}
                        onClick={() => onChangeStatement(st.id, choice.value)}
                        className={`rounded-[var(--cv-radius-sm)] border px-3 py-1.5 text-xs transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cv-accent-ink)] disabled:cursor-not-allowed disabled:opacity-50 ${
                          selected
                            ? choice.value === null
                              ? "border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] font-medium text-[var(--cv-ink-primary)]"
                              : choice.value === "fact"
                                ? "border-[var(--cv-accent-ink)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_18%,var(--cv-surface-elevated))] font-medium text-[var(--cv-ink-primary)]"
                                : "border-[var(--cv-amber-border)] bg-[var(--cv-amber-bg)] font-medium text-[var(--cv-amber-ink)]"
                            : "border-transparent text-[var(--cv-ink-secondary)] hover:text-[var(--cv-ink-primary)]"
                        }`}
                      >
                        {choice.label}
                      </button>
                    );
                  })}
                </fieldset>
              </div>
            </li>
          );
        })}
      </ol>

      {saveError ? (
        <p
          role="alert"
          className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] px-3 py-2 text-xs text-[var(--cv-critical-fg)]"
        >
          Save failed: {saveError} Your classifications remain preserved locally.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cv-border)] pt-4">
        <p className="text-xs text-[var(--cv-ink-tertiary)]">
          Persists directly into your workspace submission draft without modifying
          other fields.
        </p>
        <button
          type="button"
          disabled={isReadOnly || isSaving || !isDirty}
          onClick={onSave}
          className="cv-btn-primary px-4 py-1.5 text-xs"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isSaving ? "Saving..." : "Save Classifications"}</span>
        </button>
      </div>
    </section>
  );
}
