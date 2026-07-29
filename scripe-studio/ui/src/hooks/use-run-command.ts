"use client";

// ─── useRunCommand Hook ──────────────────────────────────────────
// Shared hook for any page that needs to fire a CLI command and
// show its output in the Terminal page.
// FIX(BUG-1): After firing a command, navigates to /terminal so
// the terminal auto-creates a tab and streams the output.

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

/**
 * Returns a function that:
 * 1. Calls the engine API method (which returns { id })
 * 2. Shows a toast with the action name
 * 3. Navigates to /terminal where WebSocket auto-creates a tab
 */
export function useRunCommand() {
  const router = useRouter();

  const run = useCallback(async (
    fn: () => Promise<{ id: string }>,
    label: string,
    options?: { navigate?: boolean }
  ) => {
    const shouldNavigate = options?.navigate ?? true;
    try {
      const result = await fn();
      toast.success(`${label} started`, {
        description: shouldNavigate ? "Opening terminal..." : undefined,
      });
      if (shouldNavigate) {
        router.push("/terminal");
      }
      return result;
    } catch (err: any) {
      toast.error(`Failed: ${err.message}`);
      return null;
    }
  }, [router]);

  return { run };
}
