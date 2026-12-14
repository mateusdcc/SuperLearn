import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors",
  {
    variants: {
      variant: {
        default: "bg-zinc-100 text-zinc-800 border border-zinc-200/80",
        secondary: "bg-secondary text-muted-foreground",
        destructive: "bg-red-50 text-red-700 border border-red-200/70",
        success: "bg-emerald-50 text-emerald-700 border border-emerald-200/70",
        outline: "border border-border text-muted-foreground",
        info: "bg-blue-50 text-blue-700 border border-blue-200/70",
        lavender: "bg-violet-50 text-violet-700 border border-violet-200/70",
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
