"use client";

import { useTheme } from "next-themes";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Sun, Moon, Search, Wifi, WifiOff, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi } from "@/lib/engine-client";
import { toast } from "sonner";

const emptySubscribe = () => () => {};

export function Header() {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let ignore = false;
    // Check engine connection
    engineApi
      .health()
      .then(() => {
        if (!ignore) setConnected(true);
      })
      .catch(() => {
        if (!ignore) setConnected(false);
      });

    const interval = setInterval(() => {
      engineApi
        .health()
        .then(() => {
          if (!ignore) setConnected(true);
        })
        .catch(() => {
          if (!ignore) setConnected(false);
        });
    }, 5000);

    return () => {
      ignore = true;
      clearInterval(interval);
    };
  }, []);

  return (
    <header
      className={cn(
        "fixed top-0 right-0 z-30 h-14",
        "bg-[rgb(var(--bg-surface))]/80 backdrop-blur-xl",
        "border-b border-[rgb(var(--border-subtle))]",
        "flex items-center justify-between px-6",
        "transition-all duration-300"
      )}
      style={{ left: "var(--sidebar-current-width, 260px)" }}
    >
      {/* Search / Command Palette Trigger */}
      <button
        onClick={() => {
          const open = (window as any).__openCommandPalette;
          if (typeof open === "function") open();
        }}
        className={cn(
          "flex items-center gap-2 px-3 py-1.5 rounded-lg",
          "bg-[rgb(var(--bg-primary))] border border-[rgb(var(--border-subtle))]",
          "text-[rgb(var(--text-muted))] text-sm",
          "hover:border-[rgb(var(--border-primary))] hover:text-[rgb(var(--text-secondary))]",
          "transition-all w-72"
        )}
      >
        <Search className="w-3.5 h-3.5" />
        <span>Search commands...</span>
        <kbd className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-[rgb(var(--bg-surface-hover))] border border-[rgb(var(--border-subtle))] font-mono">
          Ctrl+K
        </kbd>
      </button>

      {/* Right Side */}
      <div className="flex items-center gap-3">
        {/* Global 1-Click Undo Last Scaffold */}
        {connected && (
          <button
            onClick={() => {
              engineApi
                .executeCommand("scripe", ["undo", "--confirm"])
                .then(() => toast.success("Rolled back last scaffold operation"))
                .catch((err: Error) => toast.error(err.message || "Nothing to undo"));
            }}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-amber-400 border border-amber-500/25 hover:bg-amber-500/10 transition-all cursor-pointer"
            title="Rollback the most recent scripe scaffold transaction (.scripe/journal.json)"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Undo Last Scaffold</span>
          </button>
        )}

        {/* Connection Status */}
        <div
          className={cn(
            "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium",
            connected
              ? "bg-green-500/10 text-green-400 border border-green-500/20"
              : "bg-red-500/10 text-red-400 border border-red-500/20"
          )}
        >
          {connected ? (
            <>
              <Wifi className="w-3 h-3" />
              <span>Engine Connected</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3 h-3" />
              <span>Disconnected</span>
            </>
          )}
        </div>

        {/* Theme Toggle */}
        {mounted && (
          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className={cn(
              "flex items-center justify-center w-8 h-8 rounded-lg",
              "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))]",
              "hover:bg-[rgb(var(--bg-surface-hover))] transition-all"
            )}
            aria-label="Toggle theme"
          >
            {theme === "dark" ? (
              <Sun className="w-4 h-4" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>
        )}
      </div>
    </header>
  );
}
