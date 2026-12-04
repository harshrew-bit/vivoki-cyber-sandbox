import React from "react";
import { Save } from "lucide-react";
import type {
  CandidateFVAStatementSchema,
  FactOrAssumption,
  FactStatementId,
} from "@/lib/api/types";
import { formatUtcTimestamp } from "@/components/evidence/evidence-helpers";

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
      className="space-y-4 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-5 shadow-[var(--cv-shadow-hairline)] sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--cv-border)] pb-3.5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
            Analytical Discipline (Skill 1)
          </p>
          <h2 className="mt-1 text-base font-medium text-[var(--cv-ink-primary)]">
            Fact vs. Assumption Classification
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
            Classify each investigative statement strictly on whether it is directly
            verified by telemetry or relies on an unconfirmed assumption.
          </p>
        </div>

        <div className="text-xs">
          {isReadOnly ? (
            <span className="font-mono text-[var(--cv-ink-muted)]">
              Read-only (submitted)
            </span>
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
          ) : (
            <span className="text-[var(--cv-ink-muted)]">Not yet saved</span>
          )}
        </div>
      </div>

      <ol className="space-y-3">
        {statements.map((st) => {
          const current = values[st.id] ?? null;
          return (
            <li
              key={st.id}
              className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] p-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <span className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-xs font-medium text-[var(--cv-ink-primary)]">
                    {st.id}
                  </span>
                  <p className="text-sm leading-relaxed text-[var(--cv-ink-primary)]">
                    {st.statement}
                  </p>
                </div>

                <fieldset
                  aria-label={`Classification for ${st.id}`}
                  className="flex shrink-0 items-center gap-1.5 self-start sm:self-center"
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
                        className={`rounded-[var(--cv-radius-sm)] border px-2.5 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50 ${
                          selected
                            ? choice.value === null
                              ? "border-[var(--cv-border-strong)] bg-[var(--cv-surface-subtle)] font-medium text-[var(--cv-ink-primary)]"
                              : "border-[var(--cv-accent-ink)] bg-[var(--cv-accent-ink)] font-medium text-[var(--cv-ink-inverse)]"
                            : "border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] text-[var(--cv-ink-secondary)] hover:text-[var(--cv-ink-primary)]"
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
        <p role="alert" className="text-xs text-[var(--cv-crimson-ink)]">
          Save failed: {saveError} Your classifications remain preserved locally.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cv-border)] pt-3">
        <p className="text-xs text-[var(--cv-ink-secondary)]">
          Persists directly into your workspace submission draft without modifying
          other fields.
        </p>
        <button
          type="button"
          disabled={isReadOnly || isSaving || !isDirty}
          onClick={onSave}
          className="inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] bg-[var(--cv-accent-ink)] px-3.5 py-1.5 text-xs font-medium text-[var(--cv-ink-inverse)] hover:bg-[var(--cv-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isSaving ? "Saving..." : "Save Classifications"}</span>
        </button>
      </div>
    </section>
  );
}
