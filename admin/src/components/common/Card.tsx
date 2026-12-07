import type { ReactNode } from "react";

interface CardProps {
  children: ReactNode;
  className?: string;
  /** Adds a subtle shadow lift + border tint on hover. Pass onClick or use inside a clickable context. */
  hover?: boolean;
  onClick?: () => void;
  padding?: "none" | "sm" | "md" | "lg";
}

const paddingMap = {
  none: "",
  sm: "p-3",
  md: "p-4",
  lg: "p-5",
};

/**
 * Standard elevated card — border, background, rounded corners, optional hover.
 * Drop-in for any card-shaped surface across the admin panel.
 */
export default function Card({
  children,
  className = "",
  hover = false,
  onClick,
  padding = "lg",
}: CardProps) {
  const hoverClasses = hover
    ? "hover:shadow-md hover:border-primary/30 transition-all duration-200"
    : "";

  const cursorClass = onClick ? "cursor-pointer" : "";

  return (
    <div
      className={`bg-background-elevated border border-border-light rounded-2xl shadow-sm ${paddingMap[padding]} ${hoverClasses} ${cursorClass} ${className}`}
      onClick={onClick}
    >
      {children}
    </div>
  );
}
