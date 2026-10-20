"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import * as Icons from "lucide-react";
import { Search, Check, ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface LucideIconPickerProps {
  selectedIcon: string;
  onSelectIcon: (iconName: string) => void;
  accentColor?: string;
  /** "popover" (default) renders a compact single-line trigger button that opens a floating picker; "inline" renders expanded */
  mode?: "popover" | "inline";
}

interface CategoryDefinition {
  id: string;
  label: string;
  icons: string[];
}

const CATEGORIES: CategoryDefinition[] = [
  {
    id: "all",
    label: "All Icons",
    icons: [],
  },
  {
    id: "finance",
    label: "Finance & Billing",
    icons: [
      "CreditCard",
      "DollarSign",
      "Wallet",
      "Banknote",
      "Coins",
      "Receipt",
      "PiggyBank",
      "Percent",
      "Landmark",
      "TrendingUp",
      "TrendingDown",
      "Scale",
      "Calculator",
    ],
  },
  {
    id: "commerce",
    label: "Commerce & Products",
    icons: [
      "ShoppingCart",
      "ShoppingBag",
      "Store",
      "Package",
      "PackageCheck",
      "Tag",
      "Tags",
      "Barcode",
      "Gift",
      "Truck",
      "Box",
      "Boxes",
      "Warehouse",
    ],
  },
  {
    id: "files",
    label: "Files & Documents",
    icons: [
      "FileText",
      "Files",
      "FileCode",
      "FileCheck",
      "FilePlus",
      "Folder",
      "FolderTree",
      "FolderArchive",
      "ClipboardList",
      "Archive",
      "BookOpen",
      "ScrollText",
      "Paperclip",
    ],
  },
  {
    id: "system",
    label: "System & Infrastructure",
    icons: [
      "Cpu",
      "Server",
      "Database",
      "HardDrive",
      "Terminal",
      "Settings",
      "Sliders",
      "Wrench",
      "Workflow",
      "Activity",
      "Network",
      "Zap",
      "Binary",
      "Layers",
      "Blocks",
    ],
  },
  {
    id: "security",
    label: "Security & Governance",
    icons: [
      "Shield",
      "ShieldCheck",
      "ShieldAlert",
      "Lock",
      "Unlock",
      "Key",
      "Fingerprint",
      "Eye",
      "EyeOff",
      "FileKey",
      "UserCheck",
      "CheckCircle",
      "AlertTriangle",
    ],
  },
  {
    id: "people",
    label: "Users & Teams",
    icons: [
      "Users",
      "User",
      "UserPlus",
      "UserCheck",
      "Contact",
      "Briefcase",
      "Building2",
      "Award",
      "Crown",
      "HeartHandshake",
      "Smile",
      "BadgeCheck",
    ],
  },
  {
    id: "analytics",
    label: "Analytics & Telemetry",
    icons: [
      "BarChart3",
      "LineChart",
      "PieChart",
      "Gauge",
      "Activity",
      "Clock",
      "Calendar",
      "CalendarDays",
      "Compass",
      "Flame",
      "Sparkles",
      "Radar",
    ],
  },
  {
    id: "communication",
    label: "Comms & Outreach",
    icons: [
      "Mail",
      "MessageSquare",
      "Send",
      "Bell",
      "Phone",
      "Radio",
      "Megaphone",
      "Share2",
      "Inbox",
      "AtSign",
      "Globe",
      "Headphones",
      "LifeBuoy",
    ],
  },
];

// Flat list of all unique icons across categories
const ALL_CATALOG_ICONS = Array.from(
  new Set(CATEGORIES.filter((c) => c.id !== "all").flatMap((c) => c.icons))
);

export function LucideIconPicker({
  selectedIcon,
  onSelectIcon,
  accentColor = "text-violet-400",
  mode = "popover",
}: LucideIconPickerProps) {
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState("all");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || mode !== "popover") return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open, mode]);

  const filteredIcons = useMemo(() => {
    let baseList =
      activeCategory === "all"
        ? ALL_CATALOG_ICONS
        : CATEGORIES.find((c) => c.id === activeCategory)?.icons || ALL_CATALOG_ICONS;

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      baseList = ALL_CATALOG_ICONS.filter((iconName) =>
        iconName.toLowerCase().includes(q)
      );
    }

    return baseList;
  }, [search, activeCategory]);

  const renderIconComponent = (iconName: string, className?: string) => {
    const IconComp = (Icons as unknown as Record<string, React.ElementType>)[iconName];
    if (!IconComp) {
      return <Icons.Box className={className || "w-4 h-4"} />;
    }
    return <IconComp className={className || "w-4 h-4"} />;
  };

  const pickerPanel = (
    <div className="space-y-3 rounded-xl border border-violet-500/30 bg-[rgb(var(--surface-base))] p-3.5 shadow-2xl">
      {/* ── Search & Selected Preview ─────────────────────────────── */}
      <div className="flex items-center gap-2.5">
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] shrink-0">
          <div className={cn("p-1 rounded-md bg-violet-500/10", accentColor)}>
            {renderIconComponent(selectedIcon || "Box", "w-4 h-4")}
          </div>
          <div className="text-xs font-mono font-bold text-[rgb(var(--text-primary))]">
            {selectedIcon || "Box"}
          </div>
        </div>

        {/* Search Bar */}
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-[rgb(var(--text-muted))] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search 95+ Lucide icons..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] outline-none focus:border-violet-500 transition-colors"
          />
        </div>

        {mode === "popover" && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1.5 rounded-lg text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--surface-elevated))] cursor-pointer"
            title="Close icon picker"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* ── Category Tabs ─────────────────────────────────────────── */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1 text-xs">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => {
              setActiveCategory(cat.id);
              setSearch("");
            }}
            className={cn(
              "px-2 py-1 rounded-md text-[10px] font-medium whitespace-nowrap transition-colors cursor-pointer",
              activeCategory === cat.id && !search.trim()
                ? "bg-violet-500 text-white shadow-sm"
                : "bg-[rgb(var(--surface-elevated))] text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--surface-hover))]"
            )}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* ── Icon Grid ─────────────────────────────────────────────── */}
      <div className="grid grid-cols-5 sm:grid-cols-6 gap-1.5 max-h-52 overflow-y-auto p-1.5 rounded-lg bg-black/20 border border-[rgb(var(--border-subtle))]">
        {filteredIcons.length === 0 ? (
          <div className="col-span-full py-6 text-center text-xs text-[rgb(var(--text-muted))]">
            No matching icons found for &quot;{search}&quot;
          </div>
        ) : (
          filteredIcons.map((iconName) => {
            const isSelected = selectedIcon === iconName;
            return (
              <button
                key={iconName}
                type="button"
                onClick={() => {
                  onSelectIcon(iconName);
                  if (mode === "popover") setOpen(false);
                }}
                title={iconName}
                className={cn(
                  "flex flex-col items-center justify-center p-2 rounded-lg border text-center transition-all cursor-pointer group",
                  isSelected
                    ? "bg-violet-500/20 border-violet-500/50 text-violet-300 ring-1 ring-violet-500/50"
                    : "bg-[rgb(var(--surface-base))] border-transparent hover:border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-elevated))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))]"
                )}
              >
                <div className="relative">
                  {renderIconComponent(iconName, "w-4 h-4 mb-1")}
                  {isSelected && (
                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-violet-500 flex items-center justify-center text-white">
                      <Check className="w-1.5 h-1.5" />
                    </span>
                  )}
                </div>
                <span className="text-[9px] font-mono truncate w-full group-hover:text-violet-300">
                  {iconName}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  if (mode === "inline") {
    return pickerPanel;
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border text-xs transition-all cursor-pointer",
          open
            ? "border-violet-500 ring-1 ring-violet-500/30"
            : "border-[rgb(var(--border-subtle))] hover:border-violet-500/40"
        )}
      >
        <span className="flex items-center gap-2 min-w-0">
          <span className={cn("p-1 rounded bg-violet-500/15 shrink-0", accentColor)}>
            {renderIconComponent(selectedIcon || "Box", "w-3.5 h-3.5")}
          </span>
          <span className="font-mono font-semibold text-[rgb(var(--text-primary))] truncate">
            {selectedIcon || "Box"}
          </span>
        </span>
        <span className="flex items-center gap-1 text-[10px] text-[rgb(var(--text-muted))] shrink-0">
          Icon <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", open && "rotate-180")} />
        </span>
      </button>

      {open && (
        <div className="absolute z-50 mt-1.5 right-0 sm:left-0 w-[320px] sm:w-[440px]">
          {pickerPanel}
        </div>
      )}
    </div>
  );
}
