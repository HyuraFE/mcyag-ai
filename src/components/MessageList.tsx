"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { MessageItem, type ChatMessageItem } from "@/components/MessageItem";

export type { ChatMessageItem };

export interface MessageListProps {
  messages: ChatMessageItem[];
  streamingMessageId?: string | null;
  onToggleLike?: (messageId: string, nextLiked: boolean) => void;
  onRegenerate?: () => void;
  disableActions?: boolean;
  emptyState?: ReactNode;
  className?: string;
}

const AUTO_SCROLL_THRESHOLD_PX = 120;

function findScrollContainer(node: HTMLElement | null): HTMLElement | Window {
  if (typeof window === "undefined") {
    return null as unknown as Window;
  }

  let current: HTMLElement | null = node;
  while (current && current !== document.body && current !== document.documentElement) {
    const style = window.getComputedStyle(current);
    const overflowY = style.overflowY;
    if (
      (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") &&
      current.scrollHeight > current.clientHeight + 1
    ) {
      return current;
    }
    current = current.parentElement;
  }

  return window;
}

function getDistanceFromBottom(target: HTMLElement | Window): number {
  if (target === window) {
    const doc = document.documentElement;
    return doc.scrollHeight - window.scrollY - window.innerHeight;
  }
  const el = target as HTMLElement;
  return el.scrollHeight - el.scrollTop - el.clientHeight;
}

export function MessageList({
  messages,
  streamingMessageId = null,
  onToggleLike,
  onRegenerate,
  disableActions = false,
  emptyState,
  className,
}: MessageListProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const prevMessageCountRef = useRef(messages.length);

  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === "assistant") {
        return messages[i].id;
      }
    }
    return null;
  }, [messages]);

  const lastMessage = messages[messages.length - 1];
  const lastMessageId = lastMessage?.id ?? null;
  const lastMessageContentLength = lastMessage?.content.length ?? 0;
  const lastMessageRole = lastMessage?.role ?? null;

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof window === "undefined") return;

    const handleScroll = () => {
      const target = findScrollContainer(el);
      shouldAutoScrollRef.current =
        getDistanceFromBottom(target) <= AUTO_SCROLL_THRESHOLD_PX;
    };

    const scrollTarget = findScrollContainer(el);
    scrollTarget.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      scrollTarget.removeEventListener("scroll", handleScroll);
      window.removeEventListener("scroll", handleScroll);
    };
  }, [messages.length]);

  useEffect(() => {
    const prevCount = prevMessageCountRef.current;
    prevMessageCountRef.current = messages.length;

    if (messages.length === 0) return;

    const appendedNewMessage = messages.length > prevCount;
    if (appendedNewMessage && lastMessageRole === "user") {
      shouldAutoScrollRef.current = true;
    }

    if (!shouldAutoScrollRef.current) return;

    const el = rootRef.current;
    if (!el || typeof window === "undefined") return;

    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const isStreamingActive = Boolean(streamingMessageId);
    const behavior: ScrollBehavior =
      prefersReducedMotion || isStreamingActive ? "auto" : "smooth";

    const target = findScrollContainer(el);
    if (target === window) {
      const doc = document.documentElement;
      window.scrollTo({ top: doc.scrollHeight, behavior });
    } else {
      const scrollEl = target as HTMLElement;
      scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior });
    }
  }, [
    messages.length,
    lastMessageId,
    lastMessageContentLength,
    lastMessageRole,
    streamingMessageId,
  ]);

  return (
    <section
      ref={rootRef}
      aria-label="Percakapan"
      aria-busy={Boolean(streamingMessageId)}
      className={["w-full min-w-0", className].filter(Boolean).join(" ")}
    >
      <div className="mx-auto w-full max-w-[760px] px-4 py-6 md:px-6">
        {messages.length === 0 ? (
          emptyState ?? null
        ) : (
          <div className="flex flex-col gap-4">
            {messages.map((message) => {
              const isStreaming =
                streamingMessageId !== null && message.id === streamingMessageId;
              const isLastAssistant =
                message.role === "assistant" && message.id === lastAssistantId;

              return (
                <MessageItem
                  key={message.id}
                  message={message}
                  isStreaming={isStreaming}
                  isLastAssistant={isLastAssistant}
                  onToggleLike={onToggleLike}
                  onRegenerate={onRegenerate}
                  disableActions={disableActions}
                />
              );
            })}
            <div ref={bottomRef} aria-hidden="true" className="h-px w-full shrink-0" />
          </div>
        )}
      </div>
    </section>
  );
}
