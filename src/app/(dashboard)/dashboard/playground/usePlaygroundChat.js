"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { buildTurnBody, createId } from "./playgroundUtils";

const CHAT_ENDPOINT = "/api/v1/chat/completions";

function extractErrorMessage(payload) {
  const raw = payload?.error?.message ?? payload?.error ?? payload?.message ?? payload?.msg;
  if (typeof raw === "string" && raw.trim()) return raw.trim();
  if (raw && typeof raw === "object") {
    try {
      return JSON.stringify(raw);
    } catch {
      return "";
    }
  }
  return "";
}

function readReasoningDelta(obj) {
  if (!obj || typeof obj !== "object") return "";
  const raw = obj.reasoning_content ?? obj.reasoning ?? obj.thinking;
  return typeof raw === "string" ? raw : "";
}

function readContentDelta(obj) {
  if (!obj || typeof obj !== "object") return "";
  const raw = obj.content;
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) {
    return raw.map((part) => (typeof part === "string" ? part : part?.text || "")).join("");
  }
  return "";
}

export default function usePlaygroundChat({
  apiKey,
  settings,
  onAppend,
  onPatch,
  onFinish,
  onRequestCapture,
}) {
  const [isStreaming, setIsStreaming] = useState(false);
  const streamingRef = useRef(false);
  const abortRef = useRef(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const run = useCallback(async ({
    sessionId,
    question,
    attachments = [],
    searchContext = "",
    searchSources = [],
    history = [],
    model,
    skipUserAppend = false,
  }) => {
    const trimmed = (question || "").trim();
    if ((!trimmed && attachments.length === 0) || !model?.value || streamingRef.current) return null;

    const assistantId = createId("msg");
    const startedAt = Date.now();
    const userMessage = skipUserAppend
      ? null
      : {
          id: createId("msg"),
          role: "user",
          content: trimmed,
          attachments,
          searchContext,
          searchSources,
          createdAt: startedAt,
        };

    const assistantPlaceholder = {
      id: assistantId,
      role: "assistant",
      content: "",
      reasoning: "",
      status: "streaming",
      modelValue: model.value,
      modelName: model.name,
      providerId: model.providerId,
      isCombo: Boolean(model.isCombo),
      startedAt,
      thinkingMs: null,
      elapsedMs: null,
      meta: null,
      followUps: [],
    };

    const toAppend = userMessage ? [userMessage, assistantPlaceholder] : [assistantPlaceholder];
    onAppend?.(sessionId, toAppend);

    streamingRef.current = true;
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    const patch = (values) => onPatch?.(sessionId, assistantId, values);

    let content = "";
    let reasoning = "";
    let usage = null;
    let finishReason = "";
    let responseModel = "";
    let firstTokenMs = null;
    let thinkingStartedAt = null;
    let thinkingEndedAt = null;

    const finalize = (status, extra = {}) => {
      const elapsedMs = Date.now() - startedAt;
      const thinkingMs = thinkingStartedAt ? (thinkingEndedAt || Date.now()) - thinkingStartedAt : null;
      const meta = {
        latencyMs: elapsedMs,
        firstTokenMs,
        usage,
        finishReason,
        responseModel,
        requestedModel: model.value,
        ...extra,
      };
      patch({
        content,
        reasoning,
        status,
        elapsedMs,
        thinkingMs,
        meta,
      });
      onFinish?.({
        sessionId,
        assistantId,
        status,
        content,
        reasoning,
        meta,
        userMessage,
      });
      return { assistantId, status, content, reasoning, meta };
    };

    try {
      const headers = { "Content-Type": "application/json", Accept: "text/event-stream" };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      const fullHistory = userMessage ? [...history, userMessage] : history;
      const body = buildTurnBody({ modelValue: model.value, messages: fullHistory, settings });

      onRequestCapture?.({
        endpoint: CHAT_ENDPOINT,
        body,
        headers: { ...headers, Authorization: apiKey ? "Bearer ***" : undefined },
        timestamp: Date.now(),
      });

      const response = await fetch(CHAT_ENDPOINT, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errPayload = await response.json().catch(() => null);
        const errText = extractErrorMessage(errPayload) || `Request failed (${response.status})`;
        throw new Error(errText);
      }
      if (!response.body) throw new Error("Response contained no body.");

      const contentType = response.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const payload = await response.json().catch(() => null);
        const failure = extractErrorMessage(payload);
        if (failure) throw new Error(failure);
        const msg = payload?.choices?.[0]?.message || {};
        content = readContentDelta(msg) || payload?.output_text || "";
        reasoning = readReasoningDelta(msg);
        usage = payload?.usage || null;
        finishReason = payload?.choices?.[0]?.finish_reason || "stop";
        responseModel = typeof payload?.model === "string" ? payload.model : "";
        return finalize(content || reasoning ? "done" : "empty");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || "";

        for (const line of lines) {
          const lineTrimmed = line.trim();
          if (!lineTrimmed || !lineTrimmed.startsWith("data:")) continue;
          const payloadStr = lineTrimmed.slice(5).trim();
          if (!payloadStr || payloadStr === "[DONE]") continue;

          let chunk;
          try {
            chunk = JSON.parse(payloadStr);
          } catch {
            continue;
          }

          const streamError = extractErrorMessage(chunk);
          if (streamError) {
            throw new Error(streamError);
          }

          if (chunk.model && !responseModel) responseModel = chunk.model;
          if (chunk.usage) usage = chunk.usage;

          const choice = chunk.choices?.[0];
          if (choice?.finish_reason) finishReason = choice.finish_reason;

          const delta = choice?.delta || {};
          const rDelta = readReasoningDelta(delta) || readReasoningDelta(choice?.message);
          const cDelta = readContentDelta(delta) || readContentDelta(choice?.message) || chunk.output_text || "";

          if (rDelta) {
            if (!thinkingStartedAt) thinkingStartedAt = Date.now();
            if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt;
            reasoning += rDelta;
          }
          if (cDelta) {
            if (thinkingStartedAt && !thinkingEndedAt) thinkingEndedAt = Date.now();
            if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt;
            content += cDelta;
          }

          if (rDelta || cDelta) {
            patch({
              content,
              reasoning,
              thinkingMs: thinkingStartedAt ? (thinkingEndedAt || Date.now()) - thinkingStartedAt : null,
            });
          }
        }
      }

      return finalize(content || reasoning ? "done" : "empty");
    } catch (error) {
      if (error?.name === "AbortError") {
        return finalize(content || reasoning ? "done" : "stopped", { stopped: true });
      }
      const message = error?.message || "Failed to generate response.";
      const elapsedMs = Date.now() - startedAt;
      patch({
        content,
        reasoning,
        error: message,
        status: "error",
        elapsedMs,
        meta: {
          latencyMs: elapsedMs,
          firstTokenMs,
          usage,
          finishReason,
          responseModel,
          requestedModel: model.value,
        },
      });
      return { assistantId, status: "error", error: message };
    } finally {
      streamingRef.current = false;
      setIsStreaming(false);
      abortRef.current = null;
    }
  }, [apiKey, settings, onAppend, onPatch, onFinish, onRequestCapture]);

  return { run, stop, isStreaming };
}
