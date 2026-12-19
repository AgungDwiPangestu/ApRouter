"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Button, Badge } from "@/shared/components";
import ProviderIcon from "@/shared/components/ProviderIcon";
import { useNotificationStore } from "@/store/notificationStore";
import { AI_PROVIDERS } from "@/shared/constants/providers";
import { LIVE_CATALOG_PROVIDERS, buildModelGroups } from "@/shared/utils/selectableModels";
import ModelPickerModal from "./ModelPickerModal";
import PlaygroundMessage from "./PlaygroundMessage";
import { ExportApiModal, HistoryModal, SettingsModal } from "./PlaygroundModals";
import usePlaygroundChat from "./usePlaygroundChat";
import {
  DEFAULT_SETTINGS,
  MAX_CONVERSATIONS,
  SLASH_COMMANDS,
  STORAGE_KEYS,
  createId,
  fallbackTitle,
  loadFromStorage,
  nextActiveId,
  normalizeSettings,
  parseFollowUps,
  sanitizeConversationForStorage,
  saveToStorage,
  textValue,
} from "./playgroundUtils";

const CHAT_ENDPOINT = "/api/v1/chat/completions";

async function fileToDataUrl(file) {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

function createEmptyConversation(model) {
  const now = Date.now();
  return {
    id: createId("conv"),
    title: "New chat",
    modelValue: model?.value || "",
    modelLabel: model?.name || "",
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

export default function PlaygroundPageClient() {
  const notify = useNotificationStore();

  // Catalog & gateway state
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [combos, setCombos] = useState([]);
  const [providerGroups, setProviderGroups] = useState([]);
  const [searchProviders, setSearchProviders] = useState([]);

  // Mode & UI modals
  const [mode, setMode] = useState("single"); // "single" | "compare"
  const [pickerTarget, setPickerTarget] = useState(null); // null | "single" | "compareA" | "compareB"
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [lastCapture, setLastCapture] = useState(null);

  // Persisted settings & favorites (lazy init from localStorage, guarded by isHydrated via useSyncExternalStore)
  const isHydrated = useSyncExternalStore(() => () => {}, () => true, () => false);
  const [settings, setSettings] = useState(() =>
    normalizeSettings(loadFromStorage(STORAGE_KEYS.settings, DEFAULT_SETTINGS))
  );
  const [favorites, setFavorites] = useState(() => {
    const saved = loadFromStorage(STORAGE_KEYS.favorites, []);
    return Array.isArray(saved) ? saved : [];
  });

  // Single-mode sessions
  const [conversations, setConversations] = useState(() => {
    const saved = loadFromStorage(STORAGE_KEYS.conversations, []);
    if (Array.isArray(saved) && saved.length > 0) {
      return saved.map(sanitizeConversationForStorage);
    }
    return [createEmptyConversation(null)];
  });
  const [activeId, setActiveId] = useState(() => {
    const savedActive = loadFromStorage(STORAGE_KEYS.activeId, "");
    const saved = loadFromStorage(STORAGE_KEYS.conversations, []);
    if (Array.isArray(saved) && saved.length > 0) {
      return saved.some((c) => c.id === savedActive) ? savedActive : saved[0].id;
    }
    return "";
  });

  // Compare-mode lanes
  const [compareModels, setCompareModels] = useState(() => {
    const saved = loadFromStorage(STORAGE_KEYS.compareModels, { a: "", b: "" });
    return saved && typeof saved === "object"
      ? { a: saved.a || "", b: saved.b || "" }
      : { a: "", b: "" };
  });
  const [compareMessagesA, setCompareMessagesA] = useState([]);
  const [compareMessagesB, setCompareMessagesB] = useState([]);

  // Composer state
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);
  const transcriptRef = useRef(null);
  const helperAbortRef = useRef(null);

  useEffect(() => () => helperAbortRef.current?.abort(), []);

  // Save to localStorage
  useEffect(() => {
    if (!isHydrated) return;
    saveToStorage(STORAGE_KEYS.settings, settings);
  }, [isHydrated, settings]);

  useEffect(() => {
    if (!isHydrated) return;
    saveToStorage(STORAGE_KEYS.favorites, favorites);
  }, [isHydrated, favorites]);

  useEffect(() => {
    if (!isHydrated) return;
    const trimmed = conversations.slice(0, MAX_CONVERSATIONS).map(sanitizeConversationForStorage);
    const ok = saveToStorage(STORAGE_KEYS.conversations, trimmed);
    if (!ok) {
      // Fallback: trim oldest half if localStorage quota exceeded
      saveToStorage(STORAGE_KEYS.conversations, trimmed.slice(0, Math.max(5, Math.floor(trimmed.length / 2))));
    }
  }, [isHydrated, conversations]);

  useEffect(() => {
    if (!isHydrated || !activeId) return;
    saveToStorage(STORAGE_KEYS.activeId, activeId);
  }, [isHydrated, activeId]);

  useEffect(() => {
    if (!isHydrated) return;
    saveToStorage(STORAGE_KEYS.compareModels, compareModels);
  }, [isHydrated, compareModels]);

  // Load providers, combos, aliases, custom models, disabled models, API keys
  useEffect(() => {
    let cancelled = false;
    async function loadCatalog() {
      setLoadingCatalog(true);
      setCatalogError("");
      try {
        const [
          providersRes,
          combosRes,
          aliasesRes,
          customRes,
          disabledRes,
          nodesRes,
          keysRes,
          modelsMetaRes,
        ] = await Promise.all([
          fetch("/api/providers", { cache: "no-store" }),
          fetch("/api/combos", { cache: "no-store" }),
          fetch("/api/models/alias", { cache: "no-store" }),
          fetch("/api/models/custom", { cache: "no-store" }),
          fetch("/api/models/disabled", { cache: "no-store" }),
          fetch("/api/provider-nodes", { cache: "no-store" }),
          fetch("/api/keys", { cache: "no-store" }),
          fetch("/api/models", { cache: "no-store" }),
        ]);

        const providersData = await providersRes.json().catch(() => ({}));
        const combosData = await combosRes.json().catch(() => ({}));
        const aliasesData = await aliasesRes.json().catch(() => ({}));
        const customData = await customRes.json().catch(() => ({}));
        const disabledData = await disabledRes.json().catch(() => ({}));
        const nodesData = await nodesRes.json().catch(() => ({}));
        const keysData = await keysRes.json().catch(() => ({}));
        const modelsMetaData = await modelsMetaRes.json().catch(() => ({}));

        const connections = Array.isArray(providersData.connections) ? providersData.connections : [];
        const activeConns = connections.filter((c) => c && c.isActive !== false);

        // Pick first unrestricted active key (or first active key)
        const keysList = Array.isArray(keysData.keys) ? keysData.keys.filter((k) => k?.isActive !== false) : [];
        const chosenKey = (keysList.find((k) => !k.access?.restricted) || keysList[0])?.key || "";

        // Build capabilities lookup map from /api/models
        const capsMap = new Map();
        for (const m of modelsMetaData.models || []) {
          if (m?.routedModel && m?.caps) capsMap.set(m.routedModel, m.caps);
          if (m?.fullModel && m?.caps) capsMap.set(m.fullModel, m.caps);
        }

        // Fetch live catalogs for LIVE_CATALOG_PROVIDERS
        const liveModels = {};
        const liveTargets = activeConns.filter((c) => LIVE_CATALOG_PROVIDERS.includes(c.provider) && c.id);
        if (liveTargets.length > 0) {
          const liveResults = await Promise.all(
            liveTargets.map(async (conn) => {
              try {
                const res = await fetch(`/api/providers/${conn.id}/models`, { cache: "no-store" });
                if (!res.ok) return { provider: conn.provider, models: [] };
                const d = await res.json().catch(() => ({}));
                return { provider: conn.provider, models: Array.isArray(d.models) ? d.models : [] };
              } catch {
                return { provider: conn.provider, models: [] };
              }
            })
          );
          for (const res of liveResults) {
            if (!liveModels[res.provider]) liveModels[res.provider] = [];
            liveModels[res.provider].push(...res.models);
          }
        }

        const groupsObj = buildModelGroups({
          connections: activeConns,
          allConnections: connections,
          modelAliases: aliasesData.aliases || {},
          providerNodes: nodesData.nodes || [],
          customModels: customData.models || [],
          disabledModels: disabledData.disabled || {},
          liveModels,
        });

        const groupsList = Object.entries(groupsObj).map(([providerId, g]) => ({
          providerId,
          ...g,
          models: (g.models || [])
            .filter((m) => !m.isPlaceholder)
            .map((m) => ({
              ...m,
              caps: m.caps || capsMap.get(m.value) || null,
            })),
        })).filter((g) => g.models.length > 0);

        // Web search providers available
        const activeSearchProviders = [];
        const seenSearch = new Set();
        for (const c of activeConns) {
          const info = AI_PROVIDERS[c.provider];
          if (info?.serviceKinds?.includes("webSearch") && !seenSearch.has(c.provider)) {
            seenSearch.add(c.provider);
            activeSearchProviders.push({ id: c.provider, name: info.name || c.provider });
          }
        }
        for (const [id, info] of Object.entries(AI_PROVIDERS)) {
          if (info?.noAuth && !info?.hidden && info?.serviceKinds?.includes("webSearch") && !seenSearch.has(id)) {
            seenSearch.add(id);
            activeSearchProviders.push({ id, name: info.name || id });
          }
        }

        if (!cancelled) {
          setApiKey(chosenKey);
          setCombos(Array.isArray(combosData.combos) ? combosData.combos : []);
          setProviderGroups(groupsList);
          setSearchProviders(activeSearchProviders);
        }
      } catch (err) {
        if (!cancelled) {
          setCatalogError(err?.message || "Failed to load providers and models.");
        }
      } finally {
        if (!cancelled) setLoadingCatalog(false);
      }
    }

    loadCatalog();
    return () => {
      cancelled = true;
    };
  }, []);

  // Flat lookup map for quick resolution
  const modelMap = useMemo(() => {
    const map = new Map();
    for (const c of combos) {
      if (c?.name && (!c.kind || c.kind === "llm")) {
        map.set(c.name, {
          value: c.name,
          name: c.name,
          providerId: "combo",
          providerName: "Combo",
          isCombo: true,
        });
      }
    }
    for (const g of providerGroups) {
      for (const m of g.models || []) {
        map.set(m.value, {
          value: m.value,
          name: m.name || m.id,
          providerId: g.providerId,
          providerName: g.name,
          isCombo: false,
          caps: m.caps || null,
        });
      }
    }
    return map;
  }, [combos, providerGroups]);

  const defaultModel = useMemo(() => {
    const firstFav = favorites.find((v) => modelMap.has(v));
    if (firstFav) return modelMap.get(firstFav);
    const firstCombo = combos.find((c) => c?.name && (!c.kind || c.kind === "llm"));
    if (firstCombo) return modelMap.get(firstCombo.name);
    const firstGroup = providerGroups[0];
    if (firstGroup?.models?.[0]) return modelMap.get(firstGroup.models[0].value);
    return null;
  }, [favorites, modelMap, combos, providerGroups]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) || conversations[0] || null,
    [conversations, activeId]
  );

  const resolveModel = useCallback(
    (value) => {
      if (value && modelMap.has(value)) return modelMap.get(value);
      if (value) {
        return {
          value,
          name: value,
          providerId: value.includes("/") ? value.split("/")[0] : "custom",
          providerName: "Custom",
          isCombo: false,
        };
      }
      return defaultModel;
    },
    [modelMap, defaultModel]
  );

  const activeModel = useMemo(
    () => resolveModel(activeConversation?.modelValue),
    [resolveModel, activeConversation?.modelValue]
  );

  const compareModelA = useMemo(
    () => resolveModel(compareModels.a) || defaultModel,
    [resolveModel, compareModels.a, defaultModel]
  );

  const compareModelB = useMemo(() => {
    if (compareModels.b) return resolveModel(compareModels.b);
    // Pick a second distinct model if possible
    const allVals = Array.from(modelMap.keys());
    const alt = allVals.find((v) => v !== compareModelA?.value);
    return alt ? modelMap.get(alt) : compareModelA;
  }, [resolveModel, compareModels.b, modelMap, compareModelA]);

  // activeConversation?.modelValue resolves seamlessly to defaultModel via activeModel useMemo above.

  // Scroll transcript to bottom on new turns
  const scrollToBottom = useCallback((behavior = "smooth") => {
    const el = transcriptRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  const handleTranscriptScroll = () => {
    const el = transcriptRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 120);
  };

  // Session updaters
  const appendSingleMessages = useCallback((sessionId, newMsgs) => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id === sessionId
          ? {
              ...c,
              updatedAt: Date.now(),
              messages: [...(c.messages || []), ...newMsgs],
            }
          : c
      )
    );
  }, []);

  const patchSingleMessage = useCallback((sessionId, msgId, values) => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id === sessionId
          ? {
              ...c,
              updatedAt: Date.now(),
              messages: (c.messages || []).map((m) => (m.id === msgId ? { ...m, ...values } : m)),
            }
          : c
      )
    );
  }, []);

  // Quiet AI helper call for title & follow-ups
  const runAiHelper = useCallback(
    async ({ sessionId, assistantId, userText, assistantText, modelValue }) => {
      if (!settings.aiHelper || !assistantText?.trim() || !modelValue) return;
      helperAbortRef.current?.abort();
      const ctrl = new AbortController();
      helperAbortRef.current = ctrl;

      const headers = { "Content-Type": "application/json" };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      const conv = conversations.find((c) => c.id === sessionId);
      const needsTitle = !conv || conv.title === "New chat" || conv.title === fallbackTitle(userText);

      try {
        if (needsTitle && userText) {
          const titleRes = await fetch(CHAT_ENDPOINT, {
            method: "POST",
            headers,
            signal: ctrl.signal,
            body: JSON.stringify({
              model: modelValue,
              stream: false,
              temperature: 0.2,
              max_tokens: 32,
              messages: [
                {
                  role: "system",
                  content: "Generate a short 3-6 word title for this conversation. Return ONLY the plain title, no quotes or punctuation.",
                },
                { role: "user", content: userText.slice(0, 500) },
              ],
            }),
          });
          if (titleRes.ok) {
            const d = await titleRes.json().catch(() => null);
            const generated = textValue(d?.choices?.[0]?.message?.content).replace(/^["']|["']$/g, "").trim();
            if (generated) {
              setConversations((prev) =>
                prev.map((c) => (c.id === sessionId ? { ...c, title: generated.slice(0, 60) } : c))
              );
            }
          }
        }

        const followRes = await fetch(CHAT_ENDPOINT, {
          method: "POST",
          headers,
          signal: ctrl.signal,
          body: JSON.stringify({
            model: modelValue,
            stream: false,
            temperature: 0.4,
            max_tokens: 140,
            messages: [
              {
                role: "system",
                content: 'Suggest 3 concise natural follow-up questions the user might ask next. Return ONLY a JSON array of 3 strings, e.g. ["...", "...", "..."].',
              },
              { role: "user", content: userText.slice(0, 500) },
              { role: "assistant", content: assistantText.slice(0, 1000) },
            ],
          }),
        });
        if (followRes.ok) {
          const d = await followRes.json().catch(() => null);
          const raw = textValue(d?.choices?.[0]?.message?.content);
          const suggestions = parseFollowUps(raw);
          if (suggestions.length > 0) {
            patchSingleMessage(sessionId, assistantId, { followUps: suggestions });
          }
        }
      } catch {
        // AI helper is strictly best-effort and silent on error
      }
    },
    [settings.aiHelper, apiKey, conversations, patchSingleMessage]
  );

  // Single lane runner
  const singleChat = usePlaygroundChat({
    apiKey,
    settings,
    onAppend: appendSingleMessages,
    onPatch: patchSingleMessage,
    onRequestCapture: setLastCapture,
    onFinish: ({ sessionId, assistantId, status, content, userMessage }) => {
      if (status === "done" && content) {
        const seedText = userMessage?.content || "";
        if (seedText) {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === sessionId && c.title === "New chat"
                ? { ...c, title: fallbackTitle(seedText) }
                : c
            )
          );
        }
        runAiHelper({
          sessionId,
          assistantId,
          userText: seedText,
          assistantText: content,
          modelValue: activeModel?.value,
        });
      }
    },
  });

  // Compare lane A & B runners
  const compareChatA = usePlaygroundChat({
    apiKey,
    settings,
    onAppend: (_sid, msgs) => setCompareMessagesA((prev) => [...prev, ...msgs]),
    onPatch: (_sid, id, vals) =>
      setCompareMessagesA((prev) => prev.map((m) => (m.id === id ? { ...m, ...vals } : m))),
    onRequestCapture: setLastCapture,
  });

  const compareChatB = usePlaygroundChat({
    apiKey,
    settings,
    onAppend: (_sid, msgs) => setCompareMessagesB((prev) => [...prev, ...msgs]),
    onPatch: (_sid, id, vals) =>
      setCompareMessagesB((prev) => prev.map((m) => (m.id === id ? { ...m, ...vals } : m))),
  });

  const isAnyStreaming =
    mode === "single" ? singleChat.isStreaming : compareChatA.isStreaming || compareChatB.isStreaming;

  // Optional Web Search Grounding before sending
  const performWebSearch = async (query) => {
    const provider = settings.webSearchProvider || searchProviders[0]?.id;
    if (!settings.webSearchEnabled || !provider || !query.trim()) {
      return { searchContext: "", searchSources: [] };
    }
    setIsSearching(true);
    try {
      const headers = { "Content-Type": "application/json" };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const res = await fetch("/api/v1/search", {
        method: "POST",
        headers,
        body: JSON.stringify({ provider, query: query.trim().slice(0, 300), max_results: 5 }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        notify.warning(err?.error?.message || "Web search failed, sending without search context.");
        return { searchContext: "", searchSources: [] };
      }
      const data = await res.json().catch(() => ({}));
      const results = Array.isArray(data.results) ? data.results.slice(0, 5) : [];
      if (results.length === 0) return { searchContext: "", searchSources: [] };

      const contextLines = results.map(
        (r, i) =>
          `[${i + 1}] ${r.title || r.url}\nURL: ${r.url}\n${r.content?.text?.slice(0, 600) || r.snippet || ""}`
      );
      return {
        searchContext: `--- Live Web Search Context (${provider}) ---\n${contextLines.join("\n\n")}`,
        searchSources: results.map((r) => ({ title: r.title, url: r.url })),
      };
    } catch {
      notify.warning("Web search request failed, continuing without search context.");
      return { searchContext: "", searchSources: [] };
    } finally {
      setIsSearching(false);
    }
  };

  // Send message (single or compare)
  const handleSend = async (overrideText = null) => {
    const text = (typeof overrideText === "string" ? overrideText : draft).trim();
    if (!text && attachments.length === 0) return;
    if (isAnyStreaming || isSearching) return;

    if (mode === "single") {
      if (!activeModel?.value) {
        notify.warning("Select a model or connect a provider first.");
        return;
      }
      let targetConv = activeConversation;
      if (!targetConv) {
        targetConv = createEmptyConversation(activeModel);
        setConversations([targetConv]);
        setActiveId(targetConv.id);
      }

      if (typeof overrideText !== "string") setDraft("");
      const sentAttachments = [...attachments];
      if (typeof overrideText !== "string") setAttachments([]);

      const { searchContext, searchSources } = await performWebSearch(text);
      setTimeout(() => scrollToBottom("smooth"), 40);

      await singleChat.run({
        sessionId: targetConv.id,
        question: text,
        attachments: sentAttachments,
        searchContext,
        searchSources,
        history: targetConv.messages || [],
        model: activeModel,
      });
      return;
    }

    // Compare mode
    if (!compareModelA?.value || !compareModelB?.value) {
      notify.warning("Select models for both Lane A and Lane B.");
      return;
    }

    setDraft("");
    const sentAttachments = [...attachments];
    setAttachments([]);
    const { searchContext, searchSources } = await performWebSearch(text);

    await Promise.all([
      compareChatA.run({
        sessionId: "compare-a",
        question: text,
        attachments: sentAttachments,
        searchContext,
        searchSources,
        history: compareMessagesA,
        model: compareModelA,
      }),
      compareChatB.run({
        sessionId: "compare-b",
        question: text,
        attachments: sentAttachments,
        searchContext,
        searchSources,
        history: compareMessagesB,
        model: compareModelB,
      }),
    ]);
  };

  const handleStopAll = () => {
    if (mode === "single") singleChat.stop();
    else {
      compareChatA.stop();
      compareChatB.stop();
    }
  };

  const handleRetrySingle = async (assistantId) => {
    if (!activeConversation || !activeModel || singleChat.isStreaming) return;
    const msgs = activeConversation.messages || [];
    const idx = msgs.findIndex((m) => m.id === assistantId);
    if (idx < 0) return;

    // Find preceding user message
    let userIdx = -1;
    for (let i = idx - 1; i >= 0; i--) {
      if (msgs[i].role === "user") {
        userIdx = i;
        break;
      }
    }
    if (userIdx < 0) return;

    const historyBeforeAssistant = msgs.slice(0, idx);
    setConversations((prev) =>
      prev.map((c) => (c.id === activeConversation.id ? { ...c, messages: historyBeforeAssistant } : c))
    );

    await singleChat.run({
      sessionId: activeConversation.id,
      question: msgs[userIdx].content || " ",
      attachments: msgs[userIdx].attachments || [],
      history: historyBeforeAssistant,
      model: activeModel,
      skipUserAppend: true,
    });
  };

  const handleDeleteMessage = (msgId) => {
    if (!activeConversation || singleChat.isStreaming) return;
    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? { ...c, messages: (c.messages || []).filter((m) => m.id !== msgId), updatedAt: Date.now() }
          : c
      )
    );
  };

  // Session actions
  const handleNewChat = () => {
    if (mode === "compare") {
      setCompareMessagesA([]);
      setCompareMessagesB([]);
      return;
    }
    const fresh = createEmptyConversation(activeModel || defaultModel);
    setConversations((prev) => [fresh, ...prev].slice(0, MAX_CONVERSATIONS));
    setActiveId(fresh.id);
    setDraft("");
    setAttachments([]);
  };

  const handleClearCurrent = () => {
    if (mode === "compare") {
      setCompareMessagesA([]);
      setCompareMessagesB([]);
      return;
    }
    if (!activeConversation) return;
    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id ? { ...c, messages: [], title: "New chat", updatedAt: Date.now() } : c
      )
    );
  };

  const handleDuplicateConv = (id) => {
    const src = conversations.find((c) => c.id === id);
    if (!src) return;
    const copy = {
      ...sanitizeConversationForStorage(src),
      id: createId("conv"),
      title: `${src.title || "Chat"} (Copy)`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setConversations((prev) => [copy, ...prev].slice(0, MAX_CONVERSATIONS));
    setActiveId(copy.id);
  };

  const handleDeleteConv = (id) => {
    const nextId = nextActiveId(conversations, id);
    const filtered = conversations.filter((c) => c.id !== id);
    if (filtered.length === 0) {
      const fresh = createEmptyConversation(defaultModel);
      setConversations([fresh]);
      setActiveId(fresh.id);
    } else {
      setConversations(filtered);
      if (activeId === id) setActiveId(nextId);
    }
  };

  const handleRenameConv = (id, title) => {
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, title } : c)));
  };

  const handleClearAllConvs = () => {
    const fresh = createEmptyConversation(activeModel || defaultModel);
    setConversations([fresh]);
    setActiveId(fresh.id);
    notify.info("All conversations cleared.");
  };

  // Model selection handler
  const handleModelSelected = (item) => {
    if (pickerTarget === "compareA") {
      setCompareModels((prev) => ({ ...prev, a: item.value }));
    } else if (pickerTarget === "compareB") {
      setCompareModels((prev) => ({ ...prev, b: item.value }));
    } else if (activeConversation) {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConversation.id
            ? { ...c, modelValue: item.value, modelLabel: item.name }
            : c
        )
      );
    }
    setPickerTarget(null);
  };

  const handleToggleFavorite = (val) => {
    setFavorites((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));
  };

  // File & Paste attachments (Images + Text/Code files)
  const processFiles = async (files) => {
    const added = [];
    for (const file of files) {
      if (file.type.startsWith("image/")) {
        const dataUrl = await fileToDataUrl(file);
        added.push({ id: createId("att"), kind: "image", name: file.name, type: file.type, dataUrl });
      } else if (
        file.type.startsWith("text/") ||
        /\.(txt|md|json|js|jsx|mjs|ts|tsx|py|go|rs|java|css|html|yml|yaml|toml|csv|log|sql|sh)$/i.test(file.name)
      ) {
        const textContent = await file.text();
        added.push({ id: createId("att"), kind: "text", name: file.name, type: file.type || "text/plain", textContent });
      } else {
        notify.warning(`Unsupported file type: ${file.name}. Attach images or text/code files.`);
      }
    }
    if (added.length > 0) setAttachments((prev) => [...prev, ...added].slice(0, 6));
  };

  const handleFileChange = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length > 0) await processFiles(files);
  };

  const handlePaste = async (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const files = items.filter((it) => it.kind === "file").map((it) => it.getAsFile()).filter(Boolean);
    if (files.length > 0) {
      e.preventDefault();
      await processFiles(files);
    }
  };

  // Slash commands
  const matchingSlashCommands = useMemo(() => {
    if (!draft.startsWith("/")) return [];
    const q = draft.slice(1).toLowerCase().trim();
    if (q.includes(" ")) return [];
    return SLASH_COMMANDS.filter((c) => c.command.slice(1).startsWith(q));
  }, [draft]);

  const executeSlashCommand = (cmd) => {
    setDraft("");
    setSlashIndex(0);
    if (cmd === "/new") handleNewChat();
    else if (cmd === "/clear") handleClearCurrent();
    else if (cmd === "/think") {
      const next = settings.reasoningEffort === "off" ? "high" : "off";
      setSettings((s) => ({ ...s, reasoningEffort: next }));
      notify.info(`Reasoning effort set to ${next}`);
    } else if (cmd === "/compare") {
      setMode((m) => (m === "single" ? "compare" : "single"));
    } else if (cmd === "/search") {
      if (searchProviders.length === 0) {
        notify.warning("No active web search provider configured in ApRouter.");
      } else {
        setSettings((s) => ({ ...s, webSearchEnabled: !s.webSearchEnabled }));
      }
    } else if (cmd === "/export") setExportOpen(true);
    else if (cmd === "/system") setSettingsOpen(true);
  };

  const handleKeyDown = (e) => {
    if (matchingSlashCommands.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % matchingSlashCommands.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + matchingSlashCommands.length) % matchingSlashCommands.length);
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        const picked = matchingSlashCommands[slashIndex] || matchingSlashCommands[0];
        if (picked) executeSlashCommand(picked.command);
        return;
      }
      if (e.key === "Escape") {
        setDraft("");
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const currentMessages = useMemo(
    () => activeConversation?.messages || [],
    [activeConversation?.messages]
  );
  const lastAssistantId = useMemo(() => {
    const rev = [...currentMessages].reverse().find((m) => m.role === "assistant");
    return rev?.id || "";
  }, [currentMessages]);

  const noProviders = !loadingCatalog && providerGroups.length === 0 && combos.length === 0;

  if (!isHydrated) {
    return (
      <div className="flex flex-1 flex-col h-full min-h-0 px-2 pb-2 pt-1 lg:px-4">
        <div className="flex flex-1 flex-col min-h-0 lg-glass-strong rounded-[26px] border border-border overflow-hidden" />
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col h-full min-h-0 px-2 pb-2 pt-1 lg:px-4">
      <div className="flex flex-1 flex-col min-h-0 lg-glass-strong rounded-[26px] border border-border overflow-hidden">
        {/* Top Workbench Bar */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-border bg-surface/40">
          <div className="flex items-center gap-2 min-w-0">
            {/* Mode switch */}
            <div className="inline-flex p-0.5 rounded-full lg-inset">
              <button
                type="button"
                onClick={() => setMode("single")}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  mode === "single" ? "bg-primary text-white shadow-sm" : "text-text-muted hover:text-text-main"
                }`}
              >
                Chat
              </button>
              <button
                type="button"
                onClick={() => setMode("compare")}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  mode === "compare" ? "bg-primary text-white shadow-sm" : "text-text-muted hover:text-text-main"
                }`}
              >
                Compare
              </button>
            </div>

            {mode === "single" && (
              <span className="hidden sm:inline-block text-xs font-medium text-text-muted truncate max-w-[240px]">
                {activeConversation?.title || "New chat"}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {mode === "single" && (
              <Button size="xs" variant="secondary" icon="history" onClick={() => setHistoryOpen(true)}>
                History ({conversations.length})
              </Button>
            )}
            <Button size="xs" variant="secondary" icon="add_comment" onClick={handleNewChat}>
              New
            </Button>
            <Button
              size="xs"
              variant={settings.reasoningEffort !== "off" ? "primary" : "secondary"}
              icon="neurology"
              onClick={() =>
                setSettings((s) => ({
                  ...s,
                  reasoningEffort: s.reasoningEffort === "off" ? "high" : "off",
                }))
              }
              title="Toggle Thinking / Reasoning effort"
            >
              Think{settings.reasoningEffort !== "off" ? ` (${settings.reasoningEffort})` : ""}
            </Button>
            {searchProviders.length > 0 && (
              <Button
                size="xs"
                variant={settings.webSearchEnabled ? "primary" : "secondary"}
                icon="travel_explore"
                onClick={() => setSettings((s) => ({ ...s, webSearchEnabled: !s.webSearchEnabled }))}
                title="Ground answers with live ApRouter Web Search"
              >
                Search
              </Button>
            )}
            <Button size="xs" variant="secondary" icon="tune" onClick={() => setSettingsOpen(true)}>
              Settings
            </Button>
            <Button size="xs" variant="secondary" icon="code" onClick={() => setExportOpen(true)}>
              API / Export
            </Button>
          </div>
        </div>

        {/* Warning if no providers */}
        {(catalogError || noProviders) && (
          <div className="mx-4 mt-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-300">
            <span className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px]">warning</span>
              {catalogError || "No providers or combos available yet. Connect a provider to start chatting."}
            </span>
            <Link href="/dashboard/providers" className="font-semibold underline shrink-0">
              Go to Providers →
            </Link>
          </div>
        )}

        {/* Main Viewport */}
        {mode === "single" ? (
          <div className="relative flex-1 min-h-0 flex flex-col">
            <div
              ref={transcriptRef}
              onScroll={handleTranscriptScroll}
              className="flex-1 overflow-y-auto custom-scrollbar px-4 py-5"
            >
              <div className="mx-auto w-full max-w-3xl flex flex-col gap-6">
                {currentMessages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center text-center py-12 gap-4">
                    <div className="size-14 rounded-2xl bg-primary/15 text-primary flex items-center justify-center">
                      <span className="material-symbols-outlined text-[30px]">chat</span>
                    </div>
                    <div className="space-y-1.5 max-w-lg">
                      <h2 className="text-xl font-semibold text-text-main">ApRouter AI Chat</h2>
                      <p className="text-sm text-text-muted">
                        Routed directly through <code className="font-mono text-xs">/v1/chat/completions</code> with combos, fallback, thinking blocks, attachments, and real latency telemetry.
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2 pt-2">
                      {[
                        "Explain this architecture and suggest improvements",
                        "Write a clean Node.js SSE client example",
                        "Compare trade-offs between SQLite and Postgres",
                      ].map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => handleSend(prompt)}
                          disabled={!activeModel}
                          className="px-3.5 py-2 rounded-2xl border border-border bg-surface-2 hover:bg-surface-3 text-xs text-text-main transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  currentMessages.map((msg) => (
                    <PlaygroundMessage
                      key={msg.id}
                      message={msg}
                      isLastAssistant={msg.id === lastAssistantId}
                      isStreaming={singleChat.isStreaming}
                      onRetry={handleRetrySingle}
                      onDelete={handleDeleteMessage}
                      onFollowUpClick={(q) => handleSend(q)}
                    />
                  ))
                )}
              </div>
            </div>

            {showScrollBottom && (
              <button
                type="button"
                onClick={() => scrollToBottom("smooth")}
                className="absolute right-6 bottom-4 size-9 rounded-full lg-glass-strong border border-border flex items-center justify-center text-text-main shadow-md hover:scale-105 transition-transform cursor-pointer"
                aria-label="Scroll to bottom"
              >
                <span className="material-symbols-outlined text-[18px]">arrow_downward</span>
              </button>
            )}
          </div>
        ) : (
          /* Compare Mode (Dual Lanes) */
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-border">
            {[
              {
                key: "compareA",
                label: "Lane A",
                model: compareModelA,
                messages: compareMessagesA,
                streaming: compareChatA.isStreaming,
                onClear: () => setCompareMessagesA([]),
              },
              {
                key: "compareB",
                label: "Lane B",
                model: compareModelB,
                messages: compareMessagesB,
                streaming: compareChatB.isStreaming,
                onClear: () => setCompareMessagesB([]),
              },
            ].map((lane) => (
              <div key={lane.key} className="flex flex-col min-h-0">
                <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-2 bg-surface-2/50 border-b border-border">
                  <div className="flex items-center gap-2 min-w-0">
                    <Badge size="sm" variant="primary">{lane.label}</Badge>
                    <button
                      type="button"
                      onClick={() => setPickerTarget(lane.key)}
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-3 truncate max-w-[240px] cursor-pointer"
                    >
                      <span className="truncate">{lane.model?.name || "Select model"}</span>
                      <span className="material-symbols-outlined text-[15px] text-text-muted">expand_more</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={lane.onClear}
                    disabled={lane.streaming || lane.messages.length === 0}
                    className="text-xs text-text-muted hover:text-text-main disabled:opacity-40 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto custom-scrollbar px-4 py-4 space-y-5">
                  {lane.messages.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-text-muted">
                      Send a prompt below to compare {lane.model?.name || "models"} side by side.
                    </div>
                  ) : (
                    lane.messages.map((msg) => (
                      <PlaygroundMessage
                        key={msg.id}
                        message={msg}
                        isLastAssistant={false}
                        isStreaming={lane.streaming}
                      />
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Composer Shell */}
        <div className="shrink-0 border-t border-border px-4 py-3 bg-surface/40">
          <div className="mx-auto w-full max-w-3xl relative">
            {/* Slash Command Palette */}
            {matchingSlashCommands.length > 0 && (
              <div className="absolute bottom-[calc(100%+8px)] left-0 right-0 z-30 rounded-2xl lg-glass-strong border border-border p-1.5 shadow-xl">
                {matchingSlashCommands.map((item, idx) => (
                  <button
                    key={item.command}
                    type="button"
                    onClick={() => executeSlashCommand(item.command)}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                      idx === slashIndex ? "bg-primary/15 text-text-main" : "text-text-muted hover:bg-surface-2"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px] text-primary">{item.icon}</span>
                    <span className="font-mono font-semibold text-text-main">{item.command}</span>
                    <span className="text-text-muted">{item.desc}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Pending attachments */}
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-2">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-border bg-surface-2 text-xs"
                  >
                    <span className="material-symbols-outlined text-[15px] text-primary">
                      {att.kind === "image" ? "image" : "description"}
                    </span>
                    <span className="max-w-[160px] truncate text-text-main">{att.name}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                      className="text-text-muted hover:text-text-main cursor-pointer"
                      aria-label="Remove attachment"
                    >
                      <span className="material-symbols-outlined text-[15px]">close</span>
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Composer Box */}
            <div className="rounded-[24px] lg-inset border border-border px-3.5 pt-3 pb-2">
              <textarea
                ref={textareaRef}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setSlashIndex(0);
                }}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                placeholder={
                  isSearching
                    ? "Searching web via ApRouter..."
                    : "Message AI, paste an image, or type / for commands..."
                }
                rows={2}
                className="w-full resize-none bg-transparent text-sm leading-6 text-text-main placeholder:text-text-muted focus:outline-none max-h-[24vh] overflow-y-auto custom-scrollbar"
              />

              <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach image or text/code file"
                    className="size-8 rounded-full flex items-center justify-center text-text-muted hover:text-text-main hover:bg-surface-2 transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[18px]">attach_file</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,.txt,.md,.json,.js,.jsx,.mjs,.ts,.tsx,.py,.go,.rs,.java,.css,.html,.yml,.yaml,.toml,.csv,.log,.sql,.sh"
                    multiple
                    className="hidden"
                    onChange={handleFileChange}
                  />

                  {mode === "single" && (
                    <button
                      type="button"
                      onClick={() => setPickerTarget("single")}
                      className="flex items-center gap-2 px-3 py-1 rounded-full border border-border bg-surface hover:bg-surface-2 transition-colors max-w-[260px] cursor-pointer"
                    >
                      {activeModel?.isCombo ? (
                        <span className="material-symbols-outlined text-[15px] text-primary shrink-0">layers</span>
                      ) : activeModel?.providerId ? (
                        <ProviderIcon
                          providerId={activeModel.providerId}
                          alt={activeModel.name}
                          size={16}
                          className="rounded object-contain shrink-0"
                          fallbackText={activeModel.name.slice(0, 2).toUpperCase()}
                        />
                      ) : null}
                      <span className="text-xs font-medium text-text-main truncate">
                        {loadingCatalog ? "Loading models..." : activeModel?.name || "Select model"}
                      </span>
                      <span className="material-symbols-outlined text-[15px] text-text-muted shrink-0">
                        expand_more
                      </span>
                    </button>
                  )}

                  {settings.system?.trim() && (
                    <Badge size="sm" variant="default">System</Badge>
                  )}
                  {settings.jsonMode && (
                    <Badge size="sm" variant="info">JSON</Badge>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {isAnyStreaming ? (
                    <Button size="sm" variant="danger" icon="stop" onClick={handleStopAll}>
                      Stop
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      icon={isSearching ? "travel_explore" : "arrow_upward"}
                      loading={isSearching}
                      disabled={(!draft.trim() && attachments.length === 0) || (mode === "single" && !activeModel)}
                      onClick={() => handleSend()}
                    >
                      Send
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modals */}
      <ModelPickerModal
        isOpen={Boolean(pickerTarget)}
        onClose={() => setPickerTarget(null)}
        selectedValue={
          pickerTarget === "compareA"
            ? compareModelA?.value
            : pickerTarget === "compareB"
              ? compareModelB?.value
              : activeModel?.value
        }
        onSelect={handleModelSelected}
        combos={combos}
        providerGroups={providerGroups}
        favorites={favorites}
        onToggleFavorite={handleToggleFavorite}
      />

      <HistoryModal
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        conversations={conversations}
        activeId={activeConversation?.id}
        onSelect={(id) => setActiveId(id)}
        onNewChat={handleNewChat}
        onDuplicate={handleDuplicateConv}
        onDelete={handleDeleteConv}
        onRename={handleRenameConv}
        onClearAll={handleClearAllConvs}
      />

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={setSettings}
        searchProviders={searchProviders}
      />

      <ExportApiModal
        isOpen={exportOpen}
        onClose={() => setExportOpen(false)}
        conversation={activeConversation}
        modelValue={activeModel?.value}
        settings={settings}
        lastCapture={lastCapture}
      />
    </div>
  );
}
