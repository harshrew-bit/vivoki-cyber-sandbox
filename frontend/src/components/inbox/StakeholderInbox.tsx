"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import type { ThreadId } from "@/lib/api/types";
import { useAttemptStore } from "@/lib/state/attempt-store";
import {
  buildHydratedThreadMap,
  isReplyTextSendable,
  mergeScenarioAndHydratedThreads,
} from "./inbox-helpers";
import { ThreadDetail } from "./ThreadDetail";
import { ThreadList } from "./ThreadList";

export function StakeholderInbox() {
  const { state, isReadOnly, createInboxReply } = useAttemptStore();
  const { scenario, attempt } = state;

  const [selectedThreadId, setSelectedThreadId] = useState<ThreadId>("dpo_legal");
  const [draftsByThreadId, setDraftsByThreadId] = useState<
    Partial<Record<ThreadId, string>>
  >({});
  const [sendingByThreadId, setSendingByThreadId] = useState<
    Partial<Record<ThreadId, boolean>>
  >({});
  const sendingLockRef = useRef<Partial<Record<ThreadId, boolean>>>({});
  const [sendErrors, setSendErrors] = useState<
    Partial<Record<ThreadId, string>>
  >({});

  const hydratedMap = useMemo(
    () => buildHydratedThreadMap(attempt?.inbox_threads ?? []),
    [attempt?.inbox_threads],
  );

  const mergedThreads = useMemo(
    () =>
      mergeScenarioAndHydratedThreads(
        scenario?.inbox_threads ?? [],
        hydratedMap,
      ),
    [scenario?.inbox_threads, hydratedMap],
  );

  const handleChangeDraft = useCallback(
    (threadId: ThreadId, nextText: string) => {
      setSendErrors((prev) => {
        const next = { ...prev };
        delete next[threadId];
        return next;
      });
      setDraftsByThreadId((prev) => {
        const next = { ...prev };
        if (nextText === "") {
          delete next[threadId];
        } else {
          next[threadId] = nextText;
        }
        return next;
      });
    },
    [],
  );

  const handleSendReply = useCallback(
    async (threadId: ThreadId) => {
      if (isReadOnly || sendingLockRef.current[threadId]) {
        return;
      }
      const draft = draftsByThreadId[threadId] ?? "";
      if (!isReplyTextSendable(draft)) {
        return;
      }

      sendingLockRef.current[threadId] = true;
      setSendingByThreadId((prev) => ({ ...prev, [threadId]: true }));
      setSendErrors((prev) => {
        const next = { ...prev };
        delete next[threadId];
        return next;
      });

      try {
        await createInboxReply(threadId, draft);
        setDraftsByThreadId((prev) => {
          const next = { ...prev };
          delete next[threadId];
          return next;
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unable to send reply.";
        setSendErrors((prev) => ({ ...prev, [threadId]: message }));
      } finally {
        sendingLockRef.current[threadId] = false;
        setSendingByThreadId((prev) => ({ ...prev, [threadId]: false }));
      }
    },
    [createInboxReply, draftsByThreadId, isReadOnly],
  );

  if (!scenario || !attempt || mergedThreads.length === 0) {
    return null;
  }

  const activeThread =
    mergedThreads.find((t) => t.threadId === selectedThreadId) ?? mergedThreads[0];
  if (!activeThread) {
    return null;
  }

  const repliedCount = mergedThreads.filter((t) => t.status === "replied").length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-4 shadow-[var(--cv-shadow-hairline)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
            Stakeholder Inbox
          </p>
          <p className="mt-0.5 text-xs text-[var(--cv-ink-secondary)]">
            Respond separately to Legal/DPO, Enterprise Client Security, and Growth
            Marketing using verified facts, explicit unknowns, and next-step
            ownership.
          </p>
        </div>
        <span className="self-start rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] px-2.5 py-1 font-mono text-xs text-[var(--cv-ink-primary)] tabular-nums sm:self-center">
          {repliedCount} / {mergedThreads.length} threads replied
        </span>
      </div>

      <div className="grid gap-5 lg:grid-cols-[310px_minmax(0,1fr)] lg:items-start">
        <ThreadList
          threads={mergedThreads}
          selectedThreadId={activeThread.threadId}
          draftsByThreadId={draftsByThreadId}
          onSelectThread={setSelectedThreadId}
        />

        <ThreadDetail
          thread={activeThread}
          draftText={draftsByThreadId[activeThread.threadId] ?? ""}
          isSending={Boolean(sendingByThreadId[activeThread.threadId])}
          isReadOnly={isReadOnly}
          sendError={sendErrors[activeThread.threadId] ?? null}
          onChangeDraft={(next) => handleChangeDraft(activeThread.threadId, next)}
          onSendReply={() => void handleSendReply(activeThread.threadId)}
        />
      </div>
    </div>
  );
}
