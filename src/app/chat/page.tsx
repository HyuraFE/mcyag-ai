import { redirect } from "next/navigation";
import { ChatWorkspace } from "@/components/ChatWorkspace";
import { type SidebarConversation } from "@/components/Sidebar";
import { createClient } from "@/lib/supabase/server";
import { type ChatMode } from "@/lib/validation";

export const dynamic = "force-dynamic";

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

export default async function ChatPage() {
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

  const [settingsResult, conversationsResult] = await Promise.all([
    supabase
      .from("user_settings")
      .select("api_key_hint, model_id")
      .eq("user_id", user.id)
      .maybeSingle<UserSettingsStatusRow>(),
    supabase
      .from("conversations")
      .select("id, title, mode, updated_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(100)
      .returns<ConversationRow[]>(),
  ]);

  const settings = settingsResult.data;
  const hasKey = Boolean(settings?.api_key_hint?.trim());
  const modelId = settings?.model_id?.trim() || null;

  const conversations: SidebarConversation[] = (
    conversationsResult.data ?? []
  ).map((row) => ({
    id: row.id,
    title: row.title,
    mode: row.mode === "fokus" ? "fokus" : "santai",
    updatedAt: row.updated_at,
  }));

  return (
    <ChatWorkspace
      key="new-chat"
      initialConversations={conversations}
      initialConversationId={null}
      initialConversationTitle={null}
      initialMode="santai"
      initialMessages={[]}
      hasKey={hasKey}
      modelId={modelId}
      userEmail={user.email ?? null}
    />
  );
}
