import React from "react";
import { Send } from "lucide-react";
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
      className="space-y-3 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]"
        >
          Compose Response to {stakeholderName}
        </label>

        <div className="flex items-center gap-3 text-xs">
          <span className="font-mono text-[var(--cv-ink-muted)] tabular-nums">
            {draftText.length} characters
          </span>
          {isReadOnly ? (
            <span className="font-mono text-[var(--cv-ink-muted)]">
              Read-only (submitted)
            </span>
          ) : isSending ? (
            <span className="font-mono text-[var(--cv-ink-primary)]">
              Sending reply...
            </span>
          ) : isDirty ? (
            <span className="font-medium text-[var(--cv-amber-ink)]">
              Unsaved draft
            </span>
          ) : latestSentReply ? (
            <span className="font-mono text-[var(--cv-ink-muted)] tabular-nums">
              {latestSentReply.submitted_at
                ? `Saved · ${formatUtcTimestamp(latestSentReply.submitted_at)}`
                : "Saved"}
            </span>
          ) : (
            <span className="text-[var(--cv-ink-muted)]">Ready</span>
          )}
        </div>
      </div>

      <textarea
        id={inputId}
        rows={6}
        value={draftText}
        disabled={isReadOnly || isSending}
        onChange={(event) => onChangeDraft(event.target.value)}
        placeholder={`Draft a structured, evidence-backed response for ${stakeholderName}...`}
        className="w-full rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] px-3 py-2 text-sm text-[var(--cv-ink-primary)] placeholder:text-[var(--cv-ink-muted)] disabled:cursor-not-allowed disabled:bg-[var(--cv-surface-muted)] disabled:opacity-75"
      />

      {hasWhitespaceOnlyInput ? (
        <p className="text-xs text-[var(--cv-amber-ink)]">
          Reply cannot be empty or whitespace-only.
        </p>
      ) : null}

      {sendError ? (
        <p role="alert" className="text-xs text-[var(--cv-crimson-ink)]">
          Failed to send reply: {sendError} Your draft text remains intact.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[var(--cv-ink-secondary)]">
          Replies append chronologically to this thread once confirmed by the
          server.
        </p>
        <button
          type="button"
          disabled={isReadOnly || isSending || !isSendable}
          aria-busy={isSending}
          onClick={onSendReply}
          className="inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] bg-[var(--cv-accent-ink)] px-4 py-2 text-xs font-medium text-[var(--cv-ink-inverse)] hover:bg-[var(--cv-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isSending ? "Sending..." : "Send Response"}</span>
        </button>
      </div>
    </section>
  );
}
