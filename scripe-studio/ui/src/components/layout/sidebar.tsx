"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  Blocks,
  Database,
  Play,
  ShieldCheck,
  Container,
  KeyRound,
  Activity,
  Package,
  FolderTree,
  Terminal,
  ChevronLeft,
  ChevronDown,
  Wand2,
  FlaskConical,
  Languages,
  Settings,
  Building2,
  BookOpen,
  Palette,
  Workflow,
  Layers,
} from "lucide-react";
import Image from "next/image";

interface NavItem {
  href: string;
  label: string;
  icon: React.ElementType;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const navGroups: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { href: "/", label: "Dashboard", icon: LayoutDashboard },
      { href: "/modules", label: "Modules", icon: Blocks },
      { href: "/explorer", label: "Explorer", icon: FolderTree },
    ],
  },
  {
    label: "Development",
    items: [
      { href: "/devserver", label: "Dev Server", icon: Play },
      { href: "/generators", label: "Generators", icon: Wand2 },
      { href: "/terminal", label: "Terminal", icon: Terminal },
    ],
  },
  {
    label: "Infrastructure",
    items: [
      { href: "/database", label: "Database", icon: Database },
      { href: "/catalog", label: "Catalog Sync", icon: Layers },
      { href: "/docker", label: "Docker", icon: Container },
      { href: "/environment", label: "Environment", icon: KeyRound },
      { href: "/crypto", label: "Cryptography", icon: ShieldCheck },
      { href: "/packages", label: "Packages", icon: Package },
      { href: "/astraflow", label: "AstraFlow", icon: Workflow },
    ],
  },
  {
    label: "Quality & Ops",
    items: [
      { href: "/quality", label: "Quality", icon: ShieldCheck },
      { href: "/architecture", label: "Architecture", icon: Building2 },
      { href: "/testing", label: "Testing", icon: FlaskConical },
      { href: "/localization", label: "Localization", icon: Languages },
      { href: "/monitoring", label: "Monitoring", icon: Activity },
      { href: "/documentation", label: "Documentation", icon: BookOpen },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/themes", label: "Theme Lab (20)", icon: Palette },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

export function Sidebar() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Sync sidebar width to CSS variable
  useEffect(() => {
    document.documentElement.style.setProperty(
      "--sidebar-current-width",
      collapsed ? "68px" : "260px"
    );
  }, [collapsed]);

  const toggleGroup = (label: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [label]: !prev[label] }));
  };

  return (
    <motion.aside
      className={cn(
        "fixed left-0 top-0 bottom-0 z-40 flex flex-col",
        "bg-[rgb(var(--bg-surface))] border-r border-[rgb(var(--border-subtle))]",
        "transition-all duration-300"
      )}
      animate={{ width: collapsed ? 68 : 260 }}
    >
      {/* Logo */}
      <div className="flex items-center gap-3 px-4 h-14 border-b border-[rgb(var(--border-subtle))]">
        <div className="relative flex items-center justify-center w-9 h-9 rounded-lg overflow-hidden shrink-0">
          <Image
            src="/brand/app-logo.svg"
            alt="SCRIPE Logo"
            fill
            className="object-contain"
            priority
          />
        </div>
        <AnimatePresence>
          {!collapsed && (
            <motion.div
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              className="flex flex-col"
            >
              <span className="text-sm font-bold tracking-tight text-[rgb(var(--text-primary))]">
                SCRIPE
              </span>
              <span className="text-[10px] font-medium text-[rgb(var(--accent-blue))] uppercase tracking-widest">
                Studio
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Navigation */}
      <nav className="flex-1 py-2 px-2 overflow-y-auto scrollbar-thin">
        {navGroups.map((group) => {
          const isGroupCollapsed = collapsedGroups[group.label];
          const hasActiveItem = group.items.some(
            (item) => pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href))
          );

          return (
            <div key={group.label} className="mb-1">
              {/* Group Header */}
              {!collapsed && (
                <button
                  onClick={() => toggleGroup(group.label)}
                  className={cn(
                    "flex items-center justify-between w-full px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider rounded-md",
                    "transition-colors duration-150",
                    hasActiveItem
                      ? "text-blue-400/80"
                      : "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
                  )}
                >
                  <span>{group.label}</span>
                  <motion.div
                    animate={{ rotate: isGroupCollapsed ? -90 : 0 }}
                    transition={{ duration: 0.15 }}
                  >
                    <ChevronDown className="w-3 h-3" />
                  </motion.div>
                </button>
              )}

              {/* Group Items */}
              <AnimatePresence initial={false}>
                {(!isGroupCollapsed || collapsed) && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-0.5">
                      {group.items.map((item) => {
                        const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
                        const Icon = item.icon;

                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            className={cn(
                              "flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium",
                              "transition-all duration-200 group relative",
                              isActive
                                ? "bg-gradient-to-r from-blue-500/10 to-cyan-500/10 text-blue-400 border border-blue-500/20"
                                : "text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-surface-hover))]"
                            )}
                          >
                            <Icon
                              className={cn(
                                "w-[18px] h-[18px] shrink-0 transition-colors",
                                isActive ? "text-blue-400" : "text-[rgb(var(--text-muted))] group-hover:text-[rgb(var(--text-secondary))]"
                              )}
                            />
                            <AnimatePresence>
                              {!collapsed && (
                                <motion.span
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  exit={{ opacity: 0 }}
                                >
                                  {item.label}
                                </motion.span>
                              )}
                            </AnimatePresence>

                            {/* Active indicator bar */}
                            {isActive && (
                              <motion.div
                                layoutId="sidebar-indicator"
                                className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-6 rounded-r-full bg-blue-400"
                                transition={{ type: "spring", stiffness: 350, damping: 30 }}
                              />
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </nav>

      {/* Collapse Toggle */}
      <div className="px-2 py-3 border-t border-[rgb(var(--border-subtle))]">
        <button
          onClick={() => setCollapsed(!collapsed)}
          data-sidebar-toggle
          className={cn(
            "flex items-center justify-center w-full py-2 rounded-lg",
            "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]",
            "hover:bg-[rgb(var(--bg-surface-hover))] transition-all"
          )}
        >
          <motion.div animate={{ rotate: collapsed ? 180 : 0 }}>
            <ChevronLeft className="w-4 h-4" />
          </motion.div>
        </button>
      </div>
    </motion.aside>
  );
}
