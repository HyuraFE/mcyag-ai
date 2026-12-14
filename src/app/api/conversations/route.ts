import { NextResponse, type NextRequest } from 'next/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { createClient } from '@/lib/supabase/server';
import {
  conversationCreateSchema,
  DEFAULT_CONVERSATION_TITLE,
  formatValidationError,
  type ChatMode,
} from '@/lib/validation';

const MAX_CONVERSATIONS_LIMIT = 100;
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
};

interface ConversationRow {
  id: string;
  title: string;
  mode: ChatMode;
  created_at: string;
  updated_at: string;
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

export async function GET(request: NextRequest) {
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

  const rawLimit = request.nextUrl.searchParams.get('limit');
  let limit = MAX_CONVERSATIONS_LIMIT;
  if (rawLimit !== null) {
    const parsedLimit = Number.parseInt(rawLimit, 10);
    if (Number.isFinite(parsedLimit) && parsedLimit > 0) {
      limit = Math.min(parsedLimit, MAX_CONVERSATIONS_LIMIT);
    }
  }

  const { data, error } = await supabase
    .from('conversations')
    .select('id, title, mode, created_at, updated_at')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false })
    .limit(limit)
    .returns<ConversationRow[]>();

  if (error) {
    return NextResponse.json(
      { error: 'Gagal memuat daftar percakapan.' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { conversations: (data ?? []).map(serializeConversation) },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}

export async function POST(request: NextRequest) {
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

  let rawBody: unknown = {};
  try {
    const text = await request.text();
    if (text.trim().length > 0) {
      rawBody = JSON.parse(text);
    }
  } catch {
    return NextResponse.json(
      { error: 'Payload JSON tidak valid.' },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const parsed = conversationCreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: formatValidationError(parsed.error) },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const title = parsed.data.title ?? DEFAULT_CONVERSATION_TITLE;
  const mode = parsed.data.mode;

  const { data, error } = await supabase
    .from('conversations')
    .insert({
      user_id: user.id,
      title,
      mode,
    })
    .select('id, title, mode, created_at, updated_at')
    .single<ConversationRow>();

  if (error || !data) {
    return NextResponse.json(
      { error: 'Gagal membuat percakapan baru.' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { conversation: serializeConversation(data) },
    { status: 201, headers: NO_STORE_HEADERS },
  );
}
