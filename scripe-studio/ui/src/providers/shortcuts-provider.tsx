"use client";

import { useShortcuts } from "@/hooks/use-shortcuts";

// Wrapper component that activates global shortcuts in the app layout
export function ShortcutsProvider({ children }: { children: React.ReactNode }) {
  useShortcuts();
  return <>{children}</>;
}
