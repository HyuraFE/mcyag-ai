"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  Loader2,
  LogOut,
  MessageSquare,
  Pencil,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import { SakugaNewChatButton } from "@/components/SakugaControls";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";

export interface SidebarConversation {
  id: string;
  title: string;
  mode: "santai" | "fokus";
  updatedAt: string;
}

export interface SidebarProps {
  conversations: SidebarConversation[];
  activeConversationId?: string | null;
  onSelectConversation?: (id: string) => void;
  onNewChat: () => void;
  onRenameConversation?: (
    id: string,
    nextTitle: string,
  ) => Promise<void> | void;
  onDeleteConversation?: (id: string) => Promise<void> | void;
  onLogout?: () => Promise<void> | void;
  userEmail?: string | null;
  settingsHref?: string;
  onNavigateSettings?: () => void;
  isSettingsActive?: boolean;
  newChatDisabled?: boolean;
  disableActions?: boolean;
  onCloseMobile?: () => void;
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

function formatShortIsoDate(iso: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!match) return null;
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIndex < 0 || monthIndex > 11 || !Number.isFinite(day) || day < 1) {
    return null;
  }
  return `${day} ${SHORT_MONTHS[monthIndex]}`;
}

export function Sidebar({
  conversations,
  activeConversationId = null,
  onSelectConversation,
  onNewChat,
  onRenameConversation,
  onDeleteConversation,
  onLogout,
  userEmail,
  settingsHref = "/settings",
  onNavigateSettings,
  isSettingsActive = false,
  newChatDisabled = false,
  disableActions = false,
  onCloseMobile,
}: SidebarProps) {
  const router = useRouter();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [editingId]);

  const handleNewChat = () => {
    if (newChatDisabled) return;
    setActionError(null);
    onNewChat();
    onCloseMobile?.();
  };

  const startRename = (conv: SidebarConversation) => {
    if (disableActions || pendingId !== null) return;
    setActionError(null);
    setConfirmDeleteId(null);
    setEditingId(conv.id);
    setDraftTitle(conv.title.slice(0, 80));
  };

  const cancelRename = () => {
    setEditingId(null);
    setDraftTitle("");
  };

  const submitRename = async (conv: SidebarConversation) => {
    if (!onRenameConversation || pendingId !== null) return;

    const trimmed = draftTitle.trim().slice(0, 80);
    if (!trimmed) {
      setActionError("Judul percakapan tidak boleh kosong.");
      renameInputRef.current?.focus();
      return;
    }

    if (trimmed === conv.title.trim()) {
      cancelRename();
      return;
    }

    setActionError(null);
    setPendingId(conv.id);
    try {
      await onRenameConversation(conv.id, trimmed);
      cancelRename();
    } catch {
      setActionError("Gagal mengganti judul chat. Coba lagi.");
    } finally {
      setPendingId(null);
    }
  };

  const handleRenameKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
    conv: SidebarConversation,
  ) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void submitRename(conv);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setActionError(null);
      cancelRename();
    }
  };

  const startDeleteConfirm = (id: string) => {
    if (disableActions || pendingId !== null) return;
    setActionError(null);
    setEditingId(null);
    setDraftTitle("");
    setConfirmDeleteId(id);
  };

  const cancelDeleteConfirm = () => {
    setConfirmDeleteId(null);
  };

  const confirmDelete = async (id: string) => {
    if (!onDeleteConversation || pendingId !== null) return;

    setActionError(null);
    setPendingId(id);
    try {
      await onDeleteConversation(id);
      setConfirmDeleteId(null);
    } catch {
      setActionError("Gagal menghapus chat. Coba lagi.");
    } finally {
      setPendingId(null);
    }
  };

  const handleLogout = async () => {
    if (isLoggingOut) return;

    setActionError(null);
    setIsLoggingOut(true);
    try {
      if (onLogout) {
        await onLogout();
      } else {
        if (isSupabaseConfigured()) {
          const supabase = createClient();
          await supabase.auth.signOut();
        }
        onCloseMobile?.();
        router.push("/login");
        router.refresh();
      }
    } catch {
      setActionError("Gagal keluar dari akun. Coba lagi.");
    } finally {
      setIsLoggingOut(false);
    }
  };

  const settingsItemClass = `flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13.5px] transition-colors ${
    isSettingsActive
      ? "border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-card)] font-semibold text-[var(--sk-ink)] shadow-[2px_2px_0_var(--sk-soft)]"
      : "border-[1.5px] border-transparent font-medium text-[var(--sk-ink)] hover:bg-[var(--bg-page)]"
  }`;

  return (
    <div className="flex h-full w-[260px] max-w-full shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--sk-ink)]">
      {/* Header brand */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[var(--sk-soft)] text-sm font-bold text-[var(--sk-ink)]"
          >
            M
          </div>
          <div className="min-w-0">
            <p className="truncate text-[14px] font-bold leading-tight text-[var(--sk-ink)]">
              Miyagi
            </p>
            <p className="truncate text-[12px] leading-tight text-[#58547d]">
              mcyag-ai
            </p>
          </div>
        </div>

        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Tutup riwayat chat"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border-[1.5px] border-transparent text-[var(--sk-ink)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-page)] lg:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Tombol Chat Baru */}
      <div className="px-3 pt-3 pb-2">
        <SakugaNewChatButton
          fullWidth
          label="Chat Baru"
          onClick={handleNewChat}
          disabled={newChatDisabled}
        />
      </div>

      {actionError && (
        <div
          role="alert"
          className="mx-3 mb-2 flex items-start justify-between gap-2 rounded-xl border-[1.5px] border-[var(--sk-acc)] bg-[#fff2f7] px-2.5 py-2 text-[12px] leading-snug text-[var(--sk-ink)]"
        >
          <span className="min-w-0 flex-1">{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Tutup pesan galat"
            className="shrink-0 cursor-pointer rounded p-0.5 text-[var(--sk-ink)] hover:bg-[var(--sk-card)]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Daftar riwayat percakapan */}
      <nav
        aria-label="Riwayat percakapan"
        className="flex-1 min-h-0 overflow-y-auto px-3 py-1.5"
      >
        <div className="mb-1.5 flex items-center justify-between px-1">
          <span className="text-[11.5px] font-semibold tracking-wide text-[#58547d] uppercase">
            Riwayat
          </span>
          {conversations.length > 0 && (
            <span className="text-[11.5px] font-medium text-[#58547d]">
              {conversations.length}
            </span>
          )}
        </div>

        {conversations.length === 0 ? (
          <div className="mt-2 rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 py-4 text-center">
            <MessageSquare
              className="mx-auto mb-2 h-5 w-5 text-[#58547d]"
              aria-hidden="true"
            />
            <p className="text-[13px] font-semibold text-[var(--sk-ink)]">
              Belum ada obrolan
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-[#58547d]">
              Tekan Chat Baru kalau mau mulai. Aku tidak bakal nebak sendiri.
            </p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {conversations.map((conv) => {
              const isActive = conv.id === activeConversationId;
              const isEditing = editingId === conv.id;
              const isConfirmingDelete = confirmDeleteId === conv.id;
              const isBusy = pendingId === conv.id;
              const shortDate = formatShortIsoDate(conv.updatedAt);

              const itemContainerClass = isActive
                ? "rounded-xl border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-card)] shadow-[2px_2px_0_var(--sk-soft)]"
                : "rounded-xl border-[1.5px] border-transparent hover:bg-[var(--bg-page)]";

              const canShowRename =
                Boolean(onRenameConversation) && !disableActions;
              const canShowDelete =
                Boolean(onDeleteConversation) && !disableActions;

              return (
                <li
                  key={conv.id}
                  className={`group min-w-0 ${itemContainerClass}`}
                >
                  {isEditing ? (
                    <div className="space-y-2 p-2">
                      <label htmlFor={`rename-${conv.id}`} className="sr-only">
                        Judul percakapan baru
                      </label>
                      <input
                        ref={renameInputRef}
                        id={`rename-${conv.id}`}
                        type="text"
                        maxLength={80}
                        value={draftTitle}
                        disabled={isBusy}
                        onChange={(event) =>
                          setDraftTitle(event.target.value.slice(0, 80))
                        }
                        onKeyDown={(event) => handleRenameKeyDown(event, conv)}
                        placeholder="Judul percakapan"
                        className="w-full min-w-0 rounded-lg border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-card)] px-2.5 py-1.5 text-[13px] text-[var(--sk-ink)] placeholder:text-[#58547d] disabled:opacity-60"
                      />
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[11px] text-[#58547d]">
                          {draftTitle.length}/80
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={cancelRename}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--sk-card)] px-2 py-1 text-[12px] font-medium text-[var(--sk-ink)] hover:bg-[var(--bg-page)] disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Batal</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void submitRename(conv)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-ink)] px-2 py-1 text-[12px] font-semibold text-[var(--sk-on-pri)] disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {isBusy ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Check
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            )}
                            <span>Simpan</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : isConfirmingDelete ? (
                    <div
                      className="space-y-2 p-2.5"
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          event.preventDefault();
                          event.stopPropagation();
                          cancelDeleteConfirm();
                        }
                      }}
                    >
                      <p className="text-[12.5px] font-semibold leading-snug text-[var(--sk-ink)]">
                        Hapus &ldquo;{conv.title}&rdquo;?
                      </p>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={cancelDeleteConfirm}
                          className="cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--sk-card)] px-2.5 py-1 text-[12px] font-medium text-[var(--sk-ink)] hover:bg-[var(--bg-page)] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void confirmDelete(conv.id)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-ink)] px-2.5 py-1 text-[12px] font-semibold text-[var(--sk-on-pri)] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {isBusy && (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          )}
                          <span>Hapus</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex min-w-0 items-center gap-1 px-2 py-1.5">
                      {onSelectConversation ? (
                        <button
                          type="button"
                          aria-current={isActive ? "page" : undefined}
                          onClick={() => {
                            onSelectConversation(conv.id);
                            onCloseMobile?.();
                          }}
                          className="min-w-0 flex-1 cursor-pointer rounded-lg px-1 py-0.5 text-left"
                        >
                          <span
                            className={`block truncate text-[13.5px] leading-snug text-[var(--sk-ink)] ${
                              isActive ? "font-semibold" : "font-medium"
                            }`}
                          >
                            {conv.title}
                          </span>
                          <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-[#58547d]">
                            <span>
                              {conv.mode === "fokus" ? "Fokus" : "Santai"}
                            </span>
                            {shortDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{shortDate}</span>
                              </>
                            )}
                          </span>
                        </button>
                      ) : (
                        <Link
                          href={`/chat/${conv.id}`}
                          aria-current={isActive ? "page" : undefined}
                          onClick={() => onCloseMobile?.()}
                          className="min-w-0 flex-1 rounded-lg px-1 py-0.5 text-left"
                        >
                          <span
                            className={`block truncate text-[13.5px] leading-snug text-[var(--sk-ink)] ${
                              isActive ? "font-semibold" : "font-medium"
                            }`}
                          >
                            {conv.title}
                          </span>
                          <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-[#58547d]">
                            <span>
                              {conv.mode === "fokus" ? "Fokus" : "Santai"}
                            </span>
                            {shortDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{shortDate}</span>
                              </>
                            )}
                          </span>
                        </Link>
                      )}

                      {(canShowRename || canShowDelete) && (
                        <div
                          className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
                            isActive
                              ? "opacity-100"
                              : "opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
                          }`}
                        >
                          {canShowRename && (
                            <button
                              type="button"
                              onClick={() => startRename(conv)}
                              disabled={pendingId !== null}
                              aria-label={`Ubah judul ${conv.title}`}
                              title="Ubah judul"
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[#58547d] hover:bg-[var(--bg-bubble-user)] hover:text-[var(--sk-ink)] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <Pencil
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            </button>
                          )}
                          {canShowDelete && (
                            <button
                              type="button"
                              onClick={() => startDeleteConfirm(conv.id)}
                              disabled={pendingId !== null}
                              aria-label={`Hapus chat ${conv.title}`}
                              title="Hapus chat"
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[#58547d] hover:bg-[#fff0f6] hover:text-[var(--sk-ink)] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <Trash2
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      {/* Footer navigasi & akun */}
      <div className="space-y-1.5 border-t border-[var(--border-subtle)] p-3">
        {onNavigateSettings ? (
          <button
            type="button"
            aria-current={isSettingsActive ? "page" : undefined}
            onClick={() => {
              onNavigateSettings();
              onCloseMobile?.();
            }}
            className={`${settingsItemClass} cursor-pointer`}
          >
            <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Pengaturan</span>
          </button>
        ) : (
          <Link
            href={settingsHref}
            aria-current={isSettingsActive ? "page" : undefined}
            onClick={() => onCloseMobile?.()}
            className={settingsItemClass}
          >
            <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Pengaturan</span>
          </Link>
        )}

        {userEmail && (
          <p
            title={userEmail}
            className="truncate px-3 pt-0.5 text-[12px] text-[#58547d]"
          >
            {userEmail}
          </p>
        )}

        <button
          type="button"
          onClick={() => void handleLogout()}
          disabled={isLoggingOut}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl border-[1.5px] border-transparent px-3 py-2 text-left text-[13.5px] font-medium text-[var(--sk-ink)] transition-colors hover:bg-[var(--bg-page)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isLoggingOut ? (
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin"
              aria-hidden="true"
            />
          ) : (
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">
            {isLoggingOut ? "Keluar..." : "Keluar"}
          </span>
        </button>
      </div>
    </div>
  );
}

export default Sidebar;
