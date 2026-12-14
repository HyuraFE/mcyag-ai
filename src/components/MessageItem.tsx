"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { MarkdownContent } from "@/components/MarkdownContent";
import {
  SakugaCopyButton,
  SakugaLikeButton,
} from "@/components/SakugaControls";

export interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  feedback?: "like" | null;
  modelUsed?: string | null;
  createdAt?: string;
}

export interface MessageItemProps {
  message: ChatMessageItem;
  isStreaming?: boolean;
  isLastAssistant?: boolean;
  onToggleLike?: (messageId: string, nextLiked: boolean) => void;
  onRegenerate?: () => void;
  disableActions?: boolean;
  avatarSrc?: string;
}

interface SakugaSpringInstance {
  x: number;
  v: number;
  to: number;
  step: (dt: number) => number;
}

interface SakugaWindow extends Window {
  SakugaFX?: {
    calm?: boolean;
    Spring?: new (x?: number, k?: number, d?: number) => SakugaSpringInstance;
  };
}

export function MessageItem({
  message,
  isStreaming = false,
  isLastAssistant = false,
  onToggleLike,
  onRegenerate,
  disableActions = false,
  avatarSrc,
}: MessageItemProps) {
  const avatarRef = useRef<HTMLDivElement>(null);
  const wasStreamingRef = useRef(false);
  const [failedAvatarSrc, setFailedAvatarSrc] = useState<string | null>(null);

  useEffect(() => {
    const startedStreaming =
      message.role === "assistant" && isStreaming && !wasStreamingRef.current;
    wasStreamingRef.current = isStreaming;

    if (!startedStreaming) return;

    const el = avatarRef.current;
    if (!el || typeof window === "undefined") return;

    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sakuga = (window as SakugaWindow).SakugaFX;

    if (prefersReducedMotion || sakuga?.calm || !sakuga?.Spring) {
      return;
    }

    const spring = new sakuga.Spring(1, 380, 16);
    spring.x = 0.88;
    spring.v = 2.4;
    spring.to = 1;

    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const s = spring.step(dt);
      const lift = (s - 1) * -14;
      const sx = 1 + (1 - s) * 0.45;
      const sy = s;

      el.style.transform = `translateY(${lift.toFixed(2)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;

      if (Math.abs(s - 1) < 0.002 && Math.abs(spring.v) < 0.01) {
        el.style.transform = "";
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      el.style.transform = "";
    };
  }, [isStreaming, message.role]);

  if (message.role === "user") {
    return (
      <article
        aria-label="Pesan Anda"
        className="flex w-full min-w-0 justify-end"
      >
        <div className="max-w-[85%] min-w-0 rounded-[16px] rounded-br-[6px] border-[1.5px] border-[var(--sk-soft)] bg-[var(--bg-bubble-user)] px-4 py-3 text-[15px] leading-[1.6] text-[var(--sk-ink)] sm:max-w-[78%]">
          <p className="m-0 whitespace-pre-wrap break-words">
            {message.content}
          </p>
        </div>
      </article>
    );
  }

  const showAvatarImage = Boolean(avatarSrc) && failedAvatarSrc !== avatarSrc;
  const hasContent = message.content.trim().length > 0;
  const showActionBar = !isStreaming && hasContent;

  return (
    <article
      aria-label="Jawaban Miyagi"
      className="flex w-full min-w-0 justify-start"
    >
      <div className="w-full max-w-full min-w-0 rounded-[16px] border border-[var(--border-subtle)] bg-[var(--bg-bubble-ai)] px-4 py-3.5 sm:px-5 sm:py-4">
        <header className="mb-2.5 flex items-center gap-2.5">
          <div
            ref={avatarRef}
            className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[var(--sk-soft)] select-none"
            style={{ transformOrigin: "center bottom" }}
            aria-hidden="true"
          >
            {showAvatarImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={avatarSrc}
                alt=""
                width={32}
                height={32}
                className="h-full w-full object-cover"
                onError={() => {
                  if (avatarSrc) {
                    setFailedAvatarSrc(avatarSrc);
                  }
                }}
              />
            ) : (
              <span className="text-[13px] font-semibold leading-none text-[var(--sk-ink)]">
                M
              </span>
            )}
          </div>
          <span className="text-[13px] font-semibold leading-none text-[var(--sk-ink)]">
            Miyagi
          </span>
        </header>

        <div className="min-w-0 max-w-full">
          {hasContent ? (
            <MarkdownContent
              content={message.content}
              isStreaming={isStreaming}
            />
          ) : isStreaming ? (
            <p className="m-0 text-[14px] leading-[1.6] text-[#58547d]">
              Mengetik...
            </p>
          ) : null}
        </div>

        {showActionBar ? (
          <div
            className="mt-2.5 flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Aksi jawaban Miyagi"
          >
            <SakugaCopyButton
              text={message.content}
              variant="light"
              ariaLabel="Salin jawaban"
            />
            <SakugaLikeButton
              liked={message.feedback === "like"}
              onToggle={(nextLiked) => onToggleLike?.(message.id, nextLiked)}
              disabled={disableActions || !onToggleLike}
            />
            {isLastAssistant && onRegenerate ? (
              <button
                type="button"
                onClick={onRegenerate}
                disabled={disableActions}
                aria-label="Buat ulang jawaban"
                title="Buat ulang jawaban"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[9px] border-[1.5px] border-transparent bg-transparent text-[#58547d] transition-colors hover:bg-[var(--bg-bubble-user)] hover:text-[var(--sk-ink)] focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-[var(--sk-acc)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}
