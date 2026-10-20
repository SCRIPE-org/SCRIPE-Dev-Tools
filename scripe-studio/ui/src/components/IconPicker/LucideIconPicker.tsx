"use client";

import { useState, useMemo } from "react";
import * as Icons from "lucide-react";
import { Search, Check, Filter } from "lucide-react";
import { cn } from "@/lib/utils";

export interface LucideIconPickerProps {
  selectedIcon: string;
  onSelectIcon: (iconName: string) => void;
  accentColor?: string;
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
}: LucideIconPickerProps) {
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState("all");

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

  return (
    <div className="space-y-3 rounded-xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-base))] p-3.5">
      {/* ── Search & Selected Preview ─────────────────────────────── */}
      <div className="flex items-center gap-3">
        {/* Live Icon Preview Tile */}
        <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] shrink-0">
          <div className={cn("p-1.5 rounded-md bg-violet-500/10", accentColor)}>
            {renderIconComponent(selectedIcon || "Box", "w-5 h-5")}
          </div>
          <div>
            <div className="text-[10px] text-[rgb(var(--text-muted))] uppercase tracking-wider font-semibold">
              Selected Icon
            </div>
            <div className="text-xs font-mono font-bold text-[rgb(var(--text-primary))]">
              {selectedIcon || "Box"}
            </div>
          </div>
        </div>

        {/* Search Bar */}
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-[rgb(var(--text-muted))] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search icons (e.g., CreditCard, Users, Shield, Tag)..."
            className="w-full pl-8 pr-3 py-2 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] outline-none focus:border-violet-500 transition-colors"
          />
        </div>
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
              "px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer",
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
      <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2 max-h-48 overflow-y-auto p-1 rounded-lg bg-black/15 border border-[rgb(var(--border-subtle))]">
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
                onClick={() => onSelectIcon(iconName)}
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
                <span className="text-[10px] font-mono truncate w-full group-hover:text-violet-300">
                  {iconName}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
