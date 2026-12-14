import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import {
  APICallError,
  createTextStreamResponse,
  streamText,
  type ModelMessage,
  type StreamTextTransform,
  type TextStreamPart,
  type ToolSet,
} from 'ai';
import { NextResponse } from 'next/server';
import { CryptoError, decryptApiKey } from '@/lib/crypto';
import { buildSystemPrompt, type ChatMode } from '@/lib/prompts';
import { buildProviderHeaders, resolveProviderBaseUrl } from '@/lib/providers';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  createThinkTagFilter,
  filterStreamPart,
  stripThinkTags,
  type StreamPartLike,
} from '@/lib/stream-filter';
import { assertSafeExternalUrl, SsrfError, ssrfSafeFetch } from '@/lib/ssrf';
import { createClient } from '@/lib/supabase/server';
import {
  chatPostSchema,
  formatValidationError,
  generateConversationTitle,
  MAX_CONTEXT_MESSAGES,
  providerPresetSchema,
} from '@/lib/validation';

export const runtime = 'nodejs';
export const maxDuration = 60;

interface UserSettingsRow {
  provider_preset: string;
  base_url: string;
  api_key_encrypted: string;
  model_id: string;
  custom_system_prompt: string | null;
}

interface ConversationRow {
  id: string;
  mode: ChatMode;
}

interface MessageHistoryRow {
  id: string;
  role: string;
  content: string;
}

function jsonError(
  status: number,
  error: string,
  code: string,
  extra?: Record<string, unknown>,
  headers?: HeadersInit,
): NextResponse {
  return NextResponse.json({ error, code, ...extra }, { status, headers });
}

function mapUpstreamError(error: unknown): {
  status: number;
  code: string;
  message: string;
} {
  if (error instanceof SsrfError) {
    return {
      status: 400,
      code: 'SSRF_BLOCKED',
      message: 'Base URL tidak diizinkan oleh kebijakan keamanan.',
    };
  }

  if (APICallError.isInstance(error)) {
    const upstreamStatus = error.statusCode;

    if (upstreamStatus === 401 || upstreamStatus === 403) {
      return {
        status: 502,
        code: 'UPSTREAM_AUTH_ERROR',
        message:
          'API key ditolak oleh provider AI. Periksa kembali API key di halaman Settings.',
      };
    }

    if (upstreamStatus === 404) {
      return {
        status: 502,
        code: 'UPSTREAM_MODEL_NOT_FOUND',
        message:
          'Model tidak ditemukan di provider AI. Periksa kembali Model ID di halaman Settings.',
      };
    }

    if (upstreamStatus === 429) {
      return {
        status: 429,
        code: 'UPSTREAM_RATE_LIMITED',
        message: 'Provider AI membatasi permintaan sementara. Coba lagi sebentar.',
      };
    }
  }

  return {
    status: 502,
    code: 'UPSTREAM_ERROR',
    message:
      'Gagal menghubungi provider AI. Coba lagi atau periksa pengaturan di halaman Settings.',
  };
}

function logSanitizedStreamError(error: unknown): void {
  if (error instanceof SsrfError) {
    console.error('[api/chat] Stream blocked by SSRF policy');
    return;
  }

  if (APICallError.isInstance(error)) {
    console.error(
      `[api/chat] Upstream API call failed (status=${error.statusCode ?? 'unknown'})`,
    );
    return;
  }

  const name = error instanceof Error ? error.name : 'UnknownError';
  console.error(`[api/chat] Stream failed (${name})`);
}

export async function POST(req: Request): Promise<Response> {
  // 1. Validasi sesi user Supabase
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return jsonError(
      401,
      'Sesi tidak valid. Silakan login terlebih dahulu.',
      'UNAUTHORIZED',
    );
  }

  // 2. Rate limiting per user via RPC Supabase
  const rateLimit = await checkRateLimit(supabase, 'chat');
  if (!rateLimit.allowed) {
    if (rateLimit.reason === 'rate_limited') {
      const retryAfter = rateLimit.retryAfterSeconds ?? rateLimit.windowSeconds;
      return jsonError(
        429,
        rateLimit.error ?? 'Terlalu banyak permintaan. Coba lagi sebentar.',
        'RATE_LIMITED',
        { retryAfterSeconds: retryAfter },
        { 'Retry-After': String(retryAfter) },
      );
    }

    return jsonError(
      503,
      rateLimit.error ?? 'Layanan pembatasan permintaan sementara tidak tersedia.',
      'RATE_LIMIT_UNAVAILABLE',
    );
  }

  // 3. Parsing & validasi payload body (Zod)
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return jsonError(400, 'Body permintaan harus berupa JSON yang valid.', 'INVALID_JSON');
  }

  const parsedBody = chatPostSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return jsonError(
      400,
      formatValidationError(parsedBody.error),
      'VALIDATION_ERROR',
    );
  }

  const {
    conversationId: requestedConversationId,
    message,
    mode: requestedMode,
    regenerate,
  } = parsedBody.data;

  const hasExplicitMode =
    typeof rawBody === 'object' &&
    rawBody !== null &&
    'mode' in rawBody &&
    (rawBody as { mode?: unknown }).mode !== undefined;

  // 4. Ambil & dekripsi konfigurasi BYOK user + validasi SSRF base_url
  const { data: settingsData, error: settingsError } = await supabase
    .from('user_settings')
    .select(
      'provider_preset, base_url, api_key_encrypted, model_id, custom_system_prompt',
    )
    .eq('user_id', user.id)
    .maybeSingle();

  if (settingsError) {
    console.error('[api/chat] Failed to fetch user_settings');
    return jsonError(500, 'Gagal memuat pengaturan AI.', 'SETTINGS_FETCH_FAILED');
  }

  const settings = settingsData as UserSettingsRow | null;
  if (
    !settings ||
    !settings.api_key_encrypted?.trim() ||
    !settings.model_id?.trim()
  ) {
    return jsonError(
      422,
      'Pengaturan AI belum lengkap. Simpan API key dan Model ID di halaman Settings terlebih dahulu.',
      'SETTINGS_NOT_CONFIGURED',
    );
  }

  const presetParsed = providerPresetSchema.safeParse(settings.provider_preset);
  if (!presetParsed.success) {
    return jsonError(
      422,
      'Preset provider tidak valid. Perbarui pengaturan di halaman Settings.',
      'INVALID_SETTINGS',
    );
  }
  const providerPreset = presetParsed.data;

  let baseUrl: string;
  try {
    baseUrl = resolveProviderBaseUrl(providerPreset, settings.base_url);
    await assertSafeExternalUrl(baseUrl);
  } catch (error) {
    if (error instanceof SsrfError) {
      return jsonError(
        400,
        'Base URL tidak diizinkan oleh kebijakan keamanan.',
        'SSRF_BLOCKED',
      );
    }
    return jsonError(
      422,
      'Base URL provider tidak valid. Perbarui di halaman Settings.',
      'INVALID_BASE_URL',
    );
  }

  let apiKey: string;
  try {
    apiKey = decryptApiKey(settings.api_key_encrypted);
  } catch (error) {
    if (error instanceof CryptoError) {
      console.error('[api/chat] Failed to decrypt stored API key');
    }
    return jsonError(
      422,
      'API key tersimpan tidak dapat didekripsi. Silakan simpan ulang API key di halaman Settings.',
      'API_KEY_DECRYPT_FAILED',
    );
  }

  // 5. Alur percakapan: normal vs regenerate
  let conversationId: string;
  let activeMode: ChatMode;

  if (regenerate) {
    // chatPostSchema menjamin requestedConversationId terisi saat regenerate: true
    const { data: existingConvData, error: convFetchError } = await supabase
      .from('conversations')
      .select('id, mode')
      .eq('id', requestedConversationId!)
      .eq('user_id', user.id)
      .maybeSingle();

    if (convFetchError) {
      console.error('[api/chat] Failed to fetch conversation for regenerate');
      return jsonError(500, 'Gagal memuat percakapan.', 'CONVERSATION_FETCH_FAILED');
    }

    const existingConv = existingConvData as ConversationRow | null;
    if (!existingConv) {
      return jsonError(404, 'Percakapan tidak ditemukan.', 'CONVERSATION_NOT_FOUND');
    }

    conversationId = existingConv.id;
    activeMode = hasExplicitMode ? requestedMode : existingConv.mode;

    if (hasExplicitMode && requestedMode !== existingConv.mode) {
      await supabase
        .from('conversations')
        .update({ mode: requestedMode })
        .eq('id', conversationId)
        .eq('user_id', user.id);
    }

    // Cek pesan terakhir percakapan; jika pesan asisten, hapus sebelum stream ulang
    const { data: latestMsgData, error: latestMsgError } = await supabase
      .from('messages')
      .select('id, role')
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestMsgError) {
      console.error('[api/chat] Failed to check latest message for regenerate');
      return jsonError(
        500,
        'Gagal memeriksa riwayat pesan untuk regenerate.',
        'MESSAGE_FETCH_FAILED',
      );
    }

    const latestMsg = latestMsgData as { id: string; role: string } | null;
    if (!latestMsg) {
      return jsonError(
        400,
        'Tidak ada pesan untuk dibuat ulang pada percakapan ini.',
        'EMPTY_CONVERSATION',
      );
    }

    if (latestMsg.role === 'assistant') {
      const { error: deleteError } = await supabase
        .from('messages')
        .delete()
        .eq('id', latestMsg.id)
        .eq('conversation_id', conversationId)
        .eq('user_id', user.id);

      if (deleteError) {
        console.error('[api/chat] Failed to delete last assistant message');
        return jsonError(
          500,
          'Gagal menghapus jawaban asisten sebelumnya.',
          'MESSAGE_DELETE_FAILED',
        );
      }
    }
  } else {
    // Alur normal: buat percakapan baru otomatis bila belum ada conversationId
    const userMessageContent = message!;

    if (!requestedConversationId) {
      const autoTitle = generateConversationTitle(userMessageContent);
      const { data: createdConvData, error: createConvError } = await supabase
        .from('conversations')
        .insert({
          user_id: user.id,
          title: autoTitle,
          mode: requestedMode,
        })
        .select('id, mode')
        .single();

      if (createConvError || !createdConvData) {
        console.error('[api/chat] Failed to create conversation');
        return jsonError(
          500,
          'Gagal membuat percakapan baru.',
          'CONVERSATION_CREATE_FAILED',
        );
      }

      const createdConv = createdConvData as ConversationRow;
      conversationId = createdConv.id;
      activeMode = createdConv.mode;
    } else {
      const { data: existingConvData, error: convFetchError } = await supabase
        .from('conversations')
        .select('id, mode')
        .eq('id', requestedConversationId)
        .eq('user_id', user.id)
        .maybeSingle();

      if (convFetchError) {
        console.error('[api/chat] Failed to fetch conversation');
        return jsonError(500, 'Gagal memuat percakapan.', 'CONVERSATION_FETCH_FAILED');
      }

      const existingConv = existingConvData as ConversationRow | null;
      if (!existingConv) {
        return jsonError(404, 'Percakapan tidak ditemukan.', 'CONVERSATION_NOT_FOUND');
      }

      conversationId = existingConv.id;
      activeMode = hasExplicitMode ? requestedMode : existingConv.mode;

      if (hasExplicitMode && requestedMode !== existingConv.mode) {
        await supabase
          .from('conversations')
          .update({ mode: requestedMode })
          .eq('id', conversationId)
          .eq('user_id', user.id);
      }
    }

    // Simpan pesan user terlebih dahulu sebelum memulai stream AI
    const { error: insertUserMsgError } = await supabase.from('messages').insert({
      conversation_id: conversationId,
      user_id: user.id,
      role: 'user',
      content: userMessageContent,
    });

    if (insertUserMsgError) {
      console.error('[api/chat] Failed to save user message');
      return jsonError(500, 'Gagal menyimpan pesan user.', 'MESSAGE_INSERT_FAILED');
    }
  }

  // 6. Ambil maksimal 20 pesan terakhir sebagai konteks (urutan kronologis)
  const { data: recentDescData, error: historyError } = await supabase
    .from('messages')
    .select('id, role, content')
    .eq('conversation_id', conversationId)
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(MAX_CONTEXT_MESSAGES);

  if (historyError) {
    console.error('[api/chat] Failed to load conversation history');
    return jsonError(500, 'Gagal memuat riwayat percakapan.', 'HISTORY_FETCH_FAILED');
  }

  const recentRows = ((recentDescData ?? []) as MessageHistoryRow[]).reverse();
  const contextMessages: ModelMessage[] = recentRows
    .filter(
      (row): row is MessageHistoryRow & { role: 'user' | 'assistant' } =>
        (row.role === 'user' || row.role === 'assistant') &&
        typeof row.content === 'string' &&
        row.content.length > 0,
    )
    .map((row) => ({
      role: row.role,
      content: row.content,
    }));

  if (contextMessages.length === 0) {
    return jsonError(
      400,
      'Tidak ada riwayat pesan untuk diproses.',
      'EMPTY_CONVERSATION',
      { conversationId },
      { 'X-Conversation-Id': conversationId },
    );
  }

  // 7. Susun 3-layer system prompt Miyagi Shiori + inisialisasi provider SSRF-safe
  const systemPrompt = buildSystemPrompt({
    mode: activeMode,
    customSystemPrompt: settings.custom_system_prompt,
  });

  const providerHeaders = buildProviderHeaders(providerPreset, { baseUrl });
  const provider = createOpenAICompatible({
    name: providerPreset,
    baseURL: baseUrl,
    apiKey,
    headers: providerHeaders,
    fetch: ssrfSafeFetch,
  });

  const modelId = settings.model_id.trim();

  // 8. State filtering real-time & penyimpanan asisten idempoten (onEnd / onAbort / cancel)
  const thinkFilter = createThinkTagFilter();
  let accumulatedText = '';
  let activeTextPartId: string | undefined;
  let saved = false;
  let savePromise: Promise<void> | null = null;

  const persistAssistantMessage = async (fallbackText?: string): Promise<void> => {
    if (saved) {
      if (savePromise) {
        await savePromise;
      }
      return;
    }
    saved = true;

    const remaining = thinkFilter.flush();
    if (remaining.length > 0) {
      accumulatedText += remaining;
    }

    const candidateText =
      accumulatedText.length > 0
        ? accumulatedText
        : typeof fallbackText === 'string'
          ? stripThinkTags(fallbackText)
          : '';

    const finalContent = candidateText.trim();
    if (!finalContent) {
      return;
    }

    savePromise = (async () => {
      try {
        const { error: insertError } = await supabase.from('messages').insert({
          conversation_id: conversationId,
          user_id: user.id,
          role: 'assistant',
          content: finalContent,
          model_used: modelId,
        });

        if (insertError) {
          console.error('[api/chat] Failed to save assistant message');
          return;
        }

        const { error: touchError } = await supabase
          .from('conversations')
          .update({ updated_at: new Date().toISOString() })
          .eq('id', conversationId)
          .eq('user_id', user.id);

        if (touchError) {
          console.error('[api/chat] Failed to update conversation updated_at');
        }
      } catch {
        console.error('[api/chat] Unexpected error while saving assistant message');
      }
    })();

    await savePromise;
  };

  const filteringTransform: StreamTextTransform<ToolSet> = () =>
    new TransformStream<TextStreamPart<ToolSet>, TextStreamPart<ToolSet>>({
      transform(part, controller) {
        if (part.type === 'text-start') {
          activeTextPartId = part.id;
          controller.enqueue(part);
          return;
        }

        if (part.type === 'text-end') {
          const remaining = thinkFilter.flush();
          if (remaining.length > 0) {
            accumulatedText += remaining;
            controller.enqueue({
              type: 'text-delta',
              id: part.id,
              text: remaining,
            });
          }
          activeTextPartId = undefined;
          controller.enqueue(part);
          return;
        }

        if (part.type === 'abort') {
          const remaining = thinkFilter.flush();
          if (remaining.length > 0) {
            accumulatedText += remaining;
            if (activeTextPartId !== undefined) {
              controller.enqueue({
                type: 'text-delta',
                id: activeTextPartId,
                text: remaining,
              });
            }
          }
          controller.enqueue(part);
          return;
        }

        const filtered = filterStreamPart(
          part as unknown as StreamPartLike,
          thinkFilter,
        ) as TextStreamPart<ToolSet> | null;

        if (filtered !== null) {
          if (filtered.type === 'text-delta') {
            accumulatedText += filtered.text;
          }
          controller.enqueue(filtered);
        }
      },
      flush(controller) {
        const remaining = thinkFilter.flush();
        if (remaining.length > 0) {
          accumulatedText += remaining;
          if (activeTextPartId !== undefined) {
            controller.enqueue({
              type: 'text-delta',
              id: activeTextPartId,
              text: remaining,
            });
          }
        }
      },
    });

  // 9. Panggil streamText (ai v7: onEnd adalah pengganti non-deprecated dari onFinish)
  const result = streamText({
    model: provider.chatModel(modelId),
    system: systemPrompt,
    messages: contextMessages,
    abortSignal: req.signal,
    maxRetries: 1,
    experimental_transform: filteringTransform,
    onError({ error }) {
      logSanitizedStreamError(error);
    },
    async onEnd(event) {
      await persistAssistantMessage(event.text);
    },
    async onAbort() {
      await persistAssistantMessage();
    },
  });

  // 10. Intip pembukaan stream agar kegagalan awal provider mengembalikan HTTP error terstruktur
  const reader = result.stream.getReader();
  const bufferedTextChunks: string[] = [];
  let streamDone = false;

  while (true) {
    let next: ReadableStreamReadResult<TextStreamPart<ToolSet>>;
    try {
      next = await reader.read();
    } catch (error) {
      if (req.signal.aborted) {
        await persistAssistantMessage();
        streamDone = true;
        break;
      }
      logSanitizedStreamError(error);
      const mapped = mapUpstreamError(error);
      return jsonError(
        mapped.status,
        mapped.message,
        mapped.code,
        { conversationId },
        { 'X-Conversation-Id': conversationId },
      );
    }

    if (next.done) {
      streamDone = true;
      await persistAssistantMessage();
      break;
    }

    const part = next.value;
    if (part.type === 'start') {
      continue;
    }

    if (part.type === 'error') {
      await reader.cancel().catch(() => {});
      if (req.signal.aborted) {
        await persistAssistantMessage();
        streamDone = true;
        break;
      }
      const mapped = mapUpstreamError(part.error);
      return jsonError(
        mapped.status,
        mapped.message,
        mapped.code,
        { conversationId },
        { 'X-Conversation-Id': conversationId },
      );
    }

    if (part.type === 'text-delta') {
      if (part.text.length > 0) {
        bufferedTextChunks.push(part.text);
      }
      break;
    }

    if (part.type === 'abort') {
      streamDone = true;
      await persistAssistantMessage();
      break;
    }

    if (
      part.type === 'start-step' ||
      part.type === 'text-start' ||
      part.type === 'finish-step' ||
      part.type === 'finish'
    ) {
      break;
    }
  }

  const textStream = new ReadableStream<string>({
    start(controller) {
      for (const chunk of bufferedTextChunks) {
        controller.enqueue(chunk);
      }
      if (streamDone) {
        controller.close();
      }
    },
    async pull(controller) {
      if (streamDone) {
        controller.close();
        return;
      }

      while (true) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            streamDone = true;
            await persistAssistantMessage();
            controller.close();
            return;
          }

          if (value.type === 'text-delta' && value.text.length > 0) {
            controller.enqueue(value.text);
            return;
          }

          if (value.type === 'abort' || value.type === 'error') {
            streamDone = true;
            await persistAssistantMessage();
            controller.close();
            return;
          }
        } catch {
          streamDone = true;
          await persistAssistantMessage();
          controller.close();
          return;
        }
      }
    },
    async cancel() {
      streamDone = true;
      await reader.cancel().catch(() => {});
      await persistAssistantMessage();
    },
  });

  return createTextStreamResponse({
    stream: textStream,
    headers: {
      'X-Conversation-Id': conversationId,
      'Cache-Control': 'no-store',
    },
  });
}
