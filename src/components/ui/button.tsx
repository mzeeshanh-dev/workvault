import React from "react";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/feedback";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "outline";
type Size = "sm" | "md" | "icon";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-primary text-white hover:bg-primary-hover border border-primary",
  secondary: "bg-surface-elevated text-foreground border border-border hover:border-border-light hover:bg-surface",
  outline: "bg-transparent text-foreground border border-border hover:bg-surface-elevated",
  ghost: "bg-transparent text-foreground-muted border border-transparent hover:bg-surface-elevated hover:text-foreground",
  danger: "bg-danger/10 text-danger border border-danger/40 hover:bg-danger/20",
};

const SIZES: Record<Size, string> = {
  sm: "h-8 px-3 text-xs gap-1.5",
  md: "h-9 px-4 text-sm gap-2",
  icon: "h-8 w-8 justify-center",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "sm", loading, className, children, disabled, type = "button", ...props },
  ref
) {
  // Icon-only buttons get a visible tooltip from their accessible name.
  const tip = (props as Record<string, unknown>)["data-tip"] ?? (size === "icon" ? props["aria-label"] : undefined);
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      data-tip={tip as string | undefined}
      className={cn(
        "inline-flex shrink-0 items-center rounded-md font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-offset-1 focus-visible:ring-offset-background",
        "disabled:cursor-not-allowed disabled:opacity-50",
        VARIANTS[variant],
        SIZES[size],
        className
      )}
      {...props}
    >
      {loading && <Spinner className="h-3.5 w-3.5" />}
      {children}
    </button>
  );
});
