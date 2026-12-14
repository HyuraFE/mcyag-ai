import { NextResponse, type NextRequest } from 'next/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { createClient } from '@/lib/supabase/server';
import {
  conversationUpdateSchema,
  formatValidationError,
  uuidSchema,
  type ChatMode,
  type MessageFeedback,
} from '@/lib/validation';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
};

interface RouteContext {
  params: Promise<{ id: string }>;
}

interface ConversationRow {
  id: string;
  title: string;
  mode: ChatMode;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  feedback: MessageFeedback;
  model_used: string | null;
  created_at: string;
}

function serializeConversation(row: ConversationRow) {
  return {
    id: row.id,
    title: row.title,
    mode: row.mode,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeMessage(row: MessageRow) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    feedback: row.feedback,
    modelUsed: row.model_used,
    createdAt: row.created_at,
  };
}

export async function GET(_request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: 'ID percakapan tidak valid.' },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return NextResponse.json(
      { error: 'Layanan autentikasi belum dikonfigurasi.' },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: 'Sesi tidak valid. Silakan masuk terlebih dahulu.' },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const { data: conversation, error: convError } = await supabase
    .from('conversations')
    .select('id, title, mode, created_at, updated_at')
    .eq('id', parsedId.data)
    .eq('user_id', user.id)
    .maybeSingle<ConversationRow>();

  if (convError) {
    return NextResponse.json(
      { error: 'Gagal memuat detail percakapan.' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  if (!conversation) {
    return NextResponse.json(
      { error: 'Percakapan tidak ditemukan.' },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  const { data: messages, error: msgError } = await supabase
    .from('messages')
    .select('id, conversation_id, role, content, feedback, model_used, created_at')
    .eq('conversation_id', conversation.id)
    .eq('user_id', user.id)
    .order('created_at', { ascending: true })
    .returns<MessageRow[]>();

  if (msgError) {
    return NextResponse.json(
      { error: 'Gagal memuat riwayat pesan percakapan.' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      conversation: serializeConversation(conversation),
      messages: (messages ?? []).map(serializeMessage),
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: 'ID percakapan tidak valid.' },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return NextResponse.json(
      { error: 'Layanan autentikasi belum dikonfigurasi.' },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: 'Sesi tidak valid. Silakan masuk terlebih dahulu.' },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const rateLimit = await checkRateLimit(supabase, 'conversations');
  if (!rateLimit.allowed) {
    const status = rateLimit.reason === 'rate_limited' ? 429 : 500;
    const headers: Record<string, string> = { ...NO_STORE_HEADERS };
    if (rateLimit.retryAfterSeconds !== undefined) {
      headers['Retry-After'] = String(rateLimit.retryAfterSeconds);
    }
    return NextResponse.json(
      { error: rateLimit.error ?? 'Terlalu banyak permintaan.' },
      { status, headers },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Payload JSON tidak valid.' },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const parsed = conversationUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: formatValidationError(parsed.error) },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const updates: Partial<Pick<ConversationRow, 'title' | 'mode'>> = {};
  if (parsed.data.title !== undefined) {
    updates.title = parsed.data.title;
  }
  if (parsed.data.mode !== undefined) {
    updates.mode = parsed.data.mode;
  }

  const { data: updated, error: updateError } = await supabase
    .from('conversations')
    .update(updates)
    .eq('id', parsedId.data)
    .eq('user_id', user.id)
    .select('id, title, mode, created_at, updated_at')
    .maybeSingle<ConversationRow>();

  if (updateError) {
    return NextResponse.json(
      { error: 'Gagal memperbarui percakapan.' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  if (!updated) {
    return NextResponse.json(
      { error: 'Percakapan tidak ditemukan.' },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { conversation: serializeConversation(updated) },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: 'ID percakapan tidak valid.' },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return NextResponse.json(
      { error: 'Layanan autentikasi belum dikonfigurasi.' },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: 'Sesi tidak valid. Silakan masuk terlebih dahulu.' },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const rateLimit = await checkRateLimit(supabase, 'conversations');
  if (!rateLimit.allowed) {
    const status = rateLimit.reason === 'rate_limited' ? 429 : 500;
    const headers: Record<string, string> = { ...NO_STORE_HEADERS };
    if (rateLimit.retryAfterSeconds !== undefined) {
      headers['Retry-After'] = String(rateLimit.retryAfterSeconds);
    }
    return NextResponse.json(
      { error: rateLimit.error ?? 'Terlalu banyak permintaan.' },
      { status, headers },
    );
  }

  const { data: deleted, error: deleteError } = await supabase
    .from('conversations')
    .delete()
    .eq('id', parsedId.data)
    .eq('user_id', user.id)
    .select('id')
    .maybeSingle<{ id: string }>();

  if (deleteError) {
    return NextResponse.json(
      { error: 'Gagal menghapus percakapan.' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  if (!deleted) {
    return NextResponse.json(
      { error: 'Percakapan tidak ditemukan.' },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { deleted: true, id: deleted.id },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
