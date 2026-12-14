"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Menu } from "lucide-react";

export interface AppShellProps {
  sidebar: ReactNode;
  headerTitle?: string;
  headerSubtitle?: string;
  headerRight?: ReactNode;
  children: ReactNode;
  mobileDrawerOpen?: boolean;
  onMobileDrawerOpenChange?: (open: boolean) => void;
}

export function AppShell({
  sidebar,
  headerTitle = "Miyagi",
  headerSubtitle,
  headerRight,
  children,
  mobileDrawerOpen,
  onMobileDrawerOpenChange,
}: AppShellProps) {
  const drawerId = useId();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);

  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerPanelRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);

  const isControlled = mobileDrawerOpen !== undefined;
  const isDrawerOpen = isControlled ? mobileDrawerOpen : uncontrolledOpen;

  const setDrawerOpen = useCallback(
    (nextOpen: boolean) => {
      if (!isControlled) {
        setUncontrolledOpen(nextOpen);
      }
      onMobileDrawerOpenChange?.(nextOpen);
    },
    [isControlled, onMobileDrawerOpenChange],
  );

  useEffect(() => {
    if (!isDrawerOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        menuButtonRef.current?.focus();
      }
      return;
    }

    wasOpenRef.current = true;
    drawerPanelRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        setDrawerOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isDrawerOpen, setDrawerOpen]);

  useEffect(() => {
    if (!isDrawerOpen || typeof window === "undefined") return;

    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    const handleViewportChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setDrawerOpen(false);
      }
    };

    mediaQuery.addEventListener("change", handleViewportChange);
    return () => {
      mediaQuery.removeEventListener("change", handleViewportChange);
    };
  }, [isDrawerOpen, setDrawerOpen]);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[var(--bg-page)] text-[var(--sk-ink)]">
      {/* Sidebar desktop (>= 1024px) */}
      <aside
        aria-label="Sidebar navigasi"
        className="hidden h-full w-[260px] shrink-0 lg:flex"
      >
        {sidebar}
      </aside>

      {/* Drawer mobile (< 1024px) */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-[#1d1a4a]/40"
          />
          <div
            ref={drawerPanelRef}
            id={drawerId}
            role="dialog"
            aria-modal="true"
            aria-label="Menu riwayat chat"
            tabIndex={-1}
            className="relative z-50 flex h-full w-[260px] max-w-[85vw] shrink-0 bg-[var(--bg-sidebar)] shadow-[3px_0_0_var(--sk-ink)] focus:outline-none"
          >
            {sidebar}
          </div>
        </div>
      )}

      {/* Area kanan utama */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 sm:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setDrawerOpen(!isDrawerOpen)}
              aria-label="Buka riwayat chat"
              aria-expanded={isDrawerOpen}
              aria-controls={isDrawerOpen ? drawerId : undefined}
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border-[1.5px] border-[var(--sk-ink)] bg-[var(--sk-card)] text-[var(--sk-ink)] shadow-[2px_2px_0_var(--sk-soft)] hover:bg-[var(--bg-bubble-user)] lg:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-bold leading-tight text-[var(--sk-ink)]">
                {headerTitle}
              </p>
              {headerSubtitle && (
                <p className="truncate text-[12px] leading-tight text-[#58547d]">
                  {headerSubtitle}
                </p>
              )}
            </div>
          </div>

          {headerRight && (
            <div className="flex shrink-0 items-center gap-2">
              {headerRight}
            </div>
          )}
        </header>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

export default AppShell;
