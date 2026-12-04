import React, { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Lock, Send } from "lucide-react";
import type { ActiveWorkspaceSection } from "@/components/shell/WorkspaceNav";
import type { UnsavedDraftEntry } from "./summary-helpers";

export interface SubmitConfirmationPanelProps {
  unsavedDrafts: UnsavedDraftEntry[];
  isMutating: boolean;
  isReadOnly: boolean;
  submitError: string | null;
  onNavigateSection: (section: ActiveWorkspaceSection) => void;
  onConfirmSubmit: () => Promise<void>;
}

export function SubmitConfirmationPanel({
  unsavedDrafts,
  isMutating,
  isReadOnly,
  submitError,
  onNavigateSection,
  onConfirmSubmit,
}: SubmitConfirmationPanelProps) {
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  const hasUnsaved = unsavedDrafts.length > 0;
  const blocked = isReadOnly || hasUnsaved || isMutating || submitting;

  const handleConfirmClick = async () => {
    if (blocked || submitLockRef.current) {
      return;
    }
    submitLockRef.current = true;
    setSubmitting(true);
    try {
      await onConfirmSubmit();
      setConfirming(false);
    } catch {
      // Parent AssessmentSummary captures and renders submitError; keep confirmation open for retry.
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Final assessment submission"
      className="space-y-4 rounded-[var(--cv-radius-md)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] p-5 shadow-[var(--cv-shadow-hairline)] sm:p-6"
    >
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
          Finalize Assessment
        </p>
        <h2 className="text-base font-medium text-[var(--cv-ink-primary)]">
          Submit Assessment Attempt
        </h2>
        <p className="text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
          Submitting finalizes your attempt permanently, evaluates all persisted
          investigation records, and locks every workspace into read-only mode.
        </p>
      </div>

      {hasUnsaved ? (
        <div
          role="alert"
          className="space-y-2.5 rounded-[var(--cv-radius-sm)] border border-[var(--cv-amber-border)] bg-[var(--cv-amber-bg)] p-4 text-xs text-[var(--cv-amber-ink)]"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-medium text-[var(--cv-ink-primary)]">
                Save unresolved local drafts before submitting
              </p>
              <p className="mt-0.5 text-[var(--cv-ink-secondary)]">
                Final submission evaluates only server-persisted records. Save or
                clear the following unsaved edits first:
              </p>
            </div>
          </div>

          <ul className="space-y-1.5 pl-6">
            {unsavedDrafts.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 text-[var(--cv-ink-primary)]"
              >
                <span>{entry.label}</span>
                {entry.section !== "summary" ? (
                  <button
                    type="button"
                    onClick={() => onNavigateSection(entry.section)}
                    className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] px-2 py-0.5 text-[11px] font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)]"
                  >
                    Go to workspace
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {submitError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[var(--cv-radius-sm)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] p-3.5 text-xs text-[var(--cv-crimson-ink)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-medium">Submission could not be completed</p>
            <p className="mt-0.5 text-[var(--cv-ink-primary)]">{submitError}</p>
          </div>
        </div>
      ) : null}

      {!confirming ? (
        <div className="flex justify-end">
          <button
            type="button"
            disabled={blocked}
            onClick={() => setConfirming(true)}
            className="inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] bg-[var(--cv-accent-ink)] px-4 py-2 text-xs font-medium text-[var(--cv-ink-inverse)] hover:bg-[var(--cv-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Submit Assessment</span>
          </button>
        </div>
      ) : (
        <div
          role="region"
          aria-label="Final submission confirmation"
          className="space-y-3 rounded-[var(--cv-radius-sm)] border border-[var(--cv-amber-border)] bg-[var(--cv-amber-bg)] p-4 text-xs"
        >
          <div className="flex items-start gap-2">
            <Lock
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cv-amber-ink)]"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-medium text-[var(--cv-ink-primary)]">
                Confirm permanent submission?
              </p>
              <p className="text-[var(--cv-ink-secondary)]">
                Once submitted, this attempt cannot be reopened or edited, and all
                evidence, triage, containment, and inbox records become read-only.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirming(false)}
              className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] px-3 py-1.5 font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-paper)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={blocked}
              aria-busy={submitting}
              onClick={() => void handleConfirmClick()}
              className="inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] bg-[var(--cv-crimson-ink)] px-4 py-1.5 font-medium text-[var(--cv-ink-inverse)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {submitting ? "Submitting..." : "Confirm & Submit Permanently"}
              </span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
