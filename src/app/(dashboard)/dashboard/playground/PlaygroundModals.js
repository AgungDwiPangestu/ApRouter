"use client";

import { useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Modal, Button, Toggle } from "@/shared/components";
import {
  DEFAULT_SETTINGS,
  SYSTEM_PRESETS,
  buildExportBody,
  relativeTime,
  renderCurl,
  renderJavaScript,
  renderMarkdownConversation,
  renderPython,
} from "./playgroundUtils";

/* ---------------- History Modal ---------------- */
export function HistoryModal({
  isOpen,
  onClose,
  conversations,
  activeId,
  onSelect,
  onNewChat,
  onDuplicate,
  onDelete,
  onRename,
  onClearAll,
}) {
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState("");
  const [editTitle, setEditTitle] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...conversations].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (!q) return sorted;
    return sorted.filter(
      (c) =>
        (c.title || "").toLowerCase().includes(q) ||
        (c.modelValue || "").toLowerCase().includes(q) ||
        (c.messages || []).some((m) => String(m.content || "").toLowerCase().includes(q))
    );
  }, [conversations, query]);

  const commitRename = (id) => {
    if (editTitle.trim()) onRename?.(id, editTitle.trim());
    setEditingId("");
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Conversations" size="lg">
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-text-muted">
              search
            </span>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chats..."
              className="w-full h-9 pl-9 pr-3 rounded-full lg-inset text-sm text-text-main focus:outline-none focus:ring-2 focus:ring-brand-500/30"
            />
          </div>
          <Button size="sm" icon="add" onClick={() => { onNewChat(); onClose(); }}>
            New Chat
          </Button>
          {conversations.length > 0 && (
            <Button size="sm" variant="ghost" icon="delete_sweep" onClick={onClearAll}>
              Clear All
            </Button>
          )}
        </div>

        <div className="flex flex-col gap-2 max-h-[55vh] overflow-y-auto custom-scrollbar">
          {filtered.length === 0 ? (
            <p className="text-sm text-text-muted text-center py-8">No conversations found.</p>
          ) : (
            filtered.map((conv) => {
              const isActive = conv.id === activeId;
              const isEditing = editingId === conv.id;
              return (
                <div
                  key={conv.id}
                  className={`flex items-center gap-2 rounded-2xl border p-3 transition-colors ${
                    isActive
                      ? "border-primary/45 bg-primary/10"
                      : "border-border bg-surface-2 hover:bg-surface-3"
                  }`}
                >
                  {isEditing ? (
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onBlur={() => commitRename(conv.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitRename(conv.id);
                        if (e.key === "Escape") setEditingId("");
                      }}
                      autoFocus
                      className="flex-1 h-8 px-3 rounded-lg lg-inset text-sm text-text-main focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(conv.id);
                        onClose();
                      }}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-text-main truncate">
                          {conv.title || "New chat"}
                        </span>
                        <span className="text-[11px] text-text-muted shrink-0">
                          {relativeTime(conv.updatedAt)}
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted truncate mt-0.5 font-mono">
                        {conv.modelValue || "No model"} · {(conv.messages || []).length} msgs
                      </p>
                    </button>
                  )}

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title="Rename"
                      onClick={() => {
                        setEditingId(conv.id);
                        setEditTitle(conv.title || "");
                      }}
                      className="p-1.5 rounded-full text-text-muted hover:text-text-main hover:bg-surface-2 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px]">edit</span>
                    </button>
                    <button
                      type="button"
                      title="Duplicate"
                      onClick={() => onDuplicate(conv.id)}
                      className="p-1.5 rounded-full text-text-muted hover:text-text-main hover:bg-surface-2 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px]">content_copy</span>
                    </button>
                    <button
                      type="button"
                      title="Delete"
                      onClick={() => onDelete(conv.id)}
                      className="p-1.5 rounded-full text-text-muted hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px]">delete</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}

HistoryModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  conversations: PropTypes.array.isRequired,
  activeId: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  onNewChat: PropTypes.func.isRequired,
  onDuplicate: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  onRename: PropTypes.func.isRequired,
  onClearAll: PropTypes.func.isRequired,
};

/* ---------------- Settings Modal ---------------- */
const MAX_TOKEN_PRESETS = [1024, 4096, 8192, 16384];
const REASONING_LEVELS = ["off", "low", "medium", "high"];

export function SettingsModal({
  isOpen,
  onClose,
  settings,
  onChange,
  searchProviders = [],
}) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Generation & Playground Settings"
      size="lg"
      footer={
        <div className="flex w-full items-center justify-between">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onChange({ ...DEFAULT_SETTINGS })}
          >
            Reset Defaults
          </Button>
          <Button onClick={onClose}>Done</Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        {/* System Prompt */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <label className="text-sm font-semibold text-text-main">System Prompt</label>
            <div className="flex flex-wrap gap-1.5">
              {SYSTEM_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onChange({ ...settings, system: preset.prompt })}
                  className="px-2.5 py-1 rounded-full text-[11px] font-medium border border-border bg-surface-2 hover:bg-surface-3 text-text-main transition-colors cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <textarea
            value={settings.system}
            onChange={(e) => onChange({ ...settings, system: e.target.value })}
            placeholder="Optional system instructions applied at the start of every turn..."
            rows={4}
            className="w-full rounded-2xl lg-inset p-3 text-sm text-text-main placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-brand-500/30 custom-scrollbar"
          />
        </div>

        {/* Temperature & Top P */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5 p-3.5 rounded-2xl border border-border bg-surface-2">
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="text-text-main">Temperature</span>
              <span className="font-mono text-primary">{settings.temperature}</span>
            </div>
            <input
              type="range"
              min="0"
              max="2"
              step="0.1"
              value={settings.temperature}
              onChange={(e) => onChange({ ...settings, temperature: Number(e.target.value) })}
              className="accent-[#e56a4a]"
            />
          </div>

          <div className="flex flex-col gap-1.5 p-3.5 rounded-2xl border border-border bg-surface-2">
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="text-text-main">Top P</span>
              <span className="font-mono text-primary">{settings.topP || "1"}</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={Number(settings.topP || 1)}
              onChange={(e) => onChange({ ...settings, topP: e.target.value })}
              className="accent-[#e56a4a]"
            />
          </div>
        </div>

        {/* Max Tokens & Reasoning */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-2 p-3.5 rounded-2xl border border-border bg-surface-2">
            <span className="text-xs font-medium text-text-main">Max Output Tokens</span>
            <div className="flex flex-wrap gap-1.5">
              {MAX_TOKEN_PRESETS.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => onChange({ ...settings, maxTokens: val })}
                  className={`px-2.5 py-1 rounded-full text-xs font-mono cursor-pointer transition-colors ${
                    settings.maxTokens === val
                      ? "bg-primary text-white"
                      : "bg-bg border border-border text-text-muted hover:text-text-main"
                  }`}
                >
                  {val}
                </button>
              ))}
            </div>
            <input
              type="number"
              min="64"
              max="128000"
              value={settings.maxTokens}
              onChange={(e) => onChange({ ...settings, maxTokens: Number(e.target.value) || 4096 })}
              className="h-8 px-3 rounded-lg lg-inset text-xs font-mono text-text-main focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-2 p-3.5 rounded-2xl border border-border bg-surface-2">
            <span className="text-xs font-medium text-text-main">Thinking / Reasoning Effort</span>
            <div className="grid grid-cols-4 gap-1.5">
              {REASONING_LEVELS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => onChange({ ...settings, reasoningEffort: lvl })}
                  className={`py-1.5 rounded-full text-xs font-medium capitalize cursor-pointer transition-colors ${
                    settings.reasoningEffort === lvl
                      ? "bg-primary text-white"
                      : "bg-bg border border-border text-text-muted hover:text-text-main"
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-text-muted">
              Sends <code>reasoning_effort</code> to thinking-capable models.
            </p>
          </div>
        </div>

        {/* Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex items-center justify-between p-3 rounded-2xl border border-border bg-surface-2">
            <div>
              <p className="text-xs font-semibold text-text-main">Stream SSE</p>
              <p className="text-[11px] text-text-muted">Live token-by-token streaming</p>
            </div>
            <Toggle
              size="sm"
              checked={settings.stream}
              onChange={(v) => onChange({ ...settings, stream: v })}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-2xl border border-border bg-surface-2">
            <div>
              <p className="text-xs font-semibold text-text-main">JSON Mode</p>
              <p className="text-[11px] text-text-muted">Force json_object response_format</p>
            </div>
            <Toggle
              size="sm"
              checked={settings.jsonMode}
              onChange={(v) => onChange({ ...settings, jsonMode: v })}
            />
          </div>

          <div className="flex items-center justify-between p-3 rounded-2xl border border-border bg-surface-2">
            <div>
              <p className="text-xs font-semibold text-text-main">AI Helper</p>
              <p className="text-[11px] text-text-muted">Auto-title &amp; follow-up chips</p>
            </div>
            <Toggle
              size="sm"
              checked={settings.aiHelper}
              onChange={(v) => onChange({ ...settings, aiHelper: v })}
            />
          </div>

          <div className="flex flex-col gap-1.5 p-3 rounded-2xl border border-border bg-surface-2">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-text-main">Web Search Grounding</p>
                <p className="text-[11px] text-text-muted">
                  {searchProviders.length > 0 ? "Uses /v1/search before turn" : "No search provider active"}
                </p>
              </div>
              <Toggle
                size="sm"
                disabled={searchProviders.length === 0}
                checked={settings.webSearchEnabled}
                onChange={(v) => onChange({ ...settings, webSearchEnabled: v })}
              />
            </div>
            {searchProviders.length > 0 && (
              <select
                value={settings.webSearchProvider || searchProviders[0]?.id || ""}
                onChange={(e) => onChange({ ...settings, webSearchProvider: e.target.value })}
                className="h-8 px-2 rounded-lg lg-inset text-xs text-text-main focus:outline-none"
              >
                {searchProviders.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name} ({sp.id})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

SettingsModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  settings: PropTypes.object.isRequired,
  onChange: PropTypes.func.isRequired,
  searchProviders: PropTypes.array,
};

/* ---------------- Export & API Inspector Modal ---------------- */
export function ExportApiModal({
  isOpen,
  onClose,
  conversation,
  modelValue,
  settings,
  lastCapture,
}) {
  const [tab, setTab] = useState("curl"); // "curl" | "js" | "python" | "payload" | "response"
  const [copied, setCopied] = useState(false);

  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:20127";
  const exportBody = useMemo(
    () =>
      buildExportBody({
        modelValue: modelValue || conversation?.modelValue || "",
        messages: conversation?.messages || [],
        settings,
      }),
    [modelValue, conversation, settings]
  );

  const contentMap = useMemo(() => {
    const lastAssistant = [...(conversation?.messages || [])]
      .reverse()
      .find((m) => m.role === "assistant" && m.meta);
    return {
      curl: renderCurl(exportBody, origin),
      js: renderJavaScript(exportBody, origin),
      python: renderPython(exportBody, origin),
      payload: JSON.stringify(lastCapture?.body || exportBody, null, 2),
      response: JSON.stringify(
        lastAssistant
          ? {
              modelRequested: lastAssistant.modelValue,
              modelServed: lastAssistant.meta?.responseModel || lastAssistant.modelValue,
              status: lastAssistant.status,
              meta: lastAssistant.meta,
            }
          : { info: "Send a message first to inspect live response telemetry." },
        null,
        2
      ),
    };
  }, [exportBody, origin, lastCapture, conversation]);

  const activeText = contentMap[tab] || "";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  const handleDownload = (ext, bodyText) => {
    const blob = new Blob([bodyText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aprouter-chat.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="API Inspector & Export" size="full">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "curl", label: "cURL" },
              { id: "js", label: "JavaScript" },
              { id: "python", label: "Python" },
              { id: "payload", label: "Request JSON" },
              { id: "response", label: "Response Telemetry" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                  tab === item.id
                    ? "bg-primary text-white"
                    : "bg-surface-2 text-text-muted hover:text-text-main"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              icon="download"
              onClick={() => handleDownload("md", renderMarkdownConversation(conversation))}
            >
              Export .md
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon="download"
              onClick={() => handleDownload("json", JSON.stringify(conversation || {}, null, 2))}
            >
              Export .json
            </Button>
            <Button size="sm" icon={copied ? "check" : "content_copy"} onClick={handleCopy}>
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>

        <pre className="p-4 rounded-2xl bg-[#141416] text-zinc-100 border border-white/10 text-xs font-mono overflow-x-auto max-h-[55vh] custom-scrollbar">
          {activeText}
        </pre>
      </div>
    </Modal>
  );
}

ExportApiModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  conversation: PropTypes.object,
  modelValue: PropTypes.string,
  settings: PropTypes.object.isRequired,
  lastCapture: PropTypes.object,
};
