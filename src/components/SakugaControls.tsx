"use client";

import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type HTMLAttributes,
  type Ref,
} from "react";

export type ChatMode = "santai" | "fokus";

export interface SakugaTriggerHandle {
  trigger: () => void;
  focus: () => void;
}

interface SakugaElementBase extends HTMLElement {
  trigger?: (...args: unknown[]) => void;
}

interface SakugaSendElement extends SakugaElementBase {
  disabled: boolean;
  label: string;
}

interface SakugaLikeElement extends SakugaElementBase {
  active: boolean;
  pressed: boolean;
  disabled: boolean;
}

interface SakugaCopyElement extends SakugaElementBase {
  copied: boolean;
  disabled: boolean;
}

interface SakugaModeSwitchElement extends SakugaElementBase {
  mode: ChatMode;
  checked: boolean;
  value: ChatMode;
  disabled: boolean;
}

interface SakugaNewChatElement extends SakugaElementBase {
  disabled: boolean;
  label: string;
}

type SakugaBaseProps<T extends HTMLElement> = HTMLAttributes<T> & {
  ref?: Ref<T>;
  disabled?: "" | boolean;
  "aria-label"?: string;
};

type SakugaSendIntrinsicProps = SakugaBaseProps<SakugaSendElement> & {
  label?: string;
  compact?: "" | boolean;
};

type SakugaLikeIntrinsicProps = SakugaBaseProps<SakugaLikeElement> & {
  active?: "" | boolean;
  pressed?: "" | boolean;
};

type SakugaCopyIntrinsicProps = SakugaBaseProps<SakugaCopyElement> & {
  copied?: "" | boolean;
  label?: string;
  "copied-label"?: string;
  variant?: "light" | "dark";
};

type SakugaModeSwitchIntrinsicProps = SakugaBaseProps<SakugaModeSwitchElement> & {
  mode?: ChatMode;
  checked?: "" | boolean;
};

type SakugaNewChatIntrinsicProps = SakugaBaseProps<SakugaNewChatElement> & {
  label?: string;
  "full-width"?: "" | boolean;
};

declare global {
  interface HTMLElementTagNameMap {
    "sakuga-send": SakugaSendElement;
    "sakuga-like": SakugaLikeElement;
    "sakuga-copy": SakugaCopyElement;
    "sakuga-mode-switch": SakugaModeSwitchElement;
    "sakuga-new-chat": SakugaNewChatElement;
  }
}

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      "sakuga-send": SakugaSendIntrinsicProps;
      "sakuga-like": SakugaLikeIntrinsicProps;
      "sakuga-copy": SakugaCopyIntrinsicProps;
      "sakuga-mode-switch": SakugaModeSwitchIntrinsicProps;
      "sakuga-new-chat": SakugaNewChatIntrinsicProps;
    }
  }
}

export interface SakugaSendButtonProps {
  onClick?: () => void;
  disabled?: boolean;
  label?: string;
  ariaLabel?: string;
  compact?: boolean;
  className?: string;
  id?: string;
  ref?: Ref<SakugaTriggerHandle>;
}

export function SakugaSendButton({
  onClick,
  disabled = false,
  label = "Kirim",
  ariaLabel,
  compact = false,
  className,
  id,
  ref,
}: SakugaSendButtonProps) {
  const hostRef = useRef<SakugaSendElement>(null);

  useImperativeHandle(ref, () => ({
    trigger: () => {
      hostRef.current?.trigger?.();
    },
    focus: () => {
      hostRef.current?.focus();
    },
  }));

  return (
    <sakuga-send
      ref={hostRef}
      id={id}
      className={className}
      label={label}
      aria-label={ariaLabel || label}
      compact={compact ? "" : undefined}
      disabled={disabled ? "" : undefined}
      onClick={() => {
        if (disabled) return;
        onClick?.();
      }}
    >
      <span>{label}</span>
    </sakuga-send>
  );
}

export interface SakugaLikeButtonProps {
  liked: boolean;
  onToggle: (nextLiked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  id?: string;
  ref?: Ref<SakugaTriggerHandle>;
}

export function SakugaLikeButton({
  liked,
  onToggle,
  disabled = false,
  ariaLabel,
  className,
  id,
  ref,
}: SakugaLikeButtonProps) {
  const hostRef = useRef<SakugaLikeElement>(null);

  useImperativeHandle(ref, () => ({
    trigger: () => {
      hostRef.current?.trigger?.(liked);
    },
    focus: () => {
      hostRef.current?.focus();
    },
  }));

  const resolvedAria = ariaLabel || (liked ? "Batal sukai jawaban" : "Sukai jawaban");

  return (
    <sakuga-like
      ref={hostRef}
      id={id}
      className={className}
      active={liked ? "" : undefined}
      disabled={disabled ? "" : undefined}
      aria-label={resolvedAria}
      onClick={() => {
        if (disabled) return;
        onToggle(!liked);
      }}
    >
      <span className="sr-only">{resolvedAria}</span>
    </sakuga-like>
  );
}

export interface SakugaCopyButtonProps {
  text?: string;
  copied?: boolean;
  onCopy?: () => void | Promise<void>;
  label?: string;
  copiedLabel?: string;
  ariaLabel?: string;
  variant?: "light" | "dark";
  disabled?: boolean;
  className?: string;
  id?: string;
  ref?: Ref<SakugaTriggerHandle>;
}

export function SakugaCopyButton({
  text,
  copied,
  onCopy,
  label,
  copiedLabel = "Tersalin",
  ariaLabel = "Salin",
  variant = "light",
  disabled = false,
  className,
  id,
  ref,
}: SakugaCopyButtonProps) {
  const hostRef = useRef<SakugaCopyElement>(null);
  const [internalCopied, setInternalCopied] = useState(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isControlled = copied !== undefined;
  const isCopied = isControlled ? copied : internalCopied;

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);

  useImperativeHandle(ref, () => ({
    trigger: () => {
      hostRef.current?.trigger?.();
    },
    focus: () => {
      hostRef.current?.focus();
    },
  }));

  const handleClick = () => {
    if (disabled) return;
    if (text !== undefined && typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    if (!isControlled) {
      setInternalCopied(true);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      resetTimerRef.current = setTimeout(() => {
        setInternalCopied(false);
      }, 1800);
    }
    void onCopy?.();
  };

  return (
    <sakuga-copy
      ref={hostRef}
      id={id}
      className={className}
      copied={isCopied ? "" : undefined}
      label={label}
      copied-label={copiedLabel}
      aria-label={isCopied ? copiedLabel : ariaLabel}
      variant={variant}
      disabled={disabled ? "" : undefined}
      onClick={handleClick}
    >
      <span className="sr-only">{isCopied ? copiedLabel : label || ariaLabel}</span>
    </sakuga-copy>
  );
}

export interface SakugaModeSwitchProps {
  mode: ChatMode;
  onModeChange: (nextMode: ChatMode) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  id?: string;
  ref?: Ref<SakugaTriggerHandle>;
}

export function SakugaModeSwitch({
  mode,
  onModeChange,
  disabled = false,
  ariaLabel,
  className,
  id,
  ref,
}: SakugaModeSwitchProps) {
  const hostRef = useRef<SakugaModeSwitchElement>(null);

  useImperativeHandle(ref, () => ({
    trigger: () => {
      hostRef.current?.trigger?.(mode);
    },
    focus: () => {
      hostRef.current?.focus();
    },
  }));

  const resolvedAria =
    ariaLabel || `Mode percakapan: ${mode === "fokus" ? "Fokus" : "Santai"}`;

  return (
    <sakuga-mode-switch
      ref={hostRef}
      id={id}
      className={className}
      mode={mode}
      disabled={disabled ? "" : undefined}
      aria-label={resolvedAria}
      onClick={() => {
        if (disabled) return;
        onModeChange(mode === "fokus" ? "santai" : "fokus");
      }}
    >
      <span className="inline-flex items-center text-xs font-semibold text-[var(--sk-ink)]">
        {mode === "fokus" ? "Fokus" : "Santai"}
      </span>
    </sakuga-mode-switch>
  );
}

export interface SakugaNewChatButtonProps {
  onClick?: () => void;
  disabled?: boolean;
  label?: string;
  ariaLabel?: string;
  fullWidth?: boolean;
  className?: string;
  id?: string;
  ref?: Ref<SakugaTriggerHandle>;
}

export function SakugaNewChatButton({
  onClick,
  disabled = false,
  label = "Chat Baru",
  ariaLabel,
  fullWidth = false,
  className,
  id,
  ref,
}: SakugaNewChatButtonProps) {
  const hostRef = useRef<SakugaNewChatElement>(null);

  useImperativeHandle(ref, () => ({
    trigger: () => {
      hostRef.current?.trigger?.();
    },
    focus: () => {
      hostRef.current?.focus();
    },
  }));

  return (
    <sakuga-new-chat
      ref={hostRef}
      id={id}
      className={className}
      label={label}
      aria-label={ariaLabel || label}
      full-width={fullWidth ? "" : undefined}
      disabled={disabled ? "" : undefined}
      onClick={() => {
        if (disabled) return;
        onClick?.();
      }}
    >
      <span>{label}</span>
    </sakuga-new-chat>
  );
}
