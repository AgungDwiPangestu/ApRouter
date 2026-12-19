"use client";

import { useState } from "react";
import PropTypes from "prop-types";
import PlaygroundMarkdown from "./PlaygroundMarkdown";
import { buildMetaParts, formatLatency, textValue } from "./playgroundUtils";

export default function PlaygroundMessage({
  message,
  isLastAssistant,
  isStreaming,
  onRetry,
  onDelete,
  onFollowUpClick,
}) {
  const [showRaw, setShowRaw] = useState(false);
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const isUser = message.role === "user";
  const isError = message.status === "error";
  const content = textValue(message.content);
  const reasoning = textValue(message.reasoning);
  const metaParts = !isUser ? buildMetaParts(message.meta) : [];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content || message.error || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  if (isUser) {
    return (
      <div className="group flex w-full justify-end">
        <div className="max-w-[min(88%,44rem)] flex flex-col items-end gap-1.5">
          <div className="rounded-3xl bg-surface-2 border border-border px-4 py-3 text-text-main shadow-sm">
            {Array.isArray(message.attachments) && message.attachments.length > 0 && (
              <div className="mb-2.5 flex flex-wrap gap-2">
                {message.attachments.map((att) =>
                  att.kind === "image" && att.dataUrl ? (
                    <a
                      key={att.id}
                      href={att.dataUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="overflow-hidden rounded-xl border border-border bg-bg block"
                    >
                      <img
                        src={att.dataUrl}
                        alt={att.name}
                        className="h-24 w-24 object-cover"
                        loading="lazy"
                      />
                    </a>
                  ) : (
                    <span
                      key={att.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-bg border border-border text-xs text-text-muted"
                    >
                      <span className="material-symbols-outlined text-[14px]">description</span>
                      <span className="max-w-[160px] truncate">{att.name}</span>
                    </span>
                  )
                )}
              </div>
            )}

            {content ? (
              <div className="whitespace-pre-wrap break-words text-[14.5px] leading-6">
                {content}
              </div>
            ) : null}

            {Array.isArray(message.searchSources) && message.searchSources.length > 0 && (
              <div className="mt-2 pt-2 border-t border-border/60 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] text-primary font-medium">
                  <span className="material-symbols-outlined text-[13px]">travel_explore</span>
                  Web Grounded:
                </span>
                {message.searchSources.slice(0, 4).map((src, idx) => (
                  <a
                    key={`${src.url}-${idx}`}
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    title={src.title || src.url}
                    className="text-[11px] px-2 py-0.5 rounded-full bg-bg border border-border text-text-muted hover:text-primary truncate max-w-[180px]"
                  >
                    {src.title || src.url}
                  </a>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity pr-1">
            <ActionBtn icon={copied ? "check" : "content_copy"} title="Copy" onClick={handleCopy} />
            {onDelete && !isStreaming && (
              <ActionBtn icon="delete" title="Delete message" onClick={() => onDelete(message.id)} />
            )}
          </div>
        </div>
      </div>
    );
  }

  // Assistant turn
  const thinkingStillStreaming = message.status === "streaming" && Boolean(reasoning) && !content;
  const thinkingDuration = formatLatency(message.thinkingMs);

  return (
    <div className="group flex w-full justify-start">
      <div className="w-full max-w-[min(100%,48rem)] flex flex-col gap-2">
        {/* Header line */}
        <div className="flex items-center gap-2 text-xs text-text-muted">
          <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary/15 text-primary">
            <span className="material-symbols-outlined text-[13px]">
              {message.isCombo ? "layers" : "smart_toy"}
            </span>
          </span>
          <span className="font-semibold text-text-main">
            {message.modelName || message.modelValue || "Assistant"}
          </span>
          {message.meta?.responseModel && message.meta.responseModel !== message.modelValue && (
            <span className="px-1.5 py-0.5 rounded bg-surface-2 font-mono text-[10px]">
              {message.meta.responseModel}
            </span>
          )}
          {message.status === "streaming" && (
            <span className="inline-flex items-center gap-1 text-[11px] text-primary">
              <span className="size-1.5 rounded-full bg-primary animate-pulse" />
              streaming
            </span>
          )}
        </div>

        {/* Collapsible Thinking block */}
        {reasoning && (
          <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] overflow-hidden">
            <button
              type="button"
              onClick={() => setThinkingOpen((v) => !v)}
              className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-xs font-medium text-amber-700 dark:text-amber-300 cursor-pointer hover:bg-amber-500/10 transition-colors"
            >
              <span className="flex items-center gap-1.5">
                <span className={`material-symbols-outlined text-[15px] ${thinkingStillStreaming ? "animate-pulse" : ""}`}>
                  neurology
                </span>
                {thinkingStillStreaming
                  ? "Thinking..."
                  : `Thought process${thinkingDuration ? ` · ${thinkingDuration}` : ""}`}
              </span>
              <span className="material-symbols-outlined text-[16px]">
                {thinkingOpen ? "expand_less" : "expand_more"}
              </span>
            </button>
            {(thinkingOpen || thinkingStillStreaming) && (
              <div className="px-3.5 pb-3 pt-1 text-xs text-text-muted whitespace-pre-wrap break-words font-mono leading-relaxed max-h-64 overflow-y-auto custom-scrollbar border-t border-amber-500/15">
                {reasoning}
              </div>
            )}
          </div>
        )}

        {/* Content / Error */}
        {isError ? (
          <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
            <div className="flex items-start gap-2">
              <span className="material-symbols-outlined text-[18px] mt-0.5 shrink-0">error</span>
              <div className="min-w-0 flex-1 break-words">
                <p className="font-semibold text-xs uppercase tracking-wider mb-1">Request Error</p>
                <p className="whitespace-pre-wrap">{message.error || content || "Failed to generate response"}</p>
              </div>
            </div>
          </div>
        ) : (
          <div className="pl-0.5">
            {showRaw ? (
              <pre className="p-3.5 rounded-2xl bg-surface-2 border border-border text-xs font-mono whitespace-pre-wrap break-words overflow-x-auto">
                {content}
              </pre>
            ) : content ? (
              <PlaygroundMarkdown content={content} />
            ) : message.status === "streaming" && !reasoning ? (
              <span className="inline-flex items-center gap-1.5 text-sm text-text-muted">
                <span className="inline-block w-2 h-4 bg-primary/70 animate-pulse rounded-sm" />
                Waiting for tokens...
              </span>
            ) : message.status === "empty" ? (
              <p className="text-xs italic text-text-muted">(Empty response)</p>
            ) : null}
          </div>
        )}

        {/* Action & Metrics bar */}
        {message.status !== "streaming" && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1">
              <ActionBtn
                icon={copied ? "check" : "content_copy"}
                label={copied ? "Copied" : "Copy"}
                onClick={handleCopy}
              />
              {content && (
                <ActionBtn
                  icon={showRaw ? "visibility" : "code"}
                  label={showRaw ? "Rendered" : "Raw"}
                  onClick={() => setShowRaw((v) => !v)}
                />
              )}
              {isLastAssistant && onRetry && !isStreaming && (
                <ActionBtn icon="refresh" label="Retry" onClick={() => onRetry(message.id)} />
              )}
              {onDelete && !isStreaming && (
                <ActionBtn icon="delete" title="Delete" onClick={() => onDelete(message.id)} />
              )}
            </div>

            {metaParts.length > 0 && (
              <div className="text-[11px] font-mono text-text-muted">
                {metaParts.join(" · ")}
              </div>
            )}
          </div>
        )}

        {/* Follow-up suggestions */}
        {isLastAssistant && Array.isArray(message.followUps) && message.followUps.length > 0 && !isStreaming && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {message.followUps.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onFollowUpClick?.(q)}
                className="text-left text-xs px-3 py-1.5 rounded-full border border-border bg-surface-2 hover:bg-surface-3 hover:border-primary/40 text-text-main transition-colors cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ActionBtn({ icon, label, title, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title || label}
      className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] text-text-muted hover:text-text-main hover:bg-surface-2 transition-colors cursor-pointer"
    >
      <span className="material-symbols-outlined text-[14px]">{icon}</span>
      {label && <span>{label}</span>}
    </button>
  );
}

ActionBtn.propTypes = {
  icon: PropTypes.string.isRequired,
  label: PropTypes.string,
  title: PropTypes.string,
  onClick: PropTypes.func.isRequired,
};

PlaygroundMessage.propTypes = {
  message: PropTypes.object.isRequired,
  isLastAssistant: PropTypes.bool,
  isStreaming: PropTypes.bool,
  onRetry: PropTypes.func,
  onDelete: PropTypes.func,
  onFollowUpClick: PropTypes.func,
};
