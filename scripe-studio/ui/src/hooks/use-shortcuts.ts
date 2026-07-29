"use client";

import { useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

// ─── Global Keyboard Shortcuts ────────────────────────────────────
// Provides studio-wide keyboard shortcuts for navigation, actions, etc.
// FIX(BUG-4): All action shortcuts now show toasts and navigate to terminal
// EXPANDED: Full coverage of all 15 sidebar pages + additional action shortcuts

interface ShortcutConfig {
  /** Called to toggle sidebar */
  onToggleSidebar?: () => void;
  /** Called to focus command palette / search */
  onOpenSearch?: () => void;
}

// All sidebar pages in order (matches sidebar navigation)
const PAGE_ROUTES = [
  "/",              // 1: Dashboard
  "/modules",       // 2: Modules
  "/explorer",      // 3: Explorer
  "/devserver",     // 4: Dev Server
  "/generators",    // 5: Generators
  "/terminal",      // 6: Terminal
  "/database",      // 7: Database
  "/docker",        // 8: Docker
  "/environment",   // 9: Environment
  // Ctrl+0 and beyond use Alt+key instead
];

// Extended pages beyond 1-9 (use Alt+key)
const ALT_PAGE_ROUTES: Record<string, string> = {
  "p": "/packages",       // Alt+P: Packages
  "q": "/quality",        // Alt+Q: Quality
  "t": "/testing",        // Alt+T: Testing
  "l": "/localization",   // Alt+L: Localization
  "m": "/monitoring",     // Alt+M: Monitoring
  "s": "/settings",       // Alt+S: Settings
};

export function useShortcuts(config: ShortcutConfig = {}) {
  const router = useRouter();

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    const isInput = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
    const ctrl = e.ctrlKey || e.metaKey;

    // ─── Navigation shortcuts (Ctrl+1-9) ────────────────────
    if (ctrl && !e.shiftKey && !e.altKey && e.key >= "1" && e.key <= "9") {
      const idx = parseInt(e.key) - 1;
      if (idx < PAGE_ROUTES.length) {
        e.preventDefault();
        router.push(PAGE_ROUTES[idx]);
      }
      return;
    }

    // ─── Extended navigation (Alt+key) ──────────────────────
    if (e.altKey && !ctrl && !e.shiftKey) {
      const route = ALT_PAGE_ROUTES[e.key.toLowerCase()];
      if (route) {
        e.preventDefault();
        router.push(route);
        return;
      }
    }

    // ─── Ctrl+K — Open search / command palette ──────────────
    if (ctrl && e.key === "k") {
      e.preventDefault();
      config.onOpenSearch?.();
      return;
    }

    // ─── Ctrl+B — Toggle sidebar ─────────────────────────────
    if (ctrl && !e.shiftKey && e.key === "b") {
      e.preventDefault();
      config.onToggleSidebar?.();
      const toggleBtn = document.querySelector("[data-sidebar-toggle]") as HTMLButtonElement;
      toggleBtn?.click();
      return;
    }

    // ─── Ctrl+T — New terminal tab (when on terminal page) ───
    if (ctrl && !e.shiftKey && e.key === "t") {
      if (window.location.pathname === "/terminal") {
        e.preventDefault();
        const addBtn = document.querySelector("[data-add-tab]") as HTMLButtonElement;
        addBtn?.click();
      }
      return;
    }

    // ─── Ctrl+W — Close terminal tab (when on terminal) ──────
    if (ctrl && e.key === "w") {
      if (window.location.pathname === "/terminal") {
        e.preventDefault();
        const closeBtn = document.querySelector("[data-close-tab]") as HTMLButtonElement;
        closeBtn?.click();
      }
      return;
    }

    // ─── Escape — Close any open modal/dialog ────────────────
    if (e.key === "Escape") {
      const closeBtn = document.querySelector("[data-modal-close]") as HTMLButtonElement;
      closeBtn?.click();
      return;
    }

    // ─── Ctrl+\` — Jump to terminal ───────────────────────────
    if (ctrl && e.key === "`") {
      e.preventDefault();
      router.push("/terminal");
      return;
    }

    // ─── Ctrl+Shift+B — Build all → navigate to terminal ─────
    if (ctrl && e.shiftKey && e.key === "B") {
      e.preventDefault();
      toast.success("Build All started", { description: "Opening terminal..." });
      import("@/lib/engine-client").then(({ engineApi }) => {
        engineApi.buildAll().catch(() => {});
      });
      router.push("/terminal");
      return;
    }

    // ─── Ctrl+Shift+D — Start dev servers → navigate to terminal
    if (ctrl && e.shiftKey && e.key === "D") {
      e.preventDefault();
      toast.success("Dev Servers starting", { description: "Opening terminal..." });
      import("@/lib/engine-client").then(({ engineApi }) => {
        engineApi.executeCommand("scripe", ["dev", "all"]).catch(() => {});
      });
      router.push("/terminal");
      return;
    }

    // ─── Ctrl+Shift+R — Run migrations → navigate to terminal ─
    if (ctrl && e.shiftKey && e.key === "R") {
      e.preventDefault();
      toast.success("Migrations started", { description: "Opening terminal..." });
      import("@/lib/engine-client").then(({ engineApi }) => {
        engineApi.updateDatabase(undefined, true).catch(() => {});
      });
      router.push("/terminal");
      return;
    }

    // ─── Ctrl+Shift+P — Run Doctor → navigate to terminal ────
    if (ctrl && e.shiftKey && e.key === "P") {
      e.preventDefault();
      toast.success("Doctor started", { description: "Opening terminal..." });
      import("@/lib/engine-client").then(({ engineApi }) => {
        engineApi.doctor().catch(() => {});
      });
      router.push("/terminal");
      return;
    }

    // ─── Ctrl+Shift+L — Lint → navigate to terminal ──────────
    if (ctrl && e.shiftKey && e.key === "L") {
      e.preventDefault();
      toast.success("Lint started", { description: "Opening terminal..." });
      import("@/lib/engine-client").then(({ engineApi }) => {
        engineApi.lint({ fix: true }).catch(() => {});
      });
      router.push("/terminal");
      return;
    }

    // ─── Ctrl+Shift+F — Format → navigate to terminal ────────
    if (ctrl && e.shiftKey && e.key === "F") {
      e.preventDefault();
      toast.success("Format started", { description: "Opening terminal..." });
      import("@/lib/engine-client").then(({ engineApi }) => {
        engineApi.format().catch(() => {});
      });
      router.push("/terminal");
      return;
    }

    // ─── Ctrl+Shift+I — Install deps → navigate to terminal ──
    if (ctrl && e.shiftKey && e.key === "I") {
      e.preventDefault();
      toast.success("Installing dependencies", { description: "Opening terminal..." });
      import("@/lib/engine-client").then(({ engineApi }) => {
        engineApi.install().catch(() => {});
      });
      router.push("/terminal");
      return;
    }

    // ─── Ctrl+Shift+C — Full check → navigate to terminal ────
    if (ctrl && e.shiftKey && e.key === "C") {
      e.preventDefault();
      toast.success("Full check started", { description: "Opening terminal..." });
      import("@/lib/engine-client").then(({ engineApi }) => {
        engineApi.check().catch(() => {});
      });
      router.push("/terminal");
      return;
    }

    // ─── Ctrl+Shift+T — Run tests → navigate to terminal ─────
    if (ctrl && e.shiftKey && e.key === "T") {
      e.preventDefault();
      toast.success("Tests started", { description: "Opening terminal..." });
      import("@/lib/engine-client").then(({ engineApi }) => {
        engineApi.runTests().catch(() => {});
      });
      router.push("/terminal");
      return;
    }

    // ─── Ctrl+Shift+S — Seed database → navigate to terminal ─
    if (ctrl && e.shiftKey && e.key === "S") {
      e.preventDefault();
      toast.success("Database seeding", { description: "Opening terminal..." });
      import("@/lib/engine-client").then(({ engineApi }) => {
        engineApi.seed().catch(() => {});
      });
      router.push("/terminal");
      return;
    }

    // ─── Ctrl+Shift+K — Clean project → navigate to terminal ─
    if (ctrl && e.shiftKey && e.key === "K") {
      e.preventDefault();
      toast.success("Cleaning project", { description: "Opening terminal..." });
      import("@/lib/engine-client").then(({ engineApi }) => {
        engineApi.clean().catch(() => {});
      });
      router.push("/terminal");
      return;
    }
  }, [router, config]);

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);
}

// ─── Shortcut Display Helper ────────────────────────────────────
export const SHORTCUTS = {
  navigation: [
    { keys: "Ctrl+1-9", description: "Navigate to page by index" },
    { keys: "Alt+P", description: "Packages" },
    { keys: "Alt+Q", description: "Quality" },
    { keys: "Alt+T", description: "Testing" },
    { keys: "Alt+L", description: "Localization" },
    { keys: "Alt+M", description: "Monitoring" },
    { keys: "Alt+S", description: "Settings" },
    { keys: "Ctrl+K", description: "Focus command palette / search" },
    { keys: "Ctrl+\`", description: "Open Terminal" },
    { keys: "Ctrl+B", description: "Toggle Sidebar" },
  ],
  actions: [
    { keys: "Ctrl+Shift+B", description: "Build All → Terminal" },
    { keys: "Ctrl+Shift+D", description: "Start Dev Servers → Terminal" },
    { keys: "Ctrl+Shift+R", description: "Run Migrations → Terminal" },
    { keys: "Ctrl+Shift+P", description: "Run Doctor → Terminal" },
    { keys: "Ctrl+Shift+L", description: "Lint + Fix → Terminal" },
    { keys: "Ctrl+Shift+F", description: "Format → Terminal" },
    { keys: "Ctrl+Shift+I", description: "Install Dependencies → Terminal" },
    { keys: "Ctrl+Shift+C", description: "Full Check → Terminal" },
    { keys: "Ctrl+Shift+T", description: "Run Tests → Terminal" },
    { keys: "Ctrl+Shift+S", description: "Seed Database → Terminal" },
    { keys: "Ctrl+Shift+K", description: "Clean Project → Terminal" },
  ],
  terminal: [
    { keys: "Ctrl+T", description: "New terminal tab" },
    { keys: "Ctrl+W", description: "Close terminal tab" },
  ],
  system: [
    { keys: "Escape", description: "Close modals / dialogs" },
  ],
};

// Flat list for backward compatibility
export const SHORTCUTS_FLAT = [
  ...SHORTCUTS.navigation,
  ...SHORTCUTS.actions,
  ...SHORTCUTS.terminal,
  ...SHORTCUTS.system,
];
