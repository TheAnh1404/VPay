import * as React from "react";
import { cn } from "@/lib/utils";

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "text" | "circle" | "card";
}

function Skeleton({
  className,
  variant = "default",
  ...props
}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-pulse bg-surface-container",
        variant === "default" && "rounded-md",
        variant === "text" && "h-4 w-full rounded",
        variant === "circle" && "rounded-full",
        variant === "card" && "rounded-lg border border-border/60",
        className
      )}
      {...props}
    />
  );
}

export { Skeleton };
