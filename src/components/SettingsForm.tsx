"use client";

import { useCallback, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Sidebar, type SidebarConversation } from "@/components/Sidebar";
import {
  DEFAULT_PROVIDER_PRESET,
  PROVIDER_CONFIGS,
  PROVIDER_PRESETS,
  type ProviderPreset,
} from "@/lib/providers";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import {
  MAX_API_KEY_LENGTH,
  MAX_BASE_URL_LENGTH,
  MAX_CUSTOM_SYSTEM_PROMPT_LENGTH,
  MAX_MODEL_ID_LENGTH,
} from "@/lib/validation";

export interface SettingsInitialData {
  providerPreset: ProviderPreset;
  baseUrl: string;
  hasKey: boolean;
  keyHint: string | null;
  modelId: string;
  customSystemPrompt: string | null;
  updatedAt: string | null;
}

export interface SettingsFormProps {
  initialSettings: SettingsInitialData;
  initialConversations: SidebarConversation[];
  userEmail?: string | null;
}

interface ModelListItem {
  id: string;
  name?: string;
  ownedBy?: string;
}

interface ModelsApiResponse {
  models?: ModelListItem[];
  error?: string;
}

interface SettingsApiResponse {
  providerPreset?: ProviderPreset;
  baseUrl?: string;
  hasKey?: boolean;
  keyHint?: string | null;
  modelId?: string;
  customSystemPrompt?: string | null;
  updatedAt?: string | null;
  error?: string;
}

function formatSavedKeyLabel(keyHint: string | null): string {
  if (!keyHint) return "Tersimpan";
  const trimmed = keyHint.trim();
  if (!trimmed || trimmed === "****") {
    return "Tersimpan (••••)";
  }
  return `Tersimpan (••••${trimmed})`;
}

function isValidHttpsInput(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

export function SettingsForm({
  initialSettings,
  initialConversations,
  userEmail = null,
}: SettingsFormProps) {
  const router = useRouter();

  const [conversations, setConversations] =
    useState<SidebarConversation[]>(initialConversations);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [providerPreset, setProviderPreset] = useState<ProviderPreset>(
    initialSettings.providerPreset ?? DEFAULT_PROVIDER_PRESET,
  );
  const [customBaseUrl, setCustomBaseUrl] = useState<string>(
    initialSettings.providerPreset === "custom" ? initialSettings.baseUrl : "",
  );
  const [apiKey, setApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [hasKey, setHasKey] = useState<boolean>(initialSettings.hasKey);
  const [keyHint, setKeyHint] = useState<string | null>(
    initialSettings.keyHint,
  );
  const [modelId, setModelId] = useState<string>(initialSettings.modelId ?? "");
  const [customSystemPrompt, setCustomSystemPrompt] = useState<string>(
    initialSettings.customSystemPrompt ?? "",
  );

  const [fetchedModels, setFetchedModels] = useState<ModelListItem[]>([]);
  const [modelSearch, setModelSearch] = useState("");
  const [hasFetchedModels, setHasFetchedModels] = useState(false);
  const [isFetchingModels, setIsFetchingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const isCustomProvider = providerPreset === "custom";
  const displayedBaseUrl = isCustomProvider
    ? customBaseUrl
    : PROVIDER_CONFIGS[providerPreset].defaultBaseUrl;

  const filteredModels = useMemo(() => {
    const query = modelSearch.trim().toLowerCase();
    if (!query) return fetchedModels;
    return fetchedModels.filter((item) => {
      const idMatch = item.id.toLowerCase().includes(query);
      const nameMatch = item.name?.toLowerCase().includes(query) ?? false;
      const ownerMatch = item.ownedBy?.toLowerCase().includes(query) ?? false;
      return idMatch || nameMatch || ownerMatch;
    });
  }, [fetchedModels, modelSearch]);

  const handleSelectPreset = (nextPreset: ProviderPreset) => {
    setProviderPreset(nextPreset);
    setSaveError(null);
    setSaveSuccess(null);
    setModelsError(null);
    setFetchedModels([]);
    setHasFetchedModels(false);
    setModelSearch("");
  };

  const handleFetchModels = async () => {
    if (isFetchingModels || isSaving) return;

    setModelsError(null);
    setSaveError(null);

    if (isCustomProvider && !isValidHttpsInput(customBaseUrl)) {
      setModelsError(
        "Isi Base URL dengan alamat https:// yang valid terlebih dahulu.",
      );
      return;
    }

    const trimmedKey = apiKey.trim();
    if (!hasKey && !trimmedKey) {
      setModelsError(
        "Isi API key terlebih dahulu sebelum mengambil daftar model.",
      );
      return;
    }

    setIsFetchingModels(true);
    try {
      const payload: {
        providerPreset: ProviderPreset;
        baseUrl?: string;
        apiKey?: string;
      } = {
        providerPreset,
      };

      if (isCustomProvider) {
        payload.baseUrl = customBaseUrl.trim();
      }
      if (trimmedKey) {
        payload.apiKey = trimmedKey;
      }

      const response = await fetch("/api/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as ModelsApiResponse;

      if (!response.ok) {
        setModelsError(
          data.error ||
            "Gagal mengambil daftar model. Kamu tetap bisa mengisi Model ID secara manual.",
        );
        return;
      }

      const list = Array.isArray(data.models) ? data.models : [];
      setFetchedModels(list);
      setHasFetchedModels(true);
      setModelSearch("");
    } catch {
      setModelsError(
        "Gagal menghubungi server saat mengambil daftar model. Coba lagi atau isi Model ID secara manual.",
      );
    } finally {
      setIsFetchingModels(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving) return;

    setSaveError(null);
    setSaveSuccess(null);

    if (isCustomProvider && !isValidHttpsInput(customBaseUrl)) {
      setSaveError(
        "Base URL wajib berupa alamat https:// yang valid tanpa kredensial tertanam.",
      );
      return;
    }

    const trimmedKey = apiKey.trim();
    if (!hasKey && !trimmedKey) {
      setSaveError("API key wajib diisi saat menyimpan pengaturan pertama kali.");
      return;
    }

    const trimmedModel = modelId.trim();
    if (!trimmedModel) {
      setSaveError("Model ID tidak boleh kosong.");
      return;
    }

    if (customSystemPrompt.length > MAX_CUSTOM_SYSTEM_PROMPT_LENGTH) {
      setSaveError(
        `Custom system prompt maksimal ${MAX_CUSTOM_SYSTEM_PROMPT_LENGTH} karakter.`,
      );
      return;
    }

    setIsSaving(true);
    try {
      const payload: {
        providerPreset: ProviderPreset;
        baseUrl?: string;
        apiKey?: string;
        modelId: string;
        customSystemPrompt: string | null;
      } = {
        providerPreset,
        modelId: trimmedModel,
        customSystemPrompt: customSystemPrompt.trim() || null,
      };

      if (isCustomProvider) {
        payload.baseUrl = customBaseUrl.trim();
      }
      if (trimmedKey) {
        payload.apiKey = trimmedKey;
      }

      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as SettingsApiResponse;

      if (!response.ok) {
        setSaveError(data.error || "Gagal menyimpan pengaturan.");
        return;
      }

      setProviderPreset(data.providerPreset ?? providerPreset);
      if ((data.providerPreset ?? providerPreset) === "custom" && data.baseUrl) {
        setCustomBaseUrl(data.baseUrl);
      }
      setHasKey(Boolean(data.hasKey ?? true));
      setKeyHint(data.keyHint ?? keyHint);
      setModelId(data.modelId ?? trimmedModel);
      setCustomSystemPrompt(data.customSystemPrompt ?? "");
      setApiKey("");
      setShowApiKey(false);
      setSaveSuccess(
        "Pengaturan berhasil disimpan. Kamu sudah bisa langsung mulai ngobrol dengan Miyagi.",
      );
      router.refresh();
    } catch {
      setSaveError("Terjadi kesalahan jaringan saat menyimpan pengaturan.");
    } finally {
      setIsSaving(false);
    }
  };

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

      const data = (await response.json()) as {
        conversation?: { title?: string; updatedAt?: string };
      };
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === id
            ? {
                ...conv,
                title: data.conversation?.title ?? nextTitle,
                updatedAt:
                  data.conversation?.updatedAt ?? new Date().toISOString(),
              }
            : conv,
        ),
      );
    },
    [],
  );

  const handleDeleteConversation = useCallback(async (id: string) => {
    const response = await fetch(`/api/conversations/${id}`, {
      method: "DELETE",
    });

    if (!response.ok) {
      throw new Error("DELETE_FAILED");
    }

    setConversations((prev) => prev.filter((conv) => conv.id !== id));
  }, []);

  const handleLogout = useCallback(async () => {
    if (isSupabaseConfigured()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    setMobileDrawerOpen(false);
    router.push("/login");
    router.refresh();
  }, [router]);

  const sidebarNode = (
    <Sidebar
      conversations={conversations}
      activeConversationId={null}
      onSelectConversation={(id) => {
        setMobileDrawerOpen(false);
        router.push(`/chat/${id}`);
      }}
      onNewChat={() => {
        setMobileDrawerOpen(false);
        router.push("/chat");
      }}
      onRenameConversation={handleRenameConversation}
      onDeleteConversation={handleDeleteConversation}
      onLogout={handleLogout}
      userEmail={userEmail}
      settingsHref="/settings"
      isSettingsActive={true}
      onCloseMobile={() => setMobileDrawerOpen(false)}
    />
  );

  return (
    <AppShell
      sidebar={sidebarNode}
      headerTitle="Pengaturan BYOK"
      headerSubtitle="Provider AI, API key terenkripsi & model aktif"
      headerRight={
        <Link
          href="/chat"
          className="inline-flex items-center gap-1.5 rounded-xl border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-card)] px-3 py-1.5 text-[13px] font-semibold text-[var(--sk-ink)] hover:bg-[var(--bg-bubble-user)]"
          style={{ boxShadow: "2px 2px 0 var(--sk-soft)" }}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Kembali ke Chat</span>
        </Link>
      }
      mobileDrawerOpen={mobileDrawerOpen}
      onMobileDrawerOpenChange={setMobileDrawerOpen}
    >
      <div className="mx-auto w-full max-w-[760px] px-4 py-6 md:px-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--sk-ink)]">
              Konfigurasi Provider &amp; API Key
            </h1>
            <p className="mt-1 text-[14px] text-[#58547d]">
              Hubungkan endpoint OpenAI-compatible milikmu. API key dienkripsi
              AES-256-GCM di server dan tidak pernah dikirim ulang ke browser.
            </p>
          </div>
        </div>

        {saveError && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-xl border-[1.5px] border-[var(--sk-acc)] bg-[#fff2f7] px-4 py-3 text-[14px] leading-snug text-[var(--sk-ink)]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sk-ink)]"
              aria-hidden="true"
            />
            <p className="m-0">{saveError}</p>
          </div>
        )}

        {saveSuccess && (
          <div
            role="status"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border-[1.5px] border-[var(--sk-ink)] bg-[var(--bg-bubble-user)] px-4 py-3 text-[14px] leading-snug text-[var(--sk-ink)]"
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sk-ink)]"
                aria-hidden="true"
              />
              <p className="m-0 font-medium">{saveSuccess}</p>
            </div>
            <Link
              href="/chat"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-ink)] px-3 py-1.5 text-[12.5px] font-semibold text-[var(--sk-on-pri)] hover:bg-[#2d2966]"
            >
              <span>Kembali ke Chat</span>
            </Link>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-6 rounded-[var(--sk-r)] border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[var(--sk-card)] p-5 sm:p-6"
          style={{ boxShadow: "var(--sk-sh)" }}
        >
          {/* 1. Preset Provider */}
          <fieldset className="space-y-2.5">
            <legend className="text-[14px] font-bold text-[var(--sk-ink)]">
              Preset Provider
            </legend>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {PROVIDER_PRESETS.map((presetKey) => {
                const cfg = PROVIDER_CONFIGS[presetKey];
                const isSelected = providerPreset === presetKey;

                return (
                  <button
                    key={presetKey}
                    type="button"
                    aria-pressed={isSelected}
                    disabled={isSaving || isFetchingModels}
                    onClick={() => handleSelectPreset(presetKey)}
                    className={`flex cursor-pointer flex-col items-start rounded-xl border-[1.5px] px-3.5 py-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                      isSelected
                        ? "border-[var(--sk-ink)] bg-[var(--bg-bubble-user)]"
                        : "border-[var(--border-subtle)] bg-[var(--sk-card)] hover:border-[var(--sk-ink)] hover:bg-[var(--bg-page)]"
                    }`}
                    style={
                      isSelected
                        ? { boxShadow: "2px 2px 0 var(--sk-soft)" }
                        : undefined
                    }
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-[14px] font-bold text-[var(--sk-ink)]">
                        {cfg.label}
                      </span>
                      {isSelected && (
                        <Check
                          className="h-4 w-4 shrink-0 text-[var(--sk-ink)]"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <span className="mt-0.5 block w-full truncate font-mono text-[12px] text-[#58547d]">
                      {cfg.requiresCustomBaseUrl
                        ? "https://endpoint-kamu/v1"
                        : cfg.defaultBaseUrl}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* 2. Base URL */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="settings-base-url"
                className="text-[14px] font-bold text-[var(--sk-ink)]"
              >
                Base URL
              </label>
              <span className="text-[12px] font-medium text-[#58547d]">
                {isCustomProvider ? "Wajib https://" : "Otomatis dari preset"}
              </span>
            </div>
            <input
              id="settings-base-url"
              name="baseUrl"
              type="url"
              value={displayedBaseUrl}
              readOnly={!isCustomProvider}
              required={isCustomProvider}
              maxLength={MAX_BASE_URL_LENGTH}
              disabled={isSaving}
              onChange={(event) => {
                if (!isCustomProvider) return;
                setCustomBaseUrl(event.target.value);
                setModelsError(null);
              }}
              placeholder="https://api.contoh.com/v1"
              className={`w-full rounded-xl border-[1.5px] px-3.5 py-2.5 font-mono text-[13.5px] text-[var(--sk-ink)] placeholder:text-[#58547d] disabled:cursor-not-allowed disabled:opacity-60 ${
                isCustomProvider
                  ? "border-[var(--sk-ink)] bg-[var(--sk-card)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
              }`}
            />
            {isCustomProvider && (
              <p className="text-[12.5px] text-[#58547d]">
                Harus alamat HTTPS publik tanpa IP lokal/private (dilindungi
                validasi SSRF di server).
              </p>
            )}
          </div>

          {/* 3. API Key */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="settings-api-key"
                className="text-[14px] font-bold text-[var(--sk-ink)]"
              >
                API Key
              </label>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[12px] font-semibold ${
                  hasKey
                    ? "border-[var(--sk-ink)] bg-[var(--bg-bubble-user)] text-[var(--sk-ink)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-page)] text-[#58547d]"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {hasKey ? formatSavedKeyLabel(keyHint) : "Belum tersimpan"}
                </span>
              </span>
            </div>

            <div className="relative">
              <input
                id="settings-api-key"
                name="apiKey"
                type={showApiKey ? "text" : "password"}
                autoComplete="off"
                spellCheck={false}
                required={!hasKey}
                maxLength={MAX_API_KEY_LENGTH}
                disabled={isSaving}
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={
                  hasKey
                    ? "Kosongkan untuk tetap memakai API key tersimpan"
                    : "Tempel API key provider kamu (mis. sk-...)"
                }
                className="w-full rounded-xl border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-card)] py-2.5 pr-11 pl-3.5 font-mono text-[13.5px] text-[var(--sk-ink)] placeholder:font-sans placeholder:text-[14px] placeholder:text-[#58547d] disabled:cursor-not-allowed disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowApiKey((prev) => !prev)}
                aria-label={
                  showApiKey ? "Sembunyikan API key" : "Tampilkan API key"
                }
                aria-pressed={showApiKey}
                disabled={isSaving}
                className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[var(--sk-ink)] hover:bg-[var(--bg-bubble-user)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {showApiKey ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            <p className="text-[12.5px] text-[#58547d]">
              {hasKey
                ? "Isi kolom ini hanya jika kamu ingin mengganti API key yang sudah tersimpan."
                : "Wajib diisi pada pengaturan pertama kali."}
            </p>
          </div>

          {/* 4. Model ID & Fetch Models */}
          <div className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="settings-model-id"
                className="text-[14px] font-bold text-[var(--sk-ink)]"
              >
                Model ID
              </label>
              <button
                type="button"
                onClick={() => void handleFetchModels()}
                disabled={isFetchingModels || isSaving}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-card)] px-3 py-1.5 text-[13px] font-semibold text-[var(--sk-ink)] hover:bg-[var(--bg-bubble-user)] disabled:cursor-not-allowed disabled:opacity-60"
                style={{ boxShadow: "2px 2px 0 var(--sk-soft)" }}
              >
                {isFetchingModels ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {isFetchingModels
                    ? "Mengambil model..."
                    : "Ambil Daftar Model"}
                </span>
              </button>
            </div>

            {modelsError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border-[1.5px] border-[var(--sk-acc)] bg-[#fff2f7] px-3 py-2.5 text-[13px] leading-snug text-[var(--sk-ink)]"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sk-ink)]"
                  aria-hidden="true"
                />
                <p className="m-0">{modelsError}</p>
              </div>
            )}

            {hasFetchedModels && (
              <div className="space-y-2 rounded-xl border-[1.5px] border-[var(--border-subtle)] bg-[var(--bg-page)] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold text-[var(--sk-ink)]">
                    Daftar Model ({fetchedModels.length})
                  </span>
                  {fetchedModels.length > 0 && (
                    <div className="relative w-full sm:w-56">
                      <Search
                        className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#58547d]"
                        aria-hidden="true"
                      />
                      <label htmlFor="settings-model-search" className="sr-only">
                        Cari model
                      </label>
                      <input
                        id="settings-model-search"
                        type="search"
                        value={modelSearch}
                        onChange={(event) => setModelSearch(event.target.value)}
                        placeholder="Filter model..."
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--sk-card)] py-1.5 pr-2.5 pl-8 text-[12.5px] text-[var(--sk-ink)] placeholder:text-[#58547d]"
                      />
                    </div>
                  )}
                </div>

                {fetchedModels.length === 0 ? (
                  <p className="m-0 text-[12.5px] text-[#58547d]">
                    Endpoint tidak mengembalikan daftar model. Isi Model ID
                    secara manual di kolom di bawah.
                  </p>
                ) : filteredModels.length === 0 ? (
                  <p className="m-0 text-[12.5px] text-[#58547d]">
                    Tidak ada model yang cocok dengan kata kunci tersebut.
                  </p>
                ) : (
                  <ul
                    aria-label="Pilih model dari provider"
                    className="max-h-52 space-y-1 overflow-y-auto pr-1"
                  >
                    {filteredModels.map((item) => {
                      const isSelected = modelId.trim() === item.id;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => setModelId(item.id)}
                            className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-[13px] transition-colors ${
                              isSelected
                                ? "border-[var(--sk-ink)] bg-[var(--bg-bubble-user)] font-semibold text-[var(--sk-ink)]"
                                : "border-transparent bg-[var(--sk-card)] text-[var(--sk-ink)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-sidebar)]"
                            }`}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-mono text-[12.5px]">
                                {item.id}
                              </span>
                              {(item.name || item.ownedBy) && (
                                <span className="block truncate text-[11.5px] text-[#58547d]">
                                  {[item.name, item.ownedBy]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </span>
                              )}
                            </span>
                            {isSelected && (
                              <Check
                                className="h-4 w-4 shrink-0 text-[var(--sk-ink)]"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <input
                id="settings-model-id"
                name="modelId"
                type="text"
                required
                maxLength={MAX_MODEL_ID_LENGTH}
                disabled={isSaving}
                value={modelId}
                onChange={(event) => setModelId(event.target.value)}
                placeholder="Contoh: gpt-4o-mini atau openai/gpt-4.1-mini"
                className="w-full rounded-xl border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-card)] px-3.5 py-2.5 font-mono text-[13.5px] text-[var(--sk-ink)] placeholder:font-sans placeholder:text-[14px] placeholder:text-[#58547d] disabled:cursor-not-allowed disabled:opacity-60"
              />
              <p className="text-[12.5px] text-[#58547d]">
                Kamu bisa memilih dari daftar model di atas atau mengetik Model
                ID secara manual kapan saja.
              </p>
            </div>
          </div>

          {/* 5. Custom System Prompt */}
          <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="settings-custom-prompt"
                className="text-[14px] font-bold text-[var(--sk-ink)]"
              >
                Custom System Prompt{" "}
                <span className="font-normal text-[#58547d]">(Opsional)</span>
              </label>
              <span className="text-[12px] font-medium text-[#58547d]">
                {customSystemPrompt.length} / {MAX_CUSTOM_SYSTEM_PROMPT_LENGTH}
              </span>
            </div>
            <textarea
              id="settings-custom-prompt"
              name="customSystemPrompt"
              rows={4}
              maxLength={MAX_CUSTOM_SYSTEM_PROMPT_LENGTH}
              disabled={isSaving}
              value={customSystemPrompt}
              onChange={(event) =>
                setCustomSystemPrompt(
                  event.target.value.slice(0, MAX_CUSTOM_SYSTEM_PROMPT_LENGTH),
                )
              }
              placeholder="Contoh: Jawab ringkas maksimal 3 paragraf, atau utamakan contoh TypeScript saat menjelaskan konsep pemrograman."
              className="w-full resize-y rounded-xl border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-card)] px-3.5 py-2.5 text-[14.5px] leading-[1.6] text-[var(--sk-ink)] placeholder:text-[#58547d] disabled:cursor-not-allowed disabled:opacity-60"
            />
            <p className="text-[12.5px] leading-relaxed text-[#58547d]">
              Dimuat sebagai instruksi tambahan (Layer 3). Batas keamanan dan
              aturan inti Miyagi pada Layer 1 (termasuk larangan LaTeX dan tanpa
              akses terminal/server) tetap aktif.
            </p>
          </div>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-5">
            <Link
              href="/chat"
              className="inline-flex items-center gap-1.5 rounded-xl border-[1.5px] border-[var(--border-subtle)] bg-[var(--bg-page)] px-4 py-2.5 text-[14px] font-semibold text-[var(--sk-ink)] hover:border-[var(--sk-ink)] hover:bg-[var(--bg-bubble-user)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Kembali ke Chat</span>
            </Link>

            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-[var(--sk-r)] border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[var(--sk-ink)] px-5 py-2 text-[14.5px] font-semibold text-[var(--sk-on-pri)] transition-transform active:translate-x-[1px] active:translate-y-[1px] disabled:cursor-not-allowed disabled:opacity-60"
              style={{ boxShadow: "var(--sk-btn-sh)" }}
            >
              {isSaving && (
                <Loader2
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
              )}
              <span>{isSaving ? "Menyimpan..." : "Simpan Pengaturan"}</span>
            </button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}

export default SettingsForm;
