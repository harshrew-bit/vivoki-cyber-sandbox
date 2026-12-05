import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export interface EvidenceMarkdownProps {
  content: string;
}

function sanitizeHref(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) {
    return "";
  }
  if (trimmed.startsWith("#")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed, "https://cloudvault.invalid");
    if (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      parsed.protocol === "mailto:"
    ) {
      return trimmed;
    }
  } catch {
    return "";
  }
  return "";
}

/**
 * Renders candidate-facing Markdown safely without HTML execution.
 * Raw HTML nodes are stripped/ignored by react-markdown (no rehype-raw),
 * and link protocols are allowlisted.
 */
export function EvidenceMarkdown({ content }: EvidenceMarkdownProps) {
  return (
    <div className="space-y-4 text-sm leading-relaxed text-[var(--cv-ink-primary)]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={sanitizeHref}
        components={{
          h1: ({ children }) => (
            <h3 className="border-b border-[var(--cv-border)] pb-2 text-base font-semibold tracking-tight text-[var(--cv-ink-primary)]">
              {children}
            </h3>
          ),
          h2: ({ children }) => (
            <h4 className="mt-5 border-b border-[var(--cv-border)] pb-1.5 text-sm font-semibold tracking-tight text-[var(--cv-ink-primary)]">
              {children}
            </h4>
          ),
          h3: ({ children }) => (
            <h5 className="mt-4 text-xs font-semibold uppercase tracking-[0.05em] text-[var(--cv-ink-secondary)]">
              {children}
            </h5>
          ),
          p: ({ children }) => (
            <p className="text-sm leading-relaxed text-[var(--cv-ink-secondary)]">
              {children}
            </p>
          ),
          ul: ({ children }) => (
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-[var(--cv-ink-secondary)]">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-[var(--cv-ink-secondary)]">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          hr: () => <hr className="border-[var(--cv-border)]" />,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)]/60 py-1.5 pl-3.5 text-xs italic text-[var(--cv-ink-secondary)]">
              {children}
            </blockquote>
          ),
          a: ({ href, children }) =>
            href ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-[var(--cv-border-strong)] underline-offset-2 hover:text-[var(--cv-ink-primary)]"
              >
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          code: ({ className, children, ...props }) => {
            const isBlock = Boolean(className?.includes("language-"));
            if (isBlock) {
              return (
                <code
                  className={`font-mono text-xs leading-relaxed text-[var(--cv-ink-primary)] ${className ?? ""}`}
                  {...props}
                >
                  {children}
                </code>
              );
            }
            return (
              <code
                className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-1 py-0.5 font-mono text-xs text-[var(--cv-ink-primary)]"
                {...props}
              >
                {children}
              </code>
            );
          },
          pre: ({ children }) => (
            <pre className="overflow-x-auto rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] p-3.5 font-mono text-xs leading-relaxed text-[var(--cv-ink-primary)]">
              {children}
            </pre>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)]">
              <table className="w-full border-collapse text-left text-xs">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="border-b border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] text-[11px] uppercase tracking-[0.06em] text-[var(--cv-ink-tertiary)]">
              {children}
            </thead>
          ),
          tbody: ({ children }) => (
            <tbody className="divide-y divide-[var(--cv-border)] bg-[color-mix(in_srgb,var(--cv-surface-muted)_70%,transparent)]">
              {children}
            </tbody>
          ),
          tr: ({ children }) => (
            <tr className="transition-colors hover:bg-[var(--cv-surface-subtle)]">
              {children}
            </tr>
          ),
          th: ({ children }) => (
            <th className="px-3.5 py-2.5 font-semibold text-[var(--cv-ink-secondary)]">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-3.5 py-2.5 align-top font-mono text-[12px] text-[var(--cv-ink-secondary)] tabular-nums">
              {children}
            </td>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
