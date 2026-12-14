import { redirect } from "next/navigation";
import {
  SettingsForm,
  type SettingsInitialData,
} from "@/components/SettingsForm";
import { type SidebarConversation } from "@/components/Sidebar";
import {
  DEFAULT_PROVIDER_PRESET,
  PROVIDER_CONFIGS,
  type ProviderPreset,
} from "@/lib/providers";
import { createClient } from "@/lib/supabase/server";
import { providerPresetSchema, type ChatMode } from "@/lib/validation";

export const dynamic = "force-dynamic";

interface UserSettingsRow {
  provider_preset: string;
  base_url: string;
  api_key_hint: string | null;
  model_id: string | null;
  custom_system_prompt: string | null;
  updated_at: string | null;
}

interface ConversationRow {
  id: string;
  title: string;
  mode: ChatMode;
  updated_at: string;
}

export default async function SettingsPage() {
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
      .select(
        "provider_preset, base_url, api_key_hint, model_id, custom_system_prompt, updated_at",
      )
      .eq("user_id", user.id)
      .maybeSingle<UserSettingsRow>(),
    supabase
      .from("conversations")
      .select("id, title, mode, updated_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(100)
      .returns<ConversationRow[]>(),
  ]);

  const row = settingsResult.data;
  const parsedPreset = row
    ? providerPresetSchema.safeParse(row.provider_preset)
    : null;
  const providerPreset: ProviderPreset = parsedPreset?.success
    ? parsedPreset.data
    : DEFAULT_PROVIDER_PRESET;

  const trimmedHint = row?.api_key_hint?.trim() ?? "";

  const initialSettings: SettingsInitialData = {
    providerPreset,
    baseUrl:
      row?.base_url?.trim() || PROVIDER_CONFIGS[providerPreset].defaultBaseUrl,
    hasKey: trimmedHint.length > 0,
    keyHint: trimmedHint.length > 0 ? trimmedHint : null,
    modelId: row?.model_id?.trim() ?? "",
    customSystemPrompt: row?.custom_system_prompt ?? null,
    updatedAt: row?.updated_at ?? null,
  };

  const conversations: SidebarConversation[] = (
    conversationsResult.data ?? []
  ).map((conv) => ({
    id: conv.id,
    title: conv.title,
    mode: conv.mode === "fokus" ? "fokus" : "santai",
    updatedAt: conv.updated_at,
  }));

  return (
    <SettingsForm
      initialSettings={initialSettings}
      initialConversations={conversations}
      userEmail={user.email ?? null}
    />
  );
}
