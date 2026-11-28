import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-md border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-primary-foreground",
        secondary:
          "border-transparent bg-surface-container text-vpay-ink",
        destructive:
          "border-vpay-danger/20 bg-vpay-danger-soft text-vpay-danger",
        outline: "border-vpay-outline text-vpay-ink bg-surface-lowest",
        emerald:
          "border-vpay-emerald/20 bg-vpay-emerald/10 text-vpay-emerald",
        accent:
          "border-vpay-lime-ink/15 bg-vpay-lime text-vpay-lime-ink",
        warning:
          "border-amber-500/25 bg-amber-50 text-amber-800",
        info:
          "border-blue-500/20 bg-surface-low text-blue-800",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
