import { notFound, redirect } from "next/navigation";
import { ChatWorkspace } from "@/components/ChatWorkspace";
import { type ChatMessageItem } from "@/components/MessageList";
import { type SidebarConversation } from "@/components/Sidebar";
import { createClient } from "@/lib/supabase/server";
import {
  uuidSchema,
  type ChatMode,
  type MessageFeedback,
} from "@/lib/validation";

export const dynamic = "force-dynamic";

interface ChatDetailPageProps {
  params: Promise<{ id: string }>;
}

interface UserSettingsStatusRow {
  api_key_hint: string | null;
  model_id: string | null;
}

interface ConversationRow {
  id: string;
  title: string;
  mode: ChatMode;
  updated_at: string;
}

interface MessageRow {
  id: string;
  role: "user" | "assistant";
  content: string;
  feedback: MessageFeedback;
  model_used: string | null;
  created_at: string;
}

export default async function ChatDetailPage({ params }: ChatDetailPageProps) {
  const { id } = await params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    notFound();
  }

  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch {
    redirect("/login");
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

  const [
    settingsResult,
    conversationResult,
    conversationsListResult,
    messagesResult,
  ] = await Promise.all([
    supabase
      .from("user_settings")
      .select("api_key_hint, model_id")
      .eq("user_id", user.id)
      .maybeSingle<UserSettingsStatusRow>(),
    supabase
      .from("conversations")
      .select("id, title, mode, updated_at")
      .eq("id", parsedId.data)
      .eq("user_id", user.id)
      .maybeSingle<ConversationRow>(),
    supabase
      .from("conversations")
      .select("id, title, mode, updated_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(100)
      .returns<ConversationRow[]>(),
    supabase
      .from("messages")
      .select("id, role, content, feedback, model_used, created_at")
      .eq("conversation_id", parsedId.data)
      .eq("user_id", user.id)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .returns<MessageRow[]>(),
  ]);

  const activeConversation = conversationResult.data;
  if (!activeConversation) {
    notFound();
  }

  const settings = settingsResult.data;
  const hasKey = Boolean(settings?.api_key_hint?.trim());
  const modelId = settings?.model_id?.trim() || null;

  const conversations: SidebarConversation[] = (
    conversationsListResult.data ?? []
  ).map((row) => ({
    id: row.id,
    title: row.title,
    mode: row.mode === "fokus" ? "fokus" : "santai",
    updatedAt: row.updated_at,
  }));

  const messages: ChatMessageItem[] = (messagesResult.data ?? []).map(
    (row) => ({
      id: row.id,
      role: row.role === "assistant" ? "assistant" : "user",
      content: row.content,
      feedback: row.feedback === "like" ? "like" : null,
      modelUsed: row.model_used,
      createdAt: row.created_at,
    }),
  );

  return (
    <ChatWorkspace
      key={activeConversation.id}
      initialConversations={conversations}
      initialConversationId={activeConversation.id}
      initialConversationTitle={activeConversation.title}
      initialMode={activeConversation.mode === "fokus" ? "fokus" : "santai"}
      initialMessages={messages}
      hasKey={hasKey}
      modelId={modelId}
      userEmail={user.email ?? null}
    />
  );
}
