"use client";

import { useEffect, useState } from "react";
import { SakugaCopyButton } from "@/components/SakugaControls";

export interface CodeBlockProps {
  code: string;
  language?: string;
  isStreaming?: boolean;
  className?: string;
}

const MAX_CACHE_ENTRIES = 120;
const highlightCache = new Map<string, string>();

const PLAIN_LANGUAGES = new Set(["", "text", "plaintext", "txt", "plain"]);

const COLOR_REPLACEMENTS: Record<string, string> = {
  "#6a737d": "#98a2b3",
  "#6A737D": "#98A2B3",
};

function normalizeLanguage(language?: string): {
  display: string;
  normalized: string;
} {
  const raw = (language ?? "").trim().replace(/^language-/i, "");
  if (!raw) {
    return { display: "text", normalized: "" };
  }
  return {
    display: raw.toLowerCase(),
    normalized: raw.toLowerCase(),
  };
}

function setCachedHighlight(key: string, html: string) {
  if (highlightCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = highlightCache.keys().next().value;
    if (oldestKey !== undefined) {
      highlightCache.delete(oldestKey);
    }
  }
  highlightCache.set(key, html);
}

export function CodeBlock({
  code,
  language,
  isStreaming = false,
  className,
}: CodeBlockProps) {
  const normalizedCode = code.replace(/\n$/, "");
  const { display: displayLang, normalized: normalizedLang } =
    normalizeLanguage(language);
  const canHighlight =
    normalizedCode.length > 0 && !PLAIN_LANGUAGES.has(normalizedLang);
  const cacheKey = `${normalizedLang}\0${normalizedCode}`;

  const [highlightResult, setHighlightResult] = useState<{
    key: string;
    html: string;
  } | null>(null);

  useEffect(() => {
    if (!canHighlight) {
      return;
    }

    let cancelled = false;

    const runHighlight = async () => {
      const cached = highlightCache.get(cacheKey);
      if (cached) {
        await Promise.resolve();
        if (!cancelled) {
          setHighlightResult({ key: cacheKey, html: cached });
        }
        return;
      }

      try {
        const shiki = await import("shiki");
        if (cancelled) return;

        const isKnownLang =
          Object.prototype.hasOwnProperty.call(
            shiki.bundledLanguages,
            normalizedLang
          ) ||
          Object.prototype.hasOwnProperty.call(
            shiki.bundledLanguagesAlias,
            normalizedLang
          );

        if (!isKnownLang) {
          return;
        }

        const html = await shiki.codeToHtml(normalizedCode, {
          lang: normalizedLang,
          theme: "github-dark",
          colorReplacements: COLOR_REPLACEMENTS,
        });

        if (cancelled) return;
        setCachedHighlight(cacheKey, html);
        setHighlightResult({ key: cacheKey, html });
      } catch {
        // Keep plain fallback on highlighter error
      }
    };

    if (isStreaming) {
      const timer = setTimeout(() => {
        void runHighlight();
      }, 140);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }

    void runHighlight();

    return () => {
      cancelled = true;
    };
  }, [canHighlight, cacheKey, normalizedCode, normalizedLang, isStreaming]);

  const highlightedHtml =
    canHighlight && highlightResult?.key === cacheKey
      ? highlightResult.html
      : null;

  return (
    <div
      className={[
        "my-3 w-full max-w-full min-w-0 overflow-hidden rounded-[12px] border-[1.5px] border-[var(--sk-ink)] bg-[var(--bg-code)]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/12 px-3.5 py-2">
        <span className="truncate font-mono text-[12px] font-medium tracking-wide text-[#d8d5f2]">
          {displayLang}
        </span>
        <SakugaCopyButton
          text={normalizedCode}
          variant="dark"
          label="Salin"
          copiedLabel="Tersalin"
          ariaLabel={`Salin kode ${displayLang}`}
          className="shrink-0"
        />
      </div>

      {highlightedHtml ? (
        <div
          className="w-full max-w-full overflow-x-auto [&_pre]:!m-0 [&_pre]:!bg-transparent [&_pre]:px-4 [&_pre]:py-3.5 [&_pre]:font-mono [&_pre]:text-[13.5px] [&_pre]:leading-[1.55] [&_code]:font-mono [&_code]:text-[13.5px] [&_code]:leading-[1.55]"
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
        />
      ) : (
        <pre
          tabIndex={0}
          className="m-0 w-full max-w-full overflow-x-auto bg-transparent px-4 py-3.5 font-mono text-[13.5px] leading-[1.55] text-[#f8f7ff]"
        >
          <code className="font-mono text-[13.5px] leading-[1.55] text-[#f8f7ff]">
            {normalizedCode}
          </code>
        </pre>
      )}
    </div>
  );
}
