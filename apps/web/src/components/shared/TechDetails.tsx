import React from "react";
import { ChevronDown, Code2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface TechDetailsProps {
  summary?: string;
  children: React.ReactNode;
  className?: string;
}

export function TechDetails({
  summary = "Chi tiết kỹ thuật",
  children,
  className,
}: TechDetailsProps): React.JSX.Element {
  return (
    <details
      className={cn(
        "group rounded-lg border border-border bg-surface-low/50 text-xs text-vpay-muted",
        className
      )}
    >
      <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3.5 py-2 font-semibold text-vpay-muted transition-colors motion-reduce:transition-none hover:bg-surface-low hover:text-vpay-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2">
          <Code2 className="h-3.5 w-3.5 shrink-0 text-vpay-muted" aria-hidden="true" />
          <span>{summary}</span>
        </span>
        <ChevronDown
          className="h-4 w-4 shrink-0 text-vpay-muted transition-transform duration-150 motion-reduce:transition-none group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="space-y-2 break-words border-t border-border/80 px-3.5 py-3 text-xs leading-relaxed text-vpay-muted">
        {children}
      </div>
    </details>
  );
}
