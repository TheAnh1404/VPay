"use client";

import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface MobileDrawerProps {
  open: boolean;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  id: string;
  ariaLabel: string;
  title?: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Accessible slide-over mobile navigation drawer with Esc, backdrop click,
 * focus placement on open, and focus return to the trigger button on close.
 */
export function MobileDrawer({
  open,
  onClose,
  triggerRef,
  id,
  ariaLabel,
  title = "Menu điều hướng",
  className,
  children,
}: MobileDrawerProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        triggerRef.current?.focus();
      }
      return;
    }

    wasOpenRef.current = true;
    const firstFocusable = panelRef.current?.querySelector<HTMLElement>(
      "a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])"
    );
    if (firstFocusable) {
      firstFocusable.focus();
    } else {
      panelRef.current?.focus();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose, triggerRef]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 top-16 z-40 bg-vpay-charcoal/45 backdrop-blur-[1px] lg:hidden"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        id={id}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        tabIndex={-1}
        className={cn(
          "flex h-full w-72 max-w-[calc(100vw-2rem)] flex-col justify-between overflow-y-auto border-r border-border bg-surface-lowest p-4 text-vpay-ink shadow-elevated focus:outline-none",
          className
        )}
      >
        <div className="mb-3 flex items-center justify-between border-b border-border pb-2.5">
          <span className="text-xs font-bold uppercase tracking-wider text-vpay-muted">
            {title}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-vpay-muted hover:bg-surface-low hover:text-vpay-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 flex-col justify-between">{children}</div>
      </div>
    </div>
  );
}
