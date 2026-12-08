import React from "react";
import { Moon, Sun } from "lucide-react";
import { useFederationLocale } from "@pr-federation/react";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

// Small icon button that flips light/dark. Uses the shared ThemeProvider, so the
// choice persists and drives both Tailwind `.dark` and the federation.css tokens.
export default function ThemeToggle({ className }) {
  const { theme, toggleTheme } = useTheme();
  const { t } = useFederationLocale();
  const isDark = theme === "dark";
  const label = isDark ? t("theme.to_light") : t("theme.to_dark");
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex items-center justify-center h-8 w-8 rounded-lg border border-sidebar-border",
        "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        "transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}
