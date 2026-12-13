"use client";

import React, { useState } from "react";
import { Check, Copy, ExternalLink, Shield } from "lucide-react";
import { truncateMiddle } from "@/lib/formatters";
import { stellarService } from "@/services/stellar.service";
import { cn } from "@/lib/utils";

interface StellarTxBadgeProps {
  hash: string;
  label?: string;
  explorerUrl?: string;
  network?: "TESTNET" | "PUBLIC";
  className?: string;
}

export function StellarTxBadge({
  hash,
  label = "Stellar Tx",
  explorerUrl,
  network = "TESTNET",
  className,
}: StellarTxBadgeProps) {
  const [copied, setCopied] = useState(false);
  const href = explorerUrl ?? stellarService.getExplorerTxUrl(hash, network);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable in non-secure context
    }
  };

  return (
    <div
      className={cn(
        "inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-border bg-surface-low px-2.5 py-0.5 text-xs text-vpay-ink",
        className
      )}
    >
      <Shield className="h-3.5 w-3.5 shrink-0 text-vpay-emerald" />
      <span className="font-medium text-vpay-muted">{label}:</span>
      <code className="font-mono-tabular font-medium text-vpay-ink">
        {truncateMiddle(hash, 6, 5)}
      </code>

      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-vpay-muted transition-colors motion-reduce:transition-none hover:bg-surface-container hover:text-vpay-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        title="Sao chép mã giao dịch Stellar"
        aria-label="Sao chép mã giao dịch Stellar"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-vpay-emerald" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
      </button>

      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-vpay-muted transition-colors motion-reduce:transition-none hover:bg-surface-container hover:text-vpay-emerald focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        title="Xem trên Stellar Explorer"
        aria-label="Xem trên Stellar Explorer"
      >
        <ExternalLink className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}
