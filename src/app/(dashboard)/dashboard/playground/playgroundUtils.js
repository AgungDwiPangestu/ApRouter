export const STORAGE_KEYS = {
  conversations: "aprouter.playground.conversations.v1",
  activeId: "aprouter.playground.activeId.v1",
  settings: "aprouter.playground.settings.v1",
  favorites: "aprouter.playground.favorites.v1",
  compareModels: "aprouter.playground.compareModels.v1",
};

export const MAX_CONVERSATIONS = 50;
export const MAX_MESSAGES_PER_CONVERSATION = 200;
export const MAX_REASONING_CHARS = 8000;

export const SYSTEM_PRESETS = [
  { id: "default", label: "Default", prompt: "" },
  {
    id: "coding",
    label: "Coding Assistant",
    prompt: "You are an expert software engineer. Provide accurate, concise, production-ready code with clear explanations of key trade-offs.",
  },
  {
    id: "concise",
    label: "Concise",
    prompt: "Answer directly and concisely. Skip filler, use bullet points where helpful, and highlight the key takeaway first.",
  },
  {
    id: "translator",
    label: "Translator (ID/EN)",
    prompt: "Translate naturally and accurately between Indonesian and English while preserving tone, formatting, and technical terms.",
  },
  {
    id: "debugger",
    label: "Debugger",
    prompt: "Analyze errors systematically: identify root causes, verify assumptions, and propose minimal, safe fixes.",
  },
];

export const SLASH_COMMANDS = [
  { command: "/new", label: "New chat", desc: "Start a fresh conversation", icon: "add_comment" },
  { command: "/clear", label: "Clear messages", desc: "Clear messages in current chat", icon: "delete_sweep" },
  { command: "/think", label: "Toggle Think", desc: "Cycle reasoning effort (off / high)", icon: "neurology" },
  { command: "/compare", label: "Toggle Compare", desc: "Switch between Single & Compare mode", icon: "compare_arrows" },
  { command: "/search", label: "Toggle Web Search", desc: "Ground next reply with ApRouter Web Search", icon: "travel_explore" },
  { command: "/export", label: "Export / API Code", desc: "View cURL, JS, Python & JSON payload", icon: "code" },
  { command: "/system", label: "System Prompt", desc: "Open generation & system settings", icon: "tune" },
];

export const DEFAULT_SETTINGS = {
  system: "",
  temperature: 0.7,
  topP: "1",
  maxTokens: 4096,
  stream: true,
  reasoningEffort: "off", // "off" | "low" | "medium" | "high"
  jsonMode: false,
  aiHelper: true,
  webSearchEnabled: false,
  webSearchProvider: "",
};

export function createId(prefix = "pg") {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export function clamp(value, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, num));
}

export function normalizeSettings(raw = {}) {
  const s = raw && typeof raw === "object" ? raw : {};
  const effort = ["off", "low", "medium", "high"].includes(s.reasoningEffort)
    ? s.reasoningEffort
    : s.think
      ? "high"
      : "off";
  return {
    system: typeof s.system === "string" ? s.system : DEFAULT_SETTINGS.system,
    temperature: clamp(s.temperature ?? DEFAULT_SETTINGS.temperature, 0, 2),
    topP: s.topP === "" ? "" : String(clamp(s.topP ?? DEFAULT_SETTINGS.topP, 0, 1)),
    maxTokens: Math.round(clamp(s.maxTokens ?? DEFAULT_SETTINGS.maxTokens, 64, 128000)),
    stream: s.stream !== false,
    reasoningEffort: effort,
    jsonMode: s.jsonMode === true,
    aiHelper: s.aiHelper !== false,
    webSearchEnabled: s.webSearchEnabled === true,
    webSearchProvider: typeof s.webSearchProvider === "string" ? s.webSearchProvider : "",
  };
}

export function textValue(value) {
  if (typeof value === "string") return value;
  if (value == null) return "";
  if (Array.isArray(value)) return value.map(textValue).filter(Boolean).join("\n");
  if (typeof value === "object") {
    if (typeof value.text === "string") return value.text;
    if (typeof value.message === "string") return value.message;
    if (typeof value.error === "string") return value.error;
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function loadFromStorage(key, fallback) {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = globalThis.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function saveToStorage(key, value) {
  if (typeof window === "undefined") return true;
  try {
    globalThis.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function sanitizeConversationForStorage(conv) {
  const messages = Array.isArray(conv?.messages)
    ? conv.messages.slice(-MAX_MESSAGES_PER_CONVERSATION).map((m) => ({
        ...m,
        reasoning: typeof m.reasoning === "string" ? m.reasoning.slice(0, MAX_REASONING_CHARS) : "",
        // Keep image attachments bounded in localStorage
        attachments: Array.isArray(m.attachments) ? m.attachments.slice(0, 6) : undefined,
      }))
    : [];
  return {
    id: conv.id || createId("conv"),
    title: conv.title || "New chat",
    modelValue: conv.modelValue || "",
    modelLabel: conv.modelLabel || "",
    createdAt: conv.createdAt || Date.now(),
    updatedAt: conv.updatedAt || Date.now(),
    messages,
  };
}

export function buildUserMessageContent(message) {
  const baseText = textValue(message.content).trim();
  const attachments = Array.isArray(message.attachments) ? message.attachments : [];
  const searchBlock = message.searchContext ? `\n\n${message.searchContext}` : "";

  const textAttachments = attachments
    .filter((a) => a?.kind === "text" && typeof a.textContent === "string")
    .map((a) => `\n\n--- Attached file: ${a.name} ---\n\`\`\`\n${a.textContent.slice(0, 24000)}\n\`\`\``)
    .join("");

  const combinedText = `${baseText}${textAttachments}${searchBlock}`.trim();
  const imageAttachments = attachments.filter((a) => a?.kind === "image" && a.dataUrl);

  if (imageAttachments.length === 0) {
    return combinedText;
  }

  const parts = [];
  if (combinedText) parts.push({ type: "text", text: combinedText });
  for (const img of imageAttachments) {
    parts.push({ type: "image_url", image_url: { url: img.dataUrl } });
  }
  return parts;
}

export function toRequestMessages(messages = [], system = "") {
  const result = [];
  if (system && system.trim()) {
    result.push({ role: "system", content: system.trim() });
  }
  for (const msg of messages) {
    if (!msg || (msg.role !== "user" && msg.role !== "assistant")) continue;
    if (msg.status === "error" && !msg.content) continue;
    const content = msg.role === "user" ? buildUserMessageContent(msg) : textValue(msg.content);
    if (typeof content === "string" && !content.trim()) continue;
    if (Array.isArray(content) && content.length === 0) continue;
    result.push({ role: msg.role, content });
  }
  return result;
}

export function buildTurnBody({ modelValue, messages, settings }) {
  const normalized = normalizeSettings(settings);
  const body = {
    model: modelValue || "",
    messages: toRequestMessages(messages, normalized.system),
    stream: normalized.stream,
    temperature: normalized.temperature,
    max_tokens: normalized.maxTokens,
  };
  const topP = Number.parseFloat(normalized.topP);
  if (Number.isFinite(topP) && topP !== 1) {
    body.top_p = clamp(topP, 0, 1);
  }
  if (normalized.reasoningEffort && normalized.reasoningEffort !== "off") {
    body.reasoning_effort = normalized.reasoningEffort;
  }
  if (normalized.jsonMode) {
    body.response_format = { type: "json_object" };
  }
  return body;
}

export function buildExportBody({ modelValue, messages, settings }) {
  const body = buildTurnBody({ modelValue, messages, settings });
  if (!body.messages.some((m) => m.role === "user")) {
    body.messages = [...body.messages, { role: "user", content: "Hello" }];
  }
  if (!body.model) body.model = "YOUR_MODEL_OR_COMBO";
  return body;
}

export function renderCurl(body, origin = "http://localhost:20127") {
  const payload = JSON.stringify(body, null, 2).replace(/'/g, "'\\''");
  return `curl ${origin}/v1/chat/completions \\
  -H "Authorization: Bearer $APROUTER_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '${payload}'`;
}

export function renderJavaScript(body, origin = "http://localhost:20127") {
  const formatted = JSON.stringify(body, null, 2).replace(/\n/g, "\n  ");
  return `const res = await fetch("${origin}/v1/chat/completions", {
  method: "POST",
  headers: {
    "Authorization": \`Bearer \${process.env.APROUTER_API_KEY}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify(${formatted}),
});
const data = await res.json();
console.log(data);`;
}

export function renderPython(body, origin = "http://localhost:20127") {
  return `import json, os, requests

payload = json.loads(${JSON.stringify(JSON.stringify(body, null, 2))})

res = requests.post(
    "${origin}/v1/chat/completions",
    headers={"Authorization": f"Bearer {os.environ.get('APROUTER_API_KEY', '')}"},
    json=payload,
)
print(res.json())`;
}

export function renderMarkdownConversation(conv) {
  const lines = [`# ${conv?.title || "ApRouter Chat"}`, ""];
  if (conv?.modelValue) {
    lines.push(`> Model: \`${conv.modelValue}\``, "");
  }
  for (const msg of conv?.messages || []) {
    const label = msg.role === "user" ? "## User" : `## Assistant (${msg.meta?.responseModel || msg.modelName || "model"})`;
    lines.push(label, "");
    if (msg.reasoning) {
      lines.push("<details><summary>Thinking</summary>", "", msg.reasoning, "", "</details>", "");
    }
    lines.push(textValue(msg.content) || "_(empty)_", "");
  }
  return lines.join("\n");
}

export function fallbackTitle(text = "") {
  const clean = textValue(text).replace(/\s+/g, " ").trim();
  if (!clean) return "New chat";
  const words = clean.split(" ").slice(0, 7).join(" ");
  const title = words.length > 52 ? `${words.slice(0, 52).trimEnd()}…` : words;
  return title.charAt(0).toUpperCase() + title.slice(1);
}

export function parseFollowUps(raw) {
  if (typeof raw !== "string" || !raw.trim()) return [];
  const cleaned = raw.replace(/```[a-z]*\s*/gi, "").replace(/```/g, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => typeof item === "string")
      .map((item) => item.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(0, 3);
  } catch {
    return [];
  }
}

export function formatLatency(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(2)}s`;
}

export function buildMetaParts(meta) {
  if (!meta) return [];
  const parts = [];
  const total = formatLatency(meta.latencyMs);
  if (total) parts.push(total);
  const ttft = formatLatency(meta.firstTokenMs);
  if (ttft) parts.push(`TTFT ${ttft}`);
  const promptTok = meta.usage?.prompt_tokens ?? meta.usage?.input_tokens;
  const compTok = meta.usage?.completion_tokens ?? meta.usage?.output_tokens;
  if (Number.isFinite(promptTok)) parts.push(`${promptTok.toLocaleString("en-US")} in`);
  if (Number.isFinite(compTok)) {
    parts.push(`${compTok.toLocaleString("en-US")} out`);
  } else if (Number.isFinite(meta.usage?.total_tokens)) {
    parts.push(`${meta.usage.total_tokens.toLocaleString("en-US")} tok`);
  }
  if (meta.finishReason) parts.push(meta.finishReason);
  if (meta.responseModel && meta.responseModel !== meta.requestedModel) {
    parts.push(`served: ${meta.responseModel}`);
  }
  if (meta.stopped) parts.push("stopped");
  return parts;
}

export function relativeTime(timestamp, now = Date.now()) {
  const delta = now - Number(timestamp || 0);
  if (!Number.isFinite(delta) || delta < 0) return "just now";
  const mins = Math.floor(delta / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

export function nextActiveId(conversations, removedId) {
  const remaining = conversations.filter((c) => c.id !== removedId);
  return remaining[0]?.id || "";
}
