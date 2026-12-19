"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import PropTypes from "prop-types";
import { marked } from "marked";
import DOMPurify from "dompurify";

marked.setOptions({
  gfm: true,
  breaks: true,
});

const emptySubscribe = () => () => {};

export default function PlaygroundMarkdown({ content }) {
  const containerRef = useRef(null);
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  const sanitizedHtml = useMemo(() => {
    if (!mounted) return "";
    const raw = typeof content === "string" ? content : "";
    if (!raw) return "";
    const parsed = marked.parse(raw);
    if (typeof window === "undefined" || !DOMPurify?.sanitize) return "";
    return DOMPurify.sanitize(parsed, {
      ADD_ATTR: ["target", "rel"],
    });
  }, [content, mounted]);

  // Inject copy buttons into rendered <pre> code blocks
  useEffect(() => {
    const root = containerRef.current;
    if (!root || !mounted) return;

    root.querySelectorAll("a[href]").forEach((anchor) => {
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener noreferrer");
    });

    root.querySelectorAll("pre").forEach((pre) => {
      if (pre.dataset.copyAttached === "1") return;
      pre.dataset.copyAttached = "1";
      pre.style.position = "relative";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "Copy";
      btn.className =
        "pg-code-copy-btn absolute top-2 right-2 px-2 py-0.5 rounded-md text-[11px] font-medium " +
        "bg-black/40 text-white/90 hover:bg-black/65 border border-white/10 transition-colors cursor-pointer";
      btn.addEventListener("click", async () => {
        const codeText = pre.querySelector("code")?.textContent ?? pre.textContent ?? "";
        try {
          await navigator.clipboard.writeText(codeText);
          btn.textContent = "Copied!";
          setTimeout(() => {
            btn.textContent = "Copy";
          }, 1500);
        } catch {
          btn.textContent = "Failed";
        }
      });
      pre.appendChild(btn);
    });
  }, [sanitizedHtml, mounted]);

  if (!mounted || !sanitizedHtml) {
    return (
      <div className="whitespace-pre-wrap break-words text-[14.5px] leading-7">
        {content}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="pg-markdown text-[14.5px] leading-7 text-text-main break-words [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mt-4 [&_h1]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mt-4 [&_h2]:mb-2 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1.5 [&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-2 [&_li]:my-0.5 [&_blockquote]:border-l-2 [&_blockquote]:border-primary/60 [&_blockquote]:pl-3 [&_blockquote]:text-text-muted [&_blockquote]:my-2 [&_a]:text-primary [&_a]:underline [&_code]:font-mono [&_code]:text-[13px] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_code]:bg-surface-2 [&_pre]:my-3 [&_pre]:p-3.5 [&_pre]:pt-8 [&_pre]:rounded-xl [&_pre]:bg-[#141416] [&_pre]:text-zinc-100 [&_pre]:overflow-x-auto [&_pre]:border [&_pre]:border-white/10 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-[12.5px] [&_table]:w-full [&_table]:my-3 [&_table]:border-collapse [&_th]:border [&_th]:border-border [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:bg-surface-2 [&_th]:text-left [&_th]:text-xs [&_td]:border [&_td]:border-border [&_td]:px-2.5 [&_td]:py-1.5 [&_td]:text-xs [&_hr]:my-4 [&_hr]:border-border"
      dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
    />
  );
}

PlaygroundMarkdown.propTypes = {
  content: PropTypes.string,
};
