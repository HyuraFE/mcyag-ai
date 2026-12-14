"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { BookOpen, Code2, Sparkles, Square, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { MessageList, type ChatMessageItem } from "@/components/MessageList";
import {
  SakugaModeSwitch,
  SakugaNewChatButton,
  SakugaSendButton,
  type ChatMode,
  type SakugaTriggerHandle,
} from "@/components/SakugaControls";
import { Sidebar, type SidebarConversation } from "@/components/Sidebar";

interface PreviewConversation extends SidebarConversation {
  messages: ChatMessageItem[];
}

const INITIAL_CONVERSATIONS: PreviewConversation[] = [
  {
    id: "conv-showcase",
    title: "Showcase Miyagi: Santai, Math & Kode",
    mode: "santai",
    updatedAt: "2026-12-14T18:00:00Z",
    messages: [
      {
        id: "msg-santai-user",
        role: "user",
        content:
          "Miyagi, malam ini aku agak buntu ngerjain tugas. Temenin sebentar dong sambil mulai dari santai dulu.",
        createdAt: "2026-12-14T17:52:00Z",
      },
      {
        id: "msg-santai-ai",
        role: "assistant",
        content: [
          "*menghela napas pelan sambil melirik sekilas*",
          "",
          "Kenapa juga aku harus ngurusin kebiasaanmu yang suka menunda sampai malam begini... Ya sudahlah, kebetulan aku juga belum tidur.",
          "",
          "*melipat tangan di dada*",
          "",
          "Tunjukkan saja bagian mana yang bikin kamu buntu. Jangan cuma mengeluh, biar cepat selesai dan aku tidak buang-buang waktu.",
        ].join("\n"),
        feedback: null,
        modelUsed: "miyagi-dev-preview",
        createdAt: "2026-12-14T17:52:30Z",
      },
      {
        id: "msg-math-user",
        role: "user",
        content:
          "Oke, masuk mode Fokus ya. Tolong selesaikan persamaan kuadrat 2x² - 5x - 3 = 0 pakai langkah lengkap.",
        createdAt: "2026-12-14T17:55:00Z",
      },
      {
        id: "msg-math-ai",
        role: "assistant",
        content: [
          "*mendecak pelan* Bukannya ini materi dasar ya? Baiklah, perhatikan baik-baik supaya tidak salah tanda lagi.",
          "",
          "📌 **Diketahui & Ditanya**",
          "- Persamaan kuadrat: **2x² - 5x - 3 = 0**",
          "- Koefisien: **a = 2**, **b = -5**, **c = -3** (syarat **a ≠ 0** terpenuhi)",
          "- Ditanya: Nilai akar **x₁** dan **x₂**.",
          "",
          "📐 **Rumus / Konsep Dasar**",
          "- Diskriminan: **D = b² - 4 × a × c**",
          "- Rumus ABC: **x = (-b ± √D) ÷ (2 × a)**",
          "",
          "🔢 **Langkah Pengerjaan**",
          "1. Hitung nilai diskriminan **D**:",
          "   **D = (-5)² - 4 × 2 × (-3) = 25 - (-24) = 25 + 24 = 49**",
          "2. Hitung akar kuadrat dari diskriminan:",
          "   **√D = √49 = 7**",
          "3. Substitusi ke rumus ABC:",
          "   **x = (-(-5) ± 7) ÷ (2 × 2) = (5 ± 7) ÷ 4**",
          "4. Cari masing-masing akar persamaan:",
          "   - **x₁ = (5 + 7) ÷ 4 = 12 ÷ 4 = 3**",
          "   - **x₂ = (5 - 7) ÷ 4 = -2 ÷ 4 = -½** (atau **-0,5**)",
          "",
          "🎯 **Jawaban Akhir**",
          "**x₁ = 3** dan **x₂ = -½** (himpunan penyelesaian: **{ -½, 3 }**).",
        ].join("\n"),
        feedback: "like",
        modelUsed: "miyagi-dev-preview",
        createdAt: "2026-12-14T17:55:45Z",
      },
      {
        id: "msg-code-user",
        role: "user",
        content:
          "Sekalian dong, kasih contoh helper TypeScript buat strip blok <think> pas streaming dan ringkas perilakunya dalam tabel.",
        createdAt: "2026-12-14T17:59:00Z",
      },
      {
        id: "msg-code-ai",
        role: "assistant",
        content: [
          "*melirik layar dengan ekspresi datar* Pakai state machine ringan supaya tag `<think>` yang terpotong di tengah chunk tidak bocor ke UI.",
          "",
          "```ts",
          "export function stripThinkChunk(",
          "  chunk: string,",
          "  inThinkBlock: boolean,",
          "): { visible: string; inThinkBlock: boolean } {",
          '  let visible = "";',
          "  let inside = inThinkBlock;",
          "  let cursor = 0;",
          "",
          "  while (cursor < chunk.length) {",
          '    const marker = inside ? "</think>" : "<think>";',
          "    const foundAt = chunk.indexOf(marker, cursor);",
          "    if (foundAt === -1) {",
          "      if (!inside) visible += chunk.slice(cursor);",
          "      break;",
          "    }",
          "    if (!inside) visible += chunk.slice(cursor, foundAt);",
          "    inside = !inside;",
          "    cursor = foundAt + marker.length;",
          "  }",
          "",
          "  return { visible, inThinkBlock: inside };",
          "}",
          "```",
          "",
          "Ringkasan perilaku helper `stripThinkChunk` di atas:",
          "",
          "| Kasus Input | Status `inThinkBlock` | Output ke UI | Kompleksitas |",
          "| :--- | :--- | :--- | :--- |",
          "| Teks normal tanpa tag | `false` | Tampil utuh | O(n) |",
          "| Blok `<think>...</think>` penuh | `false` | Dibuang bersih | O(n) |",
          "| Tag terbuka lintas chunk | `true` | Ditahan sampai tutup | O(n) |",
          "",
          "Pastikan kamu juga mem-flush buffer secara aman saat `AbortController` memutus stream. Jangan sampai ada sisa tag aneh di riwayat pesan.",
        ].join("\n"),
        feedback: null,
        modelUsed: "miyagi-dev-preview",
        createdAt: "2026-12-14T18:00:00Z",
      },
    ],
  },
  {
    id: "conv-santai",
    title: "Obrolan Santai & Batas Sistem",
    mode: "santai",
    updatedAt: "2026-12-14T16:20:00Z",
    messages: [
      {
        id: "msg-s2-user-1",
        role: "user",
        content:
          "Miyagi, bisa bantu cek RAM VPS sama jalankan perintah SSH di server nggak?",
        createdAt: "2026-12-14T16:18:00Z",
      },
      {
        id: "msg-s2-ai-1",
        role: "assistant",
        content: [
          "*mengerutkan kening lalu melirik sinis*",
          "",
          "Hah? Mau ngapain utak-atik sistem segala? Kuncinya dipegang Owner, bukan urusanku juga. Jangan aneh-aneh, kalau servernya rusak nanti malah bikin repot.",
          "",
          "*membuang muka sedikit*",
          "",
          "Kalau mau diskusi kode, konsep jaringan, atau soal kuliah, baru tunjukkan ke aku.",
        ].join("\n"),
        feedback: null,
        modelUsed: "miyagi-dev-preview",
        createdAt: "2026-12-14T16:20:00Z",
      },
    ],
  },
  {
    id: "conv-math",
    title: "Latihan Matematika Fokus",
    mode: "fokus",
    updatedAt: "2026-12-13T19:45:00Z",
    messages: [
      {
        id: "msg-m2-user-1",
        role: "user",
        content:
          "Hitung panjang sisi miring segitiga siku-siku dengan alas 6 cm dan tinggi 8 cm.",
        createdAt: "2026-12-13T19:44:00Z",
      },
      {
        id: "msg-m2-ai-1",
        role: "assistant",
        content: [
          "*mengetuk meja pelan* Ini langsung selesai dengan teorema Pythagoras.",
          "",
          "📌 **Diketahui & Ditanya**",
          "- Alas segitiga: **a = 6 cm**",
          "- Tinggi segitiga: **b = 8 cm**",
          "- Ditanya: Panjang sisi miring (**c**).",
          "",
          "📐 **Rumus / Konsep Dasar**",
          "- Teorema Pythagoras: **c² = a² + b²** sehingga **c = √(a² + b²)**",
          "",
          "🔢 **Langkah Pengerjaan**",
          "1. Kuadratkan masing-masing sisi tegak:",
          "   **a² = 6² = 36** dan **b² = 8² = 64**",
          "2. Jumlahkan keduanya:",
          "   **c² = 36 + 64 = 100**",
          "3. Tarik akar kuadrat positif (karena panjang sisi **c > 0**):",
          "   **c = √100 = 10**",
          "",
          "🎯 **Jawaban Akhir**",
          "Panjang sisi miring segitiga siku-siku adalah **10 cm**.",
        ].join("\n"),
        feedback: null,
        modelUsed: "miyagi-dev-preview",
        createdAt: "2026-12-13T19:45:00Z",
      },
    ],
  },
  {
    id: "conv-code",
    title: "Debugging Validasi URL HTTPS",
    mode: "fokus",
    updatedAt: "2026-12-12T21:10:00Z",
    messages: [
      {
        id: "msg-c2-user-1",
        role: "user",
        content:
          "Kenapa validasi custom base_url wajib menolak alamat ::ffff:127.0.0.1?",
        createdAt: "2026-12-12T21:08:00Z",
      },
      {
        id: "msg-c2-ai-1",
        role: "assistant",
        content: [
          "Karena `::ffff:127.0.0.1` adalah bentuk IPv4-mapped IPv6 untuk loopback `127.0.0.1`. Kalau filter SSRF cuma mengecek string `127.` biasa, celah itu bakal lolos.",
          "",
          "```ts",
          "export function normalizeMappedIpv4(ip: string): string {",
          '  const lower = ip.toLowerCase();',
          '  return lower.startsWith("::ffff:") ? lower.slice(7) : lower;',
          "}",
          "```",
          "",
          "Selalu normalisasi hasil `dns.lookup(..., { all: true })` sebelum mengecek daftar CIDR private, lalu matikan redirect otomatis dengan `redirect: 'error'`.",
        ].join("\n"),
        feedback: null,
        modelUsed: "miyagi-dev-preview",
        createdAt: "2026-12-12T21:10:00Z",
      },
    ],
  },
];

const QUICK_STARTERS: ReadonlyArray<{
  label: string;
  mode: ChatMode;
  prompt: string;
  icon: "santai" | "math" | "code";
}> = [
  {
    label: "Sapa Miyagi (Santai)",
    mode: "santai",
    prompt: "Miyagi, boleh istirahat sebentar sambil ngobrol santai dulu nggak?",
    icon: "santai",
  },
  {
    label: "Soal Matematika Fokus",
    mode: "fokus",
    prompt: "Tolong hitung akar persamaan x² - 7x + 12 = 0 dengan 4 blok lengkap.",
    icon: "math",
  },
  {
    label: "Contoh Kode TypeScript",
    mode: "fokus",
    prompt: "Buatkan fungsi TypeScript singkat untuk debounce input pencarian.",
    icon: "code",
  },
];

function buildSimulatedReply(prompt: string, mode: ChatMode): string {
  const lower = prompt.toLowerCase();

  if (/\b(vps|ssh|ram|terminal|server|sudo)\b/.test(lower)) {
    return [
      "*melirik sinis sambil melipat tangan*",
      "",
      "Hah? Mau ngapain utak-atik sistem segala? Kuncinya dipegang Owner, bukan urusanku juga. Jangan aneh-aneh, kalau servernya rusak nanti malah bikin repot.",
    ].join("\n");
  }

  if (
    /\b(persamaan|kuadrat|akar|hitung|matematika|rumus|luas|keliling)\b/.test(
      lower,
    ) ||
    /[²³√±×÷]/.test(prompt)
  ) {
    return [
      "*menghela napas tipis* Baiklah, aku tuliskan langkahnya yang rapi supaya kamu tidak salah hitung lagi.",
      "",
      "📌 **Diketahui & Ditanya**",
      "- Persamaan contoh: **x² - 7x + 12 = 0**",
      "- Koefisien: **a = 1**, **b = -7**, **c = 12** (**a ≠ 0**)",
      "- Ditanya: Nilai akar **x₁** dan **x₂**.",
      "",
      "📐 **Rumus / Konsep Dasar**",
      "- Diskriminan: **D = b² - 4 × a × c**",
      "- Rumus ABC: **x = (-b ± √D) ÷ (2 × a)**",
      "",
      "🔢 **Langkah Pengerjaan**",
      "1. Hitung diskriminan: **D = (-7)² - 4 × 1 × 12 = 49 - 48 = 1**",
      "2. Tarik akar: **√D = √1 = 1**",
      "3. Substitusi ke rumus: **x = (7 ± 1) ÷ 2**",
      "   - **x₁ = (7 + 1) ÷ 2 = 4**",
      "   - **x₂ = (7 - 1) ÷ 2 = 3**",
      "",
      "🎯 **Jawaban Akhir**",
      "**x₁ = 4** dan **x₂ = 3**.",
    ].join("\n");
  }

  if (/\b(kode|code|typescript|python|fungsi|bug|debounce|debug)\b/.test(lower)) {
    return [
      "*mengetik cepat dengan raut serius* Ini implementasi ringkas yang aman dari kebocoran timer.",
      "",
      "```ts",
      "export function createDebounce<T extends unknown[]>(",
      "  fn: (...args: T) => void,",
      "  delayMs = 200,",
      ") {",
      "  let timer: ReturnType<typeof setTimeout> | null = null;",
      "  return (...args: T) => {",
      "    if (timer) clearTimeout(timer);",
      "    timer = setTimeout(() => fn(...args), delayMs);",
      "  };",
      "}",
      "```",
      "",
      "Pastikan `clearTimeout` dipanggil juga saat komponen di-unmount supaya tidak ada pemanggilan ganda.",
    ].join("\n");
  }

  if (mode === "fokus") {
    return [
      "*memandang catatan dengan datar* Ini simulasi mode **Fokus** di `/dev-preview`.",
      "",
      "- Topik yang kamu kirim: **" + prompt.slice(0, 72) + "**",
      "- Mode aktif: **Fokus** (jawaban langsung ke inti, ringkas, tanpa basa-basi).",
      "- Coba kirim soal matematika atau pertanyaan kode untuk melihat format 4 blok Unicode dan blok `shiki` secara langsung.",
    ].join("\n");
  }

  return [
    "*melirik sekilas lalu membuang muka*",
    "",
    "Ya, pesanmu sudah kubaca. Ini baru simulasi lokal `/dev-preview`, jadi jangan harap aku ikut panik kalau kamu cuma mengetes tombol.",
    "",
    "*menghela napas pelan*",
    "",
    "Kalau mau lihat cara kerjaku yang lebih serius, geser saja switch di kiri bawah ke mode **Fokus**. Tapi jangan lupa tetap dikerjakan sendiri juga.",
  ].join("\n");
}

function deriveTitleFromPrompt(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, " ").trim();
  if (!cleaned) return "Obrolan Baru";
  return cleaned.length > 48 ? `${cleaned.slice(0, 48).trimEnd()}...` : cleaned;
}

export function DevPreviewClient() {
  const [conversations, setConversations] = useState<PreviewConversation[]>(
    INITIAL_CONVERSATIONS,
  );
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(INITIAL_CONVERSATIONS[0].id);
  const [draftMode, setDraftMode] = useState<ChatMode>("santai");
  const [draft, setDraft] = useState("");
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(
    null,
  );
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const sendButtonRef = useRef<SakugaTriggerHandle>(null);
  const streamTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idCounterRef = useRef(1);

  const activeConversation = useMemo(
    () =>
      conversations.find((item) => item.id === activeConversationId) ?? null,
    [conversations, activeConversationId],
  );

  const activeMode: ChatMode = activeConversation?.mode ?? draftMode;
  const activeMessages: ChatMessageItem[] = activeConversation?.messages ?? [];
  const isStreaming = streamingMessageId !== null;

  const sidebarItems: SidebarConversation[] = useMemo(
    () =>
      conversations.map(({ id, title, mode, updatedAt }) => ({
        id,
        title,
        mode,
        updatedAt,
      })),
    [conversations],
  );

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = setTimeout(() => {
      setNotice(null);
    }, 4000);
  }, []);

  const stopStreamInterval = useCallback(() => {
    if (streamTimerRef.current) {
      clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopStreamInterval();
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, [stopStreamInterval]);

  const resizeTextarea = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(180, Math.max(44, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
  }, []);

  useEffect(() => {
    resizeTextarea(textareaRef.current);
  }, [draft, resizeTextarea]);

  const startSimulatedStream = useCallback(
    (conversationId: string, assistantMessageId: string, fullText: string) => {
      stopStreamInterval();
      setStreamingMessageId(assistantMessageId);

      let cursor = 0;
      const chunkSize = 10;

      streamTimerRef.current = setInterval(() => {
        cursor = Math.min(fullText.length, cursor + chunkSize);
        const partial = fullText.slice(0, cursor);

        setConversations((prev) =>
          prev.map((conv) => {
            if (conv.id !== conversationId) return conv;
            return {
              ...conv,
              messages: conv.messages.map((msg) =>
                msg.id === assistantMessageId
                  ? { ...msg, content: partial }
                  : msg,
              ),
            };
          }),
        );

        if (cursor >= fullText.length) {
          stopStreamInterval();
          setStreamingMessageId(null);
        }
      }, 36);
    },
    [stopStreamInterval],
  );

  const handleStopStreaming = useCallback(() => {
    if (!isStreaming) return;
    stopStreamInterval();
    const stoppedId = streamingMessageId;
    setStreamingMessageId(null);

    if (stoppedId && activeConversationId) {
      setConversations((prev) =>
        prev.map((conv) => {
          if (conv.id !== activeConversationId) return conv;
          return {
            ...conv,
            messages: conv.messages.filter(
              (msg) => msg.id !== stoppedId || msg.content.trim().length > 0,
            ),
          };
        }),
      );
    }

    showNotice("Simulasi streaming dihentikan. Teks parsial tetap dipertahankan.");
  }, [
    activeConversationId,
    isStreaming,
    showNotice,
    stopStreamInterval,
    streamingMessageId,
  ]);

  const sendMessageText = useCallback(
    (rawText: string, overrideMode?: ChatMode) => {
      if (isStreaming) return;
      const trimmed = rawText.trim();
      if (!trimmed) {
        textareaRef.current?.focus();
        showNotice(
          "Tulis pesan dulu di kotak input, lalu tekan Enter atau klik Kirim.",
        );
        return;
      }

      const nextSeq = idCounterRef.current++;
      const targetMode = overrideMode ?? activeMode;
      const userMsgId = `preview-user-${nextSeq}`;
      const assistantMsgId = `preview-ai-${nextSeq}`;
      const nowIso = "2026-12-14T18:10:00Z";

      const userMessage: ChatMessageItem = {
        id: userMsgId,
        role: "user",
        content: trimmed,
        createdAt: nowIso,
      };
      const assistantPlaceholder: ChatMessageItem = {
        id: assistantMsgId,
        role: "assistant",
        content: "",
        feedback: null,
        modelUsed: "miyagi-dev-preview",
        createdAt: nowIso,
      };

      let targetConvId = activeConversationId;

      if (!targetConvId) {
        targetConvId = `conv-preview-${nextSeq}`;
        const newConv: PreviewConversation = {
          id: targetConvId,
          title: deriveTitleFromPrompt(trimmed),
          mode: targetMode,
          updatedAt: nowIso,
          messages: [userMessage, assistantPlaceholder],
        };
        setConversations((prev) => [newConv, ...prev]);
        setActiveConversationId(targetConvId);
      } else {
        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === targetConvId
              ? {
                  ...conv,
                  mode: targetMode,
                  updatedAt: nowIso,
                  messages: [
                    ...conv.messages,
                    userMessage,
                    assistantPlaceholder,
                  ],
                }
              : conv,
          ),
        );
      }

      setDraft("");
      const reply = buildSimulatedReply(trimmed, targetMode);
      startSimulatedStream(targetConvId, assistantMsgId, reply);
    },
    [
      activeConversationId,
      activeMode,
      isStreaming,
      showNotice,
      startSimulatedStream,
    ],
  );

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      if (isStreaming) return;
      if (draft.trim().length > 0) {
        sendButtonRef.current?.trigger();
      }
      sendMessageText(draft);
    }
  };

  const handleModeChange = useCallback(
    (nextMode: ChatMode) => {
      setDraftMode(nextMode);
      if (activeConversationId) {
        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === activeConversationId
              ? { ...conv, mode: nextMode }
              : conv,
          ),
        );
      }
      showNotice(
        `Mode percakapan diubah ke ${nextMode === "fokus" ? "Fokus" : "Santai"}.`,
      );
    },
    [activeConversationId, showNotice],
  );

  const handleNewChat = useCallback(() => {
    stopStreamInterval();
    setStreamingMessageId(null);
    setActiveConversationId(null);
    setDraft("");
    setMobileDrawerOpen(false);
    showNotice("Sesi baru siap dimulai. Pilih mode atau ketik pesan ke Miyagi.");
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, [showNotice, stopStreamInterval]);

  const handleSelectConversation = useCallback(
    (id: string) => {
      if (id === activeConversationId) return;
      stopStreamInterval();
      setStreamingMessageId(null);
      setActiveConversationId(id);
      setMobileDrawerOpen(false);
    },
    [activeConversationId, stopStreamInterval],
  );

  const handleRenameConversation = useCallback(
    (id: string, nextTitle: string) => {
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === id ? { ...conv, title: nextTitle } : conv,
        ),
      );
      showNotice(`Judul percakapan diubah menjadi "${nextTitle}".`);
    },
    [showNotice],
  );

  const handleDeleteConversation = useCallback(
    (id: string) => {
      if (id === activeConversationId) {
        stopStreamInterval();
        setStreamingMessageId(null);
      }
      setConversations((prev) => {
        const remaining = prev.filter((conv) => conv.id !== id);
        if (id === activeConversationId) {
          setActiveConversationId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
      showNotice("Percakapan sampel dihapus dari state lokal dev preview.");
    },
    [activeConversationId, showNotice, stopStreamInterval],
  );

  const handleToggleLike = useCallback(
    (messageId: string, nextLiked: boolean) => {
      if (!activeConversationId) return;
      setConversations((prev) =>
        prev.map((conv) => {
          if (conv.id !== activeConversationId) return conv;
          return {
            ...conv,
            messages: conv.messages.map((msg) =>
              msg.id === messageId
                ? { ...msg, feedback: nextLiked ? "like" : null }
                : msg,
            ),
          };
        }),
      );
    },
    [activeConversationId],
  );

  const handleRegenerate = useCallback(() => {
    if (!activeConversation || isStreaming) return;
    const msgs = activeConversation.messages;
    const lastAssistantIdx = [...msgs]
      .reverse()
      .findIndex((msg) => msg.role === "assistant");
    if (lastAssistantIdx === -1) return;

    const actualIdx = msgs.length - 1 - lastAssistantIdx;
    const prevUserMsg = [...msgs.slice(0, actualIdx)]
      .reverse()
      .find((msg) => msg.role === "user");
    const promptBasis = prevUserMsg?.content ?? "Regenerate jawaban Miyagi";

    const nextSeq = idCounterRef.current++;
    const newAssistantId = `preview-regen-${nextSeq}`;
    const replacement: ChatMessageItem = {
      id: newAssistantId,
      role: "assistant",
      content: "",
      feedback: null,
      modelUsed: "miyagi-dev-preview",
      createdAt: "2026-12-14T18:12:00Z",
    };

    const convId = activeConversation.id;
    setConversations((prev) =>
      prev.map((conv) => {
        if (conv.id !== convId) return conv;
        const withoutLast = conv.messages.filter((_, idx) => idx !== actualIdx);
        return {
          ...conv,
          messages: [...withoutLast, replacement],
        };
      }),
    );

    const regenReply = buildSimulatedReply(
      promptBasis,
      activeConversation.mode,
    );
    startSimulatedStream(convId, newAssistantId, regenReply);
  }, [activeConversation, isStreaming, startSimulatedStream]);

  const handlePreviewSettings = useCallback(() => {
    showNotice(
      "Mode Dev Preview: Pengaturan BYOK tidak memerlukan Supabase live. Buka /settings saat backend aktif.",
    );
  }, [showNotice]);

  const handlePreviewLogout = useCallback(() => {
    showNotice(
      "Mode Dev Preview: Sesi hanya disimulasikan di browser, tidak ada akun Supabase yang perlu keluar.",
    );
  }, [showNotice]);

  const sidebarNode = (
    <Sidebar
      conversations={sidebarItems}
      activeConversationId={activeConversationId}
      onSelectConversation={handleSelectConversation}
      onNewChat={handleNewChat}
      onRenameConversation={handleRenameConversation}
      onDeleteConversation={handleDeleteConversation}
      onNavigateSettings={handlePreviewSettings}
      onLogout={handlePreviewLogout}
      userEmail="dev-preview@mcyag-ai.local"
      newChatDisabled={isStreaming}
      disableActions={isStreaming}
      onCloseMobile={() => setMobileDrawerOpen(false)}
    />
  );

  const emptyStateNode = (
    <div className="mx-auto my-8 max-w-[540px] rounded-[var(--sk-r)] border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[var(--sk-card)] p-5 shadow-[var(--sk-sh)] sm:p-6">
      <div className="mb-3 flex items-center gap-3">
        <div
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[var(--sk-soft)] text-[15px] font-bold text-[var(--sk-ink)]"
        >
          M
        </div>
        <div className="min-w-0">
          <h1 className="text-[16px] font-bold leading-snug text-[var(--sk-ink)]">
            Miyagi siap membantu.
          </h1>
          <p className="text-[13px] text-[#58547d]">
            Mode aktif:{" "}
            <span className="font-semibold text-[var(--sk-ink)]">
              {activeMode === "fokus" ? "Fokus" : "Santai"}
            </span>
          </p>
        </div>
      </div>

      <p className="mb-4 text-[14.5px] leading-[1.6] text-[var(--sk-ink)]">
        <em className="text-[#3d396e]">melirik singkat ke layar</em> Jangan
        cuma diam di halaman kosong. Tulis pertanyaanmu atau pilih salah satu
        contoh di bawah supaya kita bisa mulai.
      </p>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {QUICK_STARTERS.map((starter) => (
          <button
            key={starter.label}
            type="button"
            disabled={isStreaming}
            onClick={() => {
              setDraftMode(starter.mode);
              sendMessageText(starter.prompt, starter.mode);
            }}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border-[1.5px] border-[var(--sk-ink)] bg-[var(--bg-page)] px-3 py-2 text-left text-[13px] font-semibold text-[var(--sk-ink)] shadow-[2px_2px_0_var(--sk-soft)] hover:bg-[var(--bg-bubble-user)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {starter.icon === "santai" ? (
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : starter.icon === "math" ? (
              <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Code2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{starter.label}</span>
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <AppShell
      sidebar={sidebarNode}
      headerTitle={activeConversation?.title ?? "Obrolan Baru"}
      headerSubtitle={`Miyagi · Mode ${activeMode === "fokus" ? "Fokus" : "Santai"} · Dev Preview`}
      mobileDrawerOpen={mobileDrawerOpen}
      onMobileDrawerOpenChange={setMobileDrawerOpen}
      headerRight={
        <div className="flex items-center gap-2">
          <span className="hidden rounded-full border-[1.5px] border-[var(--sk-ink)] bg-[var(--bg-bubble-user)] px-2.5 py-1 text-[11.5px] font-bold tracking-wide text-[var(--sk-ink)] uppercase sm:inline-flex">
            Dev Preview
          </span>
          <SakugaNewChatButton
            id="preview-new-chat"
            label="Chat Baru"
            onClick={handleNewChat}
            disabled={isStreaming}
          />
        </div>
      }
    >
      {notice && (
        <div className="mx-auto w-full max-w-[760px] px-4 pt-3 md:px-6">
          <div
            role="status"
            aria-live="polite"
            className="flex items-start justify-between gap-3 rounded-xl border-[1.5px] border-[var(--sk-ink)] bg-[var(--bg-bubble-user)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--sk-ink)] shadow-[2px_2px_0_var(--sk-soft)]"
          >
            <span className="min-w-0 flex-1">{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Tutup notifikasi"
              className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--sk-ink)] hover:bg-[var(--sk-card)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <MessageList
        messages={activeMessages}
        streamingMessageId={streamingMessageId}
        onToggleLike={handleToggleLike}
        onRegenerate={handleRegenerate}
        disableActions={isStreaming}
        emptyState={emptyStateNode}
        className="flex-1"
      />

      {/* Sticky Preview Composer (Warm Pop-Ink card, mandiri tanpa impor Composer.tsx) */}
      <div className="sticky bottom-0 z-10 w-full bg-[var(--bg-page)] pt-2 pb-4">
        <div className="mx-auto w-full max-w-[760px] px-4 md:px-6">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              sendMessageText(draft);
            }}
            aria-label="Kirim pesan ke Miyagi"
            className="rounded-[var(--sk-r)] border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[var(--sk-card)] p-3 shadow-[var(--sk-sh)] sm:p-3.5"
          >
            <label htmlFor="preview-composer-input" className="sr-only">
              Tulis pesan untuk Miyagi
            </label>
            <textarea
              ref={textareaRef}
              id="preview-composer-input"
              rows={1}
              value={draft}
              disabled={isStreaming}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder={
                activeMode === "fokus"
                  ? "Tulis soal matematika, konsep, atau bug kode di sini... (Enter kirim, Shift+Enter baris baru)"
                  : "Katakan saja maumu, jangan bertele-tele... (Enter kirim, Shift+Enter baris baru)"
              }
              className="block max-h-[180px] min-h-[44px] w-full resize-none rounded-lg bg-transparent px-1 py-1 text-[15px] leading-[1.6] text-[var(--sk-ink)] placeholder:text-[#58547d] focus:outline-none focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-[var(--sk-acc)] disabled:cursor-not-allowed disabled:opacity-60"
            />

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <SakugaModeSwitch
                  id="preview-mode-switch"
                  mode={activeMode}
                  onModeChange={handleModeChange}
                  disabled={isStreaming}
                />
                <span className="hidden text-[12px] text-[#58547d] sm:inline">
                  {activeMode === "fokus"
                    ? "Matematika 4 blok & kode presisi"
                    : "Obrolan santai khas Miyagi"}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {isStreaming && (
                  <button
                    type="button"
                    onClick={handleStopStreaming}
                    aria-label="Hentikan respons"
                    className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-[var(--sk-r)] border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[#fff0f6] px-3.5 text-[13.5px] font-semibold text-[var(--sk-ink)] shadow-[2px_2px_0_var(--sk-soft)] hover:bg-[#ffe1ee]"
                  >
                    <Square
                      className="h-3.5 w-3.5 fill-current"
                      aria-hidden="true"
                    />
                    <span>Stop</span>
                  </button>
                )}

                <SakugaSendButton
                  ref={sendButtonRef}
                  id="preview-send"
                  label="Kirim"
                  disabled={isStreaming}
                  onClick={() => sendMessageText(draft)}
                />
              </div>
            </div>
          </form>
        </div>
      </div>
    </AppShell>
  );
}

export default DevPreviewClient;
