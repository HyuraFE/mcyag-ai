"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { KeyRound, Square } from "lucide-react";
import {
  SakugaModeSwitch,
  SakugaSendButton,
  type ChatMode,
  type SakugaTriggerHandle,
} from "@/components/SakugaControls";
import { MAX_MESSAGE_LENGTH } from "@/lib/validation";

export interface ComposerProps {
  value?: string;
  onChange?: (nextValue: string) => void;
  onSend: (message: string) => void | Promise<void>;
  onStop?: () => void;
  mode: ChatMode;
  onModeChange: (nextMode: ChatMode) => void;
  isStreaming?: boolean;
  disabled?: boolean;
  disabledByOnboarding?: boolean;
  settingsHref?: string;
  maxLength?: number;
  className?: string;
}

const MIN_TEXTAREA_HEIGHT = 44;
const MAX_TEXTAREA_HEIGHT = 180;
const CHAR_COUNTER_THRESHOLD = 12_000;

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  mode,
  onModeChange,
  isStreaming = false,
  disabled = false,
  disabledByOnboarding = false,
  settingsHref = "/settings",
  maxLength = MAX_MESSAGE_LENGTH,
  className,
}: ComposerProps) {
  const textareaId = useId();
  const [internalValue, setInternalValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const sendRef = useRef<SakugaTriggerHandle>(null);

  const isControlled = value !== undefined;
  const currentValue = isControlled ? value : internalValue;

  const updateValue = useCallback(
    (next: string) => {
      const clamped = next.slice(0, maxLength);
      if (!isControlled) {
        setInternalValue(clamped);
      }
      onChange?.(clamped);
    },
    [isControlled, maxLength, onChange],
  );

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT);
    el.style.height = `${Math.max(MIN_TEXTAREA_HEIGHT, nextHeight)}px`;
    el.style.overflowY =
      el.scrollHeight > MAX_TEXTAREA_HEIGHT ? "auto" : "hidden";
  }, [currentValue]);

  const isInputDisabled = disabledByOnboarding || disabled;
  const trimmedValue = currentValue.trim();
  const canSend =
    !isInputDisabled && !isStreaming && trimmedValue.length > 0;

  const placeholder = disabledByOnboarding
    ? "Simpan API key & Model ID di Pengaturan dulu sebelum mulai ngobrol..."
    : mode === "fokus"
      ? "Tulis soal matematika, sains, atau kode yang mau dibedah..."
      : "Ada perlu apa? Langsung tulis saja, tidak usah basa-basi...";

  const modeHint =
    mode === "fokus"
      ? "Mode Fokus · Runtut & presisi"
      : "Mode Santai · Obrolan luwes";

  const handleSubmit = useCallback(() => {
    if (!canSend) return;
    const messageToSend = trimmedValue;
    updateValue("");
    void onSend(messageToSend);
  }, [canSend, onSend, trimmedValue, updateValue]);

  const handleTextareaChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    updateValue(event.target.value);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter") return;
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    if (event.nativeEvent.isComposing || event.keyCode === 229) {
      return;
    }

    event.preventDefault();
    if (!canSend) return;

    // Pemicu efek sakuga dijalankan sebelum nilai dikosongkan agar tombol belum disabled
    sendRef.current?.trigger();
    handleSubmit();
  };

  const showCharCounter = currentValue.length >= CHAR_COUNTER_THRESHOLD;

  return (
    <div
      className={[
        "sticky bottom-0 z-10 w-full bg-[var(--bg-page)]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="mx-auto w-full max-w-[760px] bg-[var(--bg-page)] px-4 pt-2 pb-4 md:px-6">
        <div
          className="w-full rounded-[var(--sk-r)] border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[var(--sk-card)]"
          style={{ boxShadow: "var(--sk-sh)" }}
        >
          {disabledByOnboarding && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-bubble-user)] px-3.5 py-2.5 rounded-t-[calc(var(--sk-r)-2px)]">
              <div className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-[var(--sk-ink)]">
                <KeyRound
                  className="h-4 w-4 shrink-0 text-[var(--sk-ink)]"
                  aria-hidden="true"
                />
                <span>
                  API key atau Model ID belum diatur. Lengkapi dulu di Pengaturan.
                </span>
              </div>
              <Link
                href={settingsHref}
                className="inline-flex shrink-0 items-center rounded-lg border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-ink)] px-3 py-1 text-[12.5px] font-semibold text-[var(--sk-on-pri)] hover:bg-[#2d2966]"
              >
                Buka Pengaturan
              </Link>
            </div>
          )}

          <div className="px-3.5 pt-3 pb-2">
            <label htmlFor={textareaId} className="sr-only">
              Tulis pesan untuk Miyagi
            </label>
            <textarea
              ref={textareaRef}
              id={textareaId}
              rows={1}
              value={currentValue}
              onChange={handleTextareaChange}
              onKeyDown={handleKeyDown}
              disabled={isInputDisabled}
              maxLength={maxLength}
              placeholder={placeholder}
              aria-describedby={
                showCharCounter ? `${textareaId}-counter` : undefined
              }
              className="block w-full resize-none rounded-lg bg-transparent text-[15px] leading-[1.6] text-[var(--sk-ink)] placeholder:text-[#58547d] focus:outline-none focus-visible:outline-[2.5px] focus-visible:outline-offset-2 focus-visible:outline-[var(--sk-acc)] disabled:cursor-not-allowed disabled:opacity-60"
              style={{
                minHeight: `${MIN_TEXTAREA_HEIGHT}px`,
                maxHeight: `${MAX_TEXTAREA_HEIGHT}px`,
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <SakugaModeSwitch
                mode={mode}
                onModeChange={onModeChange}
                disabled={disabledByOnboarding || isStreaming || disabled}
              />
              <span className="hidden truncate text-[12.5px] font-medium text-[#58547d] sm:inline">
                {modeHint}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              {showCharCounter && (
                <span
                  id={`${textareaId}-counter`}
                  className="text-[12px] font-medium text-[#58547d]"
                >
                  {currentValue.length.toLocaleString("id-ID")}/
                  {maxLength.toLocaleString("id-ID")}
                </span>
              )}

              {isStreaming ? (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="Hentikan respons"
                  className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-[var(--sk-r)] border-[length:var(--sk-bw)] border-[var(--sk-ink)] bg-[var(--sk-ink)] px-4 text-[14px] font-semibold leading-none text-[var(--sk-on-pri)] transition-transform active:translate-x-[1px] active:translate-y-[1px]"
                  style={{ boxShadow: "var(--sk-btn-sh)" }}
                >
                  <Square
                    className="h-3.5 w-3.5 shrink-0 fill-current"
                    aria-hidden="true"
                  />
                  <span>Stop</span>
                </button>
              ) : (
                <SakugaSendButton
                  ref={sendRef}
                  onClick={handleSubmit}
                  disabled={!canSend}
                  label="Kirim"
                  ariaLabel="Kirim pesan"
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Composer;
