import React from "react";
import { AlertTriangle, RefreshCw, X } from "lucide-react";
import type { ConflictNotice } from "@/lib/state/attempt-store";

export interface ConflictBannerProps {
  conflict: ConflictNotice | null;
  mutationError: string | null;
  onRefresh: () => void;
  onDismissConflict: () => void;
  onDismissMutationError: () => void;
  isBusy?: boolean;
}

export function ConflictBanner({
  conflict,
  mutationError,
  onRefresh,
  onDismissConflict,
  onDismissMutationError,
  isBusy = false,
}: ConflictBannerProps) {
  if (!conflict && !mutationError) {
    return null;
  }

  return (
    <div className="space-y-3" aria-live="polite">
      {conflict ? (
        <div
          role="alert"
          className="cv-toast flex flex-col gap-3 rounded-[var(--cv-radius-md)] border border-[var(--cv-amber-border)] bg-[var(--cv-amber-bg)] px-4 py-3 text-sm text-[var(--cv-amber-ink)] shadow-[var(--cv-highlight-top),var(--cv-shadow-hairline)] backdrop-blur-sm sm:flex-row sm:items-start sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-medium text-[var(--cv-ink-primary)]">
                Revision conflict detected while executing: {conflict.actionLabel}
              </p>
              <p className="text-[var(--cv-ink-secondary)]">
                {conflict.message}
              </p>
              <p className="font-mono text-xs text-[var(--cv-ink-tertiary)] tabular-nums">
                Previous local revision: {conflict.previousRevision}
                {conflict.serverRevision !== null
                  ? ` · Current server revision: ${conflict.serverRevision}`
                  : ""}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              disabled={isBusy}
              className="cv-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Rehydrate</span>
            </button>
            <button
              type="button"
              onClick={onDismissConflict}
              aria-label="Dismiss conflict notice"
              className="inline-flex items-center rounded-[var(--cv-radius-sm)] border border-transparent p-1.5 text-[var(--cv-ink-secondary)] hover:border-[var(--cv-border-strong)] hover:bg-[var(--cv-surface-elevated)] hover:text-[var(--cv-ink-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {mutationError ? (
        <div
          role="alert"
          className="cv-toast flex items-start justify-between gap-3 rounded-[var(--cv-radius-md)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] px-4 py-3 text-sm text-[var(--cv-crimson-ink)] shadow-[var(--cv-highlight-top),var(--cv-shadow-hairline)] backdrop-blur-sm"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-medium">Could not save change</p>
              <p className="mt-0.5 text-[var(--cv-ink-primary)]">{mutationError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismissMutationError}
            aria-label="Dismiss error message"
            className="inline-flex items-center rounded-[var(--cv-radius-sm)] border border-transparent p-1.5 text-[var(--cv-ink-secondary)] hover:border-[var(--cv-border-strong)] hover:bg-[var(--cv-surface-elevated)] hover:text-[var(--cv-ink-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
