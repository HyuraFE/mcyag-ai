"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  KeyRound,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Composer } from "@/components/Composer";
import { MessageList, type ChatMessageItem } from "@/components/MessageList";
import { type ChatMode } from "@/components/SakugaControls";
import { Sidebar, type SidebarConversation } from "@/components/Sidebar";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { uuidSchema } from "@/lib/validation";

export interface ChatWorkspaceProps {
  initialConversations: SidebarConversation[];
  initialConversationId?: string | null;
  initialConversationTitle?: string | null;
  initialMode?: ChatMode;
  initialMessages?: ChatMessageItem[];
  hasKey: boolean;
  modelId: string | null;
  userEmail?: string | null;
}

interface ErrorBannerState {
  message: string;
  showSettingsLink?: boolean;
}

interface ApiConversationResponse {
  conversation?: {
    id: string;
    title: string;
    mode: ChatMode;
    updatedAt: string;
  };
  messages?: ChatMessageItem[];
}

interface ApiConversationsListResponse {
  conversations?: SidebarConversation[];
}

interface ApiErrorPayload {
  error?: string;
  code?: string;
  conversationId?: string;
}

interface StarterPrompt {
  label: string;
  prompt: string;
  suggestedMode: ChatMode;
}

const STARTER_PROMPTS: readonly StarterPrompt[] = [
  {
    label: "Bedah Matematika",
    prompt:
      "Selesaikan persamaan kuadrat 2x² - 7x + 3 = 0 langkah demi langkah.",
    suggestedMode: "fokus",
  },
  {
    label: "Review Kode",
    prompt:
      "Jelaskan kenapa race condition sering muncul di React useEffect saat fetch data, plus contoh perbaikannya.",
    suggestedMode: "fokus",
  },
  {
    label: "Ngobrol Santai",
    prompt:
      "Hari ini capek banget nugas dari pagi. Temani ngobrol sebentar dong.",
    suggestedMode: "santai",
  },
];

const SETTINGS_RELATED_ERROR_CODES = new Set([
  "SETTINGS_NOT_CONFIGURED",
  "INVALID_SETTINGS",
  "INVALID_BASE_URL",
  "API_KEY_DECRYPT_FAILED",
  "UPSTREAM_AUTH_ERROR",
  "UPSTREAM_MODEL_NOT_FOUND",
  "SSRF_BLOCKED",
]);

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") {
    return true;
  }
  if (error instanceof Error && error.name === "AbortError") {
    return true;
  }
  return false;
}

function shouldOfferSettingsLink(status: number, code?: string): boolean {
  if (status === 422) return true;
  if (code && SETTINGS_RELATED_ERROR_CODES.has(code)) return true;
  return false;
}

export function ChatWorkspace({
  initialConversations,
  initialConversationId = null,
  initialConversationTitle = null,
  initialMode = "santai",
  initialMessages = [],
  hasKey,
  modelId,
  userEmail = null,
}: ChatWorkspaceProps) {
  const router = useRouter();
  const isByokReady = Boolean(hasKey && modelId && modelId.trim().length > 0);

  const [conversations, setConversations] =
    useState<SidebarConversation[]>(initialConversations);
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(initialConversationId);
  const [activeConversationTitle, setActiveConversationTitle] = useState<
    string | null
  >(initialConversationTitle);
  const [mode, setMode] = useState<ChatMode>(initialMode);
  const [messages, setMessages] = useState<ChatMessageItem[]>(initialMessages);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(
    null,
  );
  const [errorBanner, setErrorBanner] = useState<ErrorBannerState | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const followUpSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      if (followUpSyncTimerRef.current) {
        clearTimeout(followUpSyncTimerRef.current);
      }
    };
  }, []);

  const refreshSidebarConversations = useCallback(async () => {
    try {
      const response = await fetch("/api/conversations", {
        method: "GET",
        cache: "no-store",
      });
      if (!response.ok) return;
      const data = (await response.json()) as ApiConversationsListResponse;
      if (mountedRef.current && Array.isArray(data.conversations)) {
        setConversations(data.conversations);
      }
    } catch {
      // Abaikan kegagalan refresh sidebar diam-diam agar percakapan tetap lancar
    }
  }, []);

  const syncConversationFromServer = useCallback(
    async (
      convId: string,
      options?: {
        preservePartialAssistant?: string;
        allowRetryIfMissingPartial?: boolean;
      },
    ) => {
      const loadAndApply = async (allowRetry: boolean): Promise<void> => {
        try {
          const response = await fetch(`/api/conversations/${convId}`, {
            method: "GET",
            cache: "no-store",
          });
          if (!response.ok || !mountedRef.current) return;

          const data = (await response.json()) as ApiConversationResponse;
          if (!mountedRef.current) return;

          if (data.conversation) {
            setActiveConversationTitle(data.conversation.title);
            setMode(data.conversation.mode);
          }

          if (Array.isArray(data.messages)) {
            const serverMessages = data.messages;
            const partialText =
              options?.preservePartialAssistant?.trim() ?? "";
            const lastServerMessage =
              serverMessages[serverMessages.length - 1];

            // Jika user menekan Stop dan server belum selesai menulis teks parsial ke DB,
            // pertahankan teks parsial di layar lalu jadwalkan satu kali sync susulan.
            if (
              partialText.length > 0 &&
              lastServerMessage?.role !== "assistant"
            ) {
              setMessages([
                ...serverMessages,
                {
                  id: `partial-assistant-${Date.now()}`,
                  role: "assistant",
                  content: options?.preservePartialAssistant ?? partialText,
                  feedback: null,
                },
              ]);

              if (allowRetry) {
                if (followUpSyncTimerRef.current) {
                  clearTimeout(followUpSyncTimerRef.current);
                }
                followUpSyncTimerRef.current = setTimeout(() => {
                  void loadAndApply(false);
                }, 450);
              }
              return;
            }

            setMessages(serverMessages);
          }
        } catch {
          // Biarkan state lokal tetap tampil bila sinkronisasi sementara gagal
        }
      };

      await loadAndApply(Boolean(options?.allowRetryIfMissingPartial));
    },
    [],
  );

  const runChatStream = useCallback(
    async (params: {
      payload: {
        conversationId?: string;
        message?: string;
        mode: ChatMode;
        regenerate: boolean;
      };
      tempAssistantId: string;
      previousMessagesSnapshot: ChatMessageItem[];
      restoreInputOnEarlyError?: string;
    }) => {
      const {
        payload,
        tempAssistantId,
        previousMessagesSnapshot,
        restoreInputOnEarlyError,
      } = params;

      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsStreaming(true);
      setStreamingMessageId(tempAssistantId);
      setErrorBanner(null);

      let resolvedConvId: string | null = payload.conversationId ?? null;
      let accumulated = "";
      let wasAborted = false;

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        const headerConvId = response.headers.get("X-Conversation-Id");
        if (headerConvId) {
          resolvedConvId = headerConvId;
        }

        if (!response.ok) {
          let errPayload: ApiErrorPayload = {};
          try {
            errPayload = (await response.json()) as ApiErrorPayload;
          } catch {
            errPayload = {};
          }

          const convIdFromError = errPayload.conversationId ?? resolvedConvId;
          const errorMessage =
            errPayload.error ||
            "Gagal memproses permintaan chat. Coba lagi sebentar.";
          const offerSettings = shouldOfferSettingsLink(
            response.status,
            errPayload.code,
          );

          if (!mountedRef.current) return;

          setErrorBanner({
            message: errorMessage,
            showSettingsLink: offerSettings,
          });

          if (convIdFromError) {
            const isNewlyCreated = convIdFromError !== activeConversationId;
            setActiveConversationId(convIdFromError);
            if (isNewlyCreated && typeof window !== "undefined") {
              window.history.replaceState(
                null,
                "",
                `/chat/${convIdFromError}`,
              );
            }
            await Promise.all([
              syncConversationFromServer(convIdFromError),
              refreshSidebarConversations(),
            ]);
          } else {
            setMessages(previousMessagesSnapshot);
            if (restoreInputOnEarlyError !== undefined) {
              setInput(restoreInputOnEarlyError);
            }
          }
          return;
        }

        if (resolvedConvId && resolvedConvId !== activeConversationId) {
          setActiveConversationId(resolvedConvId);
          if (typeof window !== "undefined") {
            window.history.replaceState(null, "", `/chat/${resolvedConvId}`);
          }
          void refreshSidebarConversations();
        }

        if (response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder("utf-8");

          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              const chunk = decoder.decode(value, { stream: true });
              if (chunk) {
                accumulated += chunk;
                const snapshot = accumulated;
                if (mountedRef.current) {
                  setMessages((prev) =>
                    prev.map((item) =>
                      item.id === tempAssistantId
                        ? { ...item, content: snapshot }
                        : item,
                    ),
                  );
                }
              }
            }

            const trailing = decoder.decode();
            if (trailing) {
              accumulated += trailing;
              const snapshot = accumulated;
              if (mountedRef.current) {
                setMessages((prev) =>
                  prev.map((item) =>
                    item.id === tempAssistantId
                      ? { ...item, content: snapshot }
                      : item,
                  ),
                );
              }
            }
          } catch (readError) {
            if (isAbortError(readError) || controller.signal.aborted) {
              wasAborted = true;
            } else {
              throw readError;
            }
          } finally {
            try {
              reader.releaseLock();
            } catch {
              // Abaikan jika lock sudah dilepas
            }
          }
        }
      } catch (fetchError) {
        if (isAbortError(fetchError) || controller.signal.aborted) {
          wasAborted = true;
        } else if (mountedRef.current) {
          setErrorBanner({
            message:
              "Koneksi ke server terputus saat menerima jawaban. Periksa jaringan lalu coba lagi.",
            showSettingsLink: false,
          });
          if (!accumulated.trim() && !resolvedConvId) {
            setMessages(previousMessagesSnapshot);
            if (restoreInputOnEarlyError !== undefined) {
              setInput(restoreInputOnEarlyError);
            }
          }
        }
      } finally {
        if (mountedRef.current) {
          setIsStreaming(false);
          setStreamingMessageId(null);
        }
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }

      if (!mountedRef.current) return;

      // Jika di-abort sebelum ada teks keluar sama sekali, bersihkan bubble kosong
      if (wasAborted && accumulated.trim().length === 0) {
        setMessages((prev) =>
          prev.filter((item) => item.id !== tempAssistantId),
        );
      }

      if (resolvedConvId) {
        // Beri jeda singkat saat Stop agar callback onAbort server selesai menyimpan ke DB
        if (wasAborted) {
          await new Promise((resolve) => setTimeout(resolve, 180));
        }
        if (!mountedRef.current) return;

        await Promise.all([
          syncConversationFromServer(resolvedConvId, {
            preservePartialAssistant: accumulated,
            allowRetryIfMissingPartial: wasAborted,
          }),
          refreshSidebarConversations(),
        ]);
      }
    },
    [
      activeConversationId,
      refreshSidebarConversations,
      syncConversationFromServer,
    ],
  );

  const handleSendMessage = useCallback(
    async (rawMessage: string, overrideMode?: ChatMode) => {
      if (!isByokReady || isStreaming) return;
      const trimmed = rawMessage.trim();
      if (!trimmed) return;

      const effectiveMode = overrideMode ?? mode;
      if (overrideMode && overrideMode !== mode) {
        setMode(overrideMode);
      }

      const previousMessagesSnapshot = messages;
      const now = Date.now();
      const tempUserId = `temp-user-${now}`;
      const tempAssistantId = `temp-assistant-${now}`;

      setMessages((prev) => [
        ...prev,
        {
          id: tempUserId,
          role: "user",
          content: trimmed,
        },
        {
          id: tempAssistantId,
          role: "assistant",
          content: "",
          feedback: null,
        },
      ]);

      await runChatStream({
        payload: {
          ...(activeConversationId
            ? { conversationId: activeConversationId }
            : {}),
          message: trimmed,
          mode: effectiveMode,
          regenerate: false,
        },
        tempAssistantId,
        previousMessagesSnapshot,
        restoreInputOnEarlyError: trimmed,
      });
    },
    [activeConversationId, isByokReady, isStreaming, messages, mode, runChatStream],
  );

  const handleStopStreaming = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleRegenerate = useCallback(async () => {
    if (!isByokReady || isStreaming || !activeConversationId) return;

    const previousMessagesSnapshot = messages;
    const trimmedMessages =
      messages.length > 0 && messages[messages.length - 1].role === "assistant"
        ? messages.slice(0, -1)
        : messages;

    const tempAssistantId = `temp-assistant-regen-${Date.now()}`;

    setMessages([
      ...trimmedMessages,
      {
        id: tempAssistantId,
        role: "assistant",
        content: "",
        feedback: null,
      },
    ]);

    await runChatStream({
      payload: {
        conversationId: activeConversationId,
        mode,
        regenerate: true,
      },
      tempAssistantId,
      previousMessagesSnapshot,
    });
  }, [
    activeConversationId,
    isByokReady,
    isStreaming,
    messages,
    mode,
    runChatStream,
  ]);

  const handleModeChange = useCallback(
    async (nextMode: ChatMode) => {
      if (nextMode === mode) return;
      const prevMode = mode;
      setMode(nextMode);

      if (!activeConversationId) return;

      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === activeConversationId ? { ...conv, mode: nextMode } : conv,
        ),
      );

      try {
        const response = await fetch(
          `/api/conversations/${activeConversationId}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mode: nextMode }),
          },
        );

        if (!response.ok) {
          throw new Error("PATCH_MODE_FAILED");
        }
      } catch {
        if (!mountedRef.current) return;
        setMode(prevMode);
        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === activeConversationId
              ? { ...conv, mode: prevMode }
              : conv,
          ),
        );
        setErrorBanner({
          message: "Gagal menyimpan perubahan mode percakapan. Coba lagi.",
          showSettingsLink: false,
        });
      }
    },
    [activeConversationId, mode],
  );

  const handleToggleLike = useCallback(
    async (messageId: string, nextLiked: boolean) => {
      if (!uuidSchema.safeParse(messageId).success) {
        return;
      }

      const nextFeedback = nextLiked ? "like" : null;
      const prevFeedback = nextLiked ? null : "like";

      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === messageId ? { ...msg, feedback: nextFeedback } : msg,
        ),
      );

      try {
        const response = await fetch(`/api/messages/${messageId}/feedback`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ feedback: nextFeedback }),
        });

        if (!response.ok) {
          throw new Error("FEEDBACK_UPDATE_FAILED");
        }
      } catch {
        if (!mountedRef.current) return;
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === messageId ? { ...msg, feedback: prevFeedback } : msg,
          ),
        );
        setErrorBanner({
          message: "Gagal memperbarui reaksi suka. Coba lagi sebentar.",
          showSettingsLink: false,
        });
      }
    },
    [],
  );

  const handleNewChat = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (followUpSyncTimerRef.current) {
      clearTimeout(followUpSyncTimerRef.current);
      followUpSyncTimerRef.current = null;
    }

    setMobileDrawerOpen(false);
    setActiveConversationId(null);
    setActiveConversationTitle(null);
    setMessages([]);
    setInput("");
    setIsStreaming(false);
    setStreamingMessageId(null);
    setErrorBanner(null);

    if (initialConversationId !== null) {
      router.push("/chat");
    } else if (
      typeof window !== "undefined" &&
      window.location.pathname !== "/chat"
    ) {
      window.history.replaceState(null, "", "/chat");
    }
  }, [initialConversationId, router]);

  const handleSelectConversation = useCallback(
    (id: string) => {
      setMobileDrawerOpen(false);
      if (id === activeConversationId) return;

      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      router.push(`/chat/${id}`);
    },
    [activeConversationId, router],
  );

  const handleRenameConversation = useCallback(
    async (id: string, nextTitle: string) => {
      const response = await fetch(`/api/conversations/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: nextTitle }),
      });

      if (!response.ok) {
        throw new Error("RENAME_FAILED");
      }

      const data = (await response.json()) as ApiConversationResponse;
      const updatedTitle = data.conversation?.title ?? nextTitle;
      const updatedAt =
        data.conversation?.updatedAt ?? new Date().toISOString();

      if (!mountedRef.current) return;

      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === id
            ? { ...conv, title: updatedTitle, updatedAt }
            : conv,
        ),
      );

      if (id === activeConversationId) {
        setActiveConversationTitle(updatedTitle);
      }
    },
    [activeConversationId],
  );

  const handleDeleteConversation = useCallback(
    async (id: string) => {
      const response = await fetch(`/api/conversations/${id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        throw new Error("DELETE_FAILED");
      }

      if (!mountedRef.current) return;

      setConversations((prev) => prev.filter((conv) => conv.id !== id));

      if (id === activeConversationId) {
        handleNewChat();
      }
    },
    [activeConversationId, handleNewChat],
  );

  const handleLogout = useCallback(async () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (isSupabaseConfigured()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    setMobileDrawerOpen(false);
    router.push("/login");
    router.refresh();
  }, [router]);

  const headerTitle = activeConversationTitle || "Miyagi";
  const headerSubtitle = isByokReady
    ? `${mode === "fokus" ? "Mode Fokus" : "Mode Santai"} · ${modelId}`
    : "BYOK belum diatur";

  const emptyStateNode = !isByokReady ? (
    <div className="mx-auto my-6 w-full max-w-[560px]">
      <section
        aria-labelledby="onboarding-byok-heading"
        className="rounded-[var(--sk-r)] border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[var(--sk-card)] p-6 sm:p-7"
        style={{ boxShadow: "var(--sk-sh)" }}
      >
        <div className="mb-4 flex items-center gap-3">
          <div
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[var(--sk-soft)] text-sm font-bold text-[var(--sk-ink)]"
          >
            M
          </div>
          <div className="min-w-0">
            <h1
              id="onboarding-byok-heading"
              className="text-lg font-bold leading-tight text-[var(--sk-ink)]"
            >
              Atur API Key &amp; Model Dulu
            </h1>
            <p className="text-[13px] text-[#58547d]">
              Setup BYOK sekali jalan sebelum mulai ngobrol
            </p>
          </div>
        </div>

        <p className="text-[15px] leading-[1.6] text-[var(--sk-ink)]">
          <em className="text-[#3d396e]">Menghela napas pelan.</em> Kamu mau
          ngobrol tapi API key dan model belum dipasang? Atur dulu koneksi
          provider AI kamu di Pengaturan, baru balik ke sini.
        </p>

        <ul className="mt-4 space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-4 py-3 text-[13.5px] text-[var(--sk-ink)]">
          <li className="flex items-start gap-2">
            <KeyRound
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sk-ink)]"
              aria-hidden="true"
            />
            <span>
              Mendukung Pylex Router, OpenRouter, OpenAI, atau endpoint HTTPS
              OpenAI-compatible lainnya.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <Settings
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sk-ink)]"
              aria-hidden="true"
            />
            <span>
              API key dienkripsi AES-256-GCM di server dan tidak pernah dikirim
              kembali ke browser.
            </span>
          </li>
        </ul>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Link
            href="/settings"
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-[var(--sk-r)] border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[var(--sk-ink)] px-5 py-2 text-[14.5px] font-semibold text-[var(--sk-on-pri)] transition-transform active:translate-x-[1px] active:translate-y-[1px]"
            style={{ boxShadow: "var(--sk-btn-sh)" }}
          >
            <span>Atur API Key &amp; Model</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </div>
  ) : (
    <div className="mx-auto my-6 w-full max-w-[620px]">
      <div className="mb-6 flex flex-col items-start gap-3">
        <div className="flex items-center gap-3">
          <div
            aria-hidden="true"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[var(--sk-soft)] text-base font-bold text-[var(--sk-ink)]"
          >
            M
          </div>
          <div>
            <h1 className="text-lg font-bold leading-tight text-[var(--sk-ink)]">
              Miyagi
            </h1>
            <p className="text-[13px] text-[#58547d]">
              {mode === "fokus"
                ? "Mode Fokus · Matematika, sains & kode"
                : "Mode Santai · Teman ngobrol & belajar"}
            </p>
          </div>
        </div>

        <p className="text-[15px] leading-[1.6] text-[var(--sk-ink)]">
          {mode === "fokus" ? (
            <>
              <em className="text-[#3d396e]">Melirik singkat.</em> Kalau ada
              soal matematika, fisika, atau kode yang bikin mentok, langsung
              tulis di bawah. Biar cepat selesai.
            </>
          ) : (
            <>
              <em className="text-[#3d396e]">Melipat tangan pelan.</em> Ada
              urusan apa? Mau cerita, bahas tugas, atau tanya sesuatu, langsung
              bilang saja, tidak usah pakai basa-basi.
            </>
          )}
        </p>
      </div>

      <div className="space-y-2">
        <p className="flex items-center gap-1.5 text-[12.5px] font-semibold tracking-wide text-[#58547d] uppercase">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Coba mulai dengan</span>
        </p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {STARTER_PROMPTS.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={isStreaming}
              onClick={() =>
                void handleSendMessage(item.prompt, item.suggestedMode)
              }
              className="flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-card)] p-3.5 text-left transition-colors hover:bg-[var(--bg-bubble-user)] disabled:cursor-not-allowed disabled:opacity-55"
              style={{ boxShadow: "2px 2px 0 var(--sk-soft)" }}
            >
              <span className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--sk-ink)]">
                {item.label}
              </span>
              <span className="text-[13.5px] leading-snug font-medium text-[var(--sk-ink)]">
                {item.prompt}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  const sidebarNode = (
    <Sidebar
      conversations={conversations}
      activeConversationId={activeConversationId}
      onSelectConversation={handleSelectConversation}
      onNewChat={handleNewChat}
      onRenameConversation={handleRenameConversation}
      onDeleteConversation={handleDeleteConversation}
      onLogout={handleLogout}
      userEmail={userEmail}
      settingsHref="/settings"
      isSettingsActive={false}
      disableActions={isStreaming}
      onCloseMobile={() => setMobileDrawerOpen(false)}
    />
  );

  const headerRightNode = !isByokReady ? (
    <Link
      href="/settings"
      className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-ink)] px-3 py-1.5 text-[12.5px] font-semibold text-[var(--sk-on-pri)] hover:bg-[#2d2966]"
    >
      <Settings className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Pengaturan</span>
    </Link>
  ) : (
    <span className="hidden items-center rounded-full border border-[var(--border-subtle)] bg-[var(--sk-card)] px-2.5 py-1 text-[12px] font-semibold text-[var(--sk-ink)] sm:inline-flex">
      {mode === "fokus" ? "Fokus" : "Santai"}
    </span>
  );

  return (
    <AppShell
      sidebar={sidebarNode}
      headerTitle={headerTitle}
      headerSubtitle={headerSubtitle}
      headerRight={headerRightNode}
      mobileDrawerOpen={mobileDrawerOpen}
      onMobileDrawerOpenChange={setMobileDrawerOpen}
    >
      <div className="flex min-h-full w-full min-w-0 flex-1 flex-col">
        <MessageList
          messages={messages}
          streamingMessageId={streamingMessageId}
          onToggleLike={handleToggleLike}
          onRegenerate={activeConversationId ? handleRegenerate : undefined}
          disableActions={isStreaming || !isByokReady}
          emptyState={emptyStateNode}
          className="flex-1"
        />

        {errorBanner && (
          <div className="mx-auto w-full max-w-[760px] px-4 pt-2 md:px-6">
            <div
              role="alert"
              className="flex items-start justify-between gap-3 rounded-xl border-[1.5px] border-[var(--sk-acc)] bg-[#fff2f7] px-3.5 py-2.5 text-[13.5px] leading-snug text-[var(--sk-ink)]"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sk-ink)]"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="m-0 font-medium">{errorBanner.message}</p>
                  {errorBanner.showSettingsLink && (
                    <Link
                      href="/settings"
                      className="inline-flex items-center gap-1 font-semibold text-[#4b42c3] underline underline-offset-2 hover:text-[var(--sk-ink)]"
                    >
                      <span>Periksa Pengaturan BYOK</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                aria-label="Tutup pesan error"
                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--sk-ink)] hover:bg-[var(--sk-card)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <Composer
          value={input}
          onChange={setInput}
          onSend={(text) => void handleSendMessage(text)}
          onStop={handleStopStreaming}
          mode={mode}
          onModeChange={(nextMode) => void handleModeChange(nextMode)}
          isStreaming={isStreaming}
          disabledByOnboarding={!isByokReady}
          settingsHref="/settings"
        />
      </div>
    </AppShell>
  );
}

export default ChatWorkspace;
