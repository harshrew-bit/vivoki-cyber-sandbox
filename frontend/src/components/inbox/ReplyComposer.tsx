import React from "react";
import { Lock, Send } from "lucide-react";
import type { HydratedInboxReplySchema, ThreadId } from "@/lib/api/types";
import { formatUtcTimestamp } from "@/components/evidence/evidence-helpers";
import { isReplyTextSendable } from "./inbox-helpers";

export interface ReplyComposerProps {
  threadId: ThreadId;
  stakeholderName: string;
  draftText: string;
  isSending: boolean;
  isReadOnly: boolean;
  sendError: string | null;
  latestSentReply: HydratedInboxReplySchema | null;
  onChangeDraft: (nextText: string) => void;
  onSendReply: () => void;
}

export function ReplyComposer({
  threadId,
  stakeholderName,
  draftText,
  isSending,
  isReadOnly,
  sendError,
  latestSentReply,
  onChangeDraft,
  onSendReply,
}: ReplyComposerProps) {
  const inputId = `inbox-reply-composer-${threadId}`;
  const isDirty = draftText.length > 0;
  const isSendable = isReplyTextSendable(draftText);
  const hasWhitespaceOnlyInput = isDirty && !isSendable;

  return (
    <section
      aria-label={`Reply composer for ${threadId}`}
      className={`cv-panel space-y-3 p-4 backdrop-blur-md transition-colors sm:p-5 lg:sticky lg:bottom-4 ${
        isReadOnly
          ? "bg-[color-mix(in_srgb,var(--cv-surface-muted)_92%,var(--cv-surface-paper))]"
          : "bg-[color-mix(in_srgb,var(--cv-surface-elevated)_94%,var(--cv-surface-paper))] shadow-[var(--cv-shadow-card-hover)]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={inputId} className="cv-section-label inline-flex items-center gap-1.5">
          {isReadOnly ? (
            <Lock className="h-3 w-3 text-[var(--cv-ink-tertiary)]" aria-hidden="true" />
          ) : null}
          <span>Compose Response to {stakeholderName}</span>
        </label>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-2 py-0.5 font-mono text-[11px] text-[var(--cv-ink-tertiary)] tabular-nums">
            {draftText.length} characters
          </span>
          {isReadOnly ? (
            <span className="font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
              Read-only (submitted)
            </span>
          ) : isSending ? (
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--cv-accent-ink)]">
              <span className="cv-live-dot h-1.5 w-1.5 rounded-full bg-[var(--cv-accent-ink)]" aria-hidden="true" />
              Sending reply...
            </span>
          ) : isDirty ? (
            <span className="font-medium text-[11px] text-[var(--cv-amber-ink)]">
              Unsaved draft
            </span>
          ) : latestSentReply ? (
            <span className="font-mono text-[11px] text-[var(--cv-ink-tertiary)] tabular-nums">
              {latestSentReply.submitted_at
                ? `Saved · ${formatUtcTimestamp(latestSentReply.submitted_at)}`
                : "Saved"}
            </span>
          ) : (
            <span className="font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
              Ready
            </span>
          )}
        </div>
      </div>

      <textarea
        id={inputId}
        rows={6}
        value={draftText}
        disabled={isReadOnly || isSending}
        onChange={(event) => onChangeDraft(event.target.value)}
        placeholder={
          isReadOnly
            ? "Attempt submitted — composer locked in read-only mode."
            : `Draft a structured, evidence-backed response for ${stakeholderName}...`
        }
        className="w-full rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--cv-ink-primary)] placeholder:text-[var(--cv-ink-tertiary)] transition-colors focus:border-[var(--cv-accent-ink)] focus:outline-none focus:ring-2 focus:ring-[color-mix(in_srgb,var(--cv-accent-ink)_25%,transparent)] disabled:cursor-not-allowed disabled:opacity-65"
      />

      {hasWhitespaceOnlyInput ? (
        <p className="text-xs text-[var(--cv-amber-ink)]">
          Reply cannot be empty or whitespace-only.
        </p>
      ) : null}

      {sendError ? (
        <p
          role="alert"
          className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] px-3 py-2 text-xs text-[var(--cv-critical-fg)]"
        >
          Failed to send reply: {sendError} Your draft text remains intact.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
        <p className="text-xs text-[var(--cv-ink-tertiary)]">
          Replies append chronologically to this thread once confirmed by the
          server.
        </p>
        <button
          type="button"
          disabled={isReadOnly || isSending || !isSendable}
          aria-busy={isSending}
          onClick={onSendReply}
          className="cv-btn-primary px-4 py-2 text-xs"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isSending ? "Sending..." : "Send Response"}</span>
        </button>
      </div>
    </section>
  );
}
