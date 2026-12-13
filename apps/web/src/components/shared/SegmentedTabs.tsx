"use client";

import React, { useRef } from "react";
import { cn } from "@/lib/utils";

export interface SegmentedTabItem<V extends string> {
  value: V;
  label: React.ReactNode;
  count?: number;
  disabled?: boolean;
}

export interface SegmentedTabsProps<V extends string> {
  value: V;
  onValueChange: (v: V) => void;
  items: SegmentedTabItem<V>[];
  ariaLabel: string;
  size?: "sm" | "md";
  className?: string;
}

export function SegmentedTabs<V extends string>({
  value,
  onValueChange,
  items,
  ariaLabel,
  size = "md",
  className,
}: SegmentedTabsProps<V>): React.JSX.Element {
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    const enabledIndices = items
      .map((item, idx) => (item.disabled ? -1 : idx))
      .filter((idx) => idx !== -1);
    if (enabledIndices.length === 0) return;

    const currentPos = enabledIndices.indexOf(index);
    let nextIndex: number | undefined;

    if (e.key === "ArrowRight") {
      nextIndex = enabledIndices[(currentPos + 1) % enabledIndices.length];
    } else if (e.key === "ArrowLeft") {
      nextIndex =
        enabledIndices[
          (currentPos - 1 + enabledIndices.length) % enabledIndices.length
        ];
    } else if (e.key === "Home") {
      nextIndex = enabledIndices[0];
    } else if (e.key === "End") {
      nextIndex = enabledIndices[enabledIndices.length - 1];
    }

    if (nextIndex === undefined) return;
    e.preventDefault();
    const targetItem = items[nextIndex];
    if (targetItem) {
      onValueChange(targetItem.value);
      buttonRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-border bg-surface-low p-1",
        className
      )}
    >
      {items.map((item, idx) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            disabled={item.disabled}
            onClick={() => !item.disabled && onValueChange(item.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-45",
              size === "sm"
                ? "min-h-9 px-3 py-1.5 text-xs"
                : "min-h-10 px-3.5 py-2 text-sm",
              selected
                ? "bg-surface-lowest font-semibold text-vpay-ink shadow-sm ring-1 ring-border/80"
                : "text-vpay-muted hover:bg-surface-lowest/60 hover:text-vpay-ink"
            )}
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span
                className={cn(
                  "font-mono-tabular rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none",
                  selected
                    ? "bg-primary text-primary-foreground"
                    : "bg-surface-container text-vpay-ink"
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
