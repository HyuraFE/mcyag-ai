import { NextResponse, type NextRequest } from 'next/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { createClient } from '@/lib/supabase/server';
import {
  formatValidationError,
  messageFeedbackSchema,
  uuidSchema,
  type MessageFeedback,
} from '@/lib/validation';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
};

interface RouteContext {
  params: Promise<{ id: string }>;
}

interface MessageFeedbackRow {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  feedback: MessageFeedback;
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: 'ID pesan tidak valid.' },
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

  const rateLimit = await checkRateLimit(supabase, 'feedback');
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

  const parsed = messageFeedbackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: formatValidationError(parsed.error) },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from('messages')
    .select('id, role')
    .eq('id', parsedId.data)
    .eq('user_id', user.id)
    .maybeSingle<{ id: string; role: 'user' | 'assistant' }>();

  if (fetchError) {
    return NextResponse.json(
      { error: 'Gagal memeriksa pesan.' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  if (!existing) {
    return NextResponse.json(
      { error: 'Pesan tidak ditemukan.' },
      { status: 404, headers: NO_STORE_HEADERS },
    );
  }

  if (existing.role !== 'assistant') {
    return NextResponse.json(
      { error: 'Feedback hanya dapat diberikan pada pesan asisten.' },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const { data: updated, error: updateError } = await supabase
    .from('messages')
    .update({ feedback: parsed.data.feedback })
    .eq('id', parsedId.data)
    .eq('user_id', user.id)
    .eq('role', 'assistant')
    .select('id, conversation_id, role, feedback')
    .single<MessageFeedbackRow>();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: 'Gagal menyimpan feedback pesan.' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    {
      message: {
        id: updated.id,
        conversationId: updated.conversation_id,
        role: updated.role,
        feedback: updated.feedback,
      },
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
}
