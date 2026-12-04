import React from "react";
import type {
  CandidateTriageFindingSchema,
  FindingClassification,
  FindingSeverity,
} from "@/lib/api/types";
import { FindingClassificationControl } from "./FindingClassificationControl";
import { FindingNotesEditor } from "./FindingNotesEditor";
import { FindingSeverityControl } from "./FindingSeverityControl";

export interface FindingDetailProps {
  finding: CandidateTriageFindingSchema;
  classificationOptions: FindingClassification[];
  severityOptions: FindingSeverity[];
  classification: FindingClassification | null;
  severity: FindingSeverity | null;
  notes: string;
  isDirty: boolean;
  isSaving: boolean;
  isReadOnly: boolean;
  lastSavedAt: string | null;
  saveError: string | null;
  onChangeClassification: (next: FindingClassification | null) => void;
  onChangeSeverity: (next: FindingSeverity | null) => void;
  onChangeNotes: (next: string) => void;
  onSaveDecision: () => void;
}

export function FindingDetail({
  finding,
  classificationOptions,
  severityOptions,
  classification,
  severity,
  notes,
  isDirty,
  isSaving,
  isReadOnly,
  lastSavedAt,
  saveError,
  onChangeClassification,
  onChangeSeverity,
  onChangeNotes,
  onSaveDecision,
}: FindingDetailProps) {
  return (
    <article
      aria-label={`Finding triage ${finding.id}`}
      className="space-y-5 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] p-5 shadow-[var(--cv-shadow-hairline)] sm:p-6"
    >
      <header className="space-y-2 border-b border-[var(--cv-border)] pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--cv-ink-primary)] tabular-nums">
            {finding.id}
          </span>
          <span className="font-mono text-xs text-[var(--cv-ink-muted)]">
            Related evidence: {finding.related_evidence.join(", ")}
          </span>
        </div>
        <h2 className="text-lg font-medium tracking-tight text-[var(--cv-ink-primary)]">
          {finding.title}
        </h2>
        <p className="text-sm leading-relaxed text-[var(--cv-ink-secondary)]">
          {finding.description}
        </p>
      </header>

      <div className="space-y-5">
        <FindingClassificationControl
          options={classificationOptions}
          value={classification}
          disabled={isReadOnly || isSaving}
          onChange={onChangeClassification}
        />

        <FindingSeverityControl
          options={severityOptions}
          value={severity}
          disabled={isReadOnly || isSaving}
          onChange={onChangeSeverity}
        />

        <FindingNotesEditor
          findingId={finding.id}
          notes={notes}
          isDirty={isDirty}
          isSaving={isSaving}
          isReadOnly={isReadOnly}
          lastSavedAt={lastSavedAt}
          saveError={saveError}
          onChangeNotes={onChangeNotes}
          onSaveDecision={onSaveDecision}
        />
      </div>
    </article>
  );
}
