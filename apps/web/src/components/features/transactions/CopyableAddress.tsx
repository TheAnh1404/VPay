"use client";

import React, { useState } from "react";
import { Check, Copy } from "lucide-react";
import { truncateMiddle } from "@/lib/formatters";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

interface CopyableAddressProps {
  address: string;
  head?: number;
  tail?: number;
  label?: string;
  className?: string;
}

export function CopyableAddress({
  address,
  head = 6,
  tail = 4,
  label = "Sao chép địa chỉ ví",
  className,
}: CopyableAddressProps) {
  const [copied, setCopied] = useState(false);
  const { pushToast } = useToast();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      pushToast({
        title: "Đã sao chép địa chỉ ví",
        description: truncateMiddle(address, head, tail),
        tone: "emerald",
        durationMs: 2500,
      });
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      pushToast({
        title: "Không thể sao chép tự động",
        description: "Vui lòng chọn và sao chép thủ công.",
        tone: "warning",
      });
    }
  };

  return (
    <span className={cn("inline-flex max-w-full items-center gap-1.5", className)}>
      <code
        title={address}
        className="truncate font-mono-tabular text-xs font-semibold text-vpay-ink"
      >
        {truncateMiddle(address, head, tail)}
      </code>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={label}
        title={label}
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-transparent text-vpay-muted transition-colors hover:border-border hover:bg-surface-low hover:text-vpay-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-vpay-emerald" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
      </button>
    </span>
  );
}
