"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Palette,
  Terminal,
  Check,
  Copy,
  Sparkles,
  Shield,
  Layers,
  Flame,
  Zap,
  Award,
  Compass,
  Code,
  Eye,
  CheckCircle2,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import { engineApi } from "@/lib/engine-client";
import { useRunCommand } from "@/hooks/use-run-command";
import { cn } from "@/lib/utils";

export interface StudioThemeMeta {
  id: string;
  directionNumber: number;
  name: string;
  category: "flagship" | "enterprise" | "cyber" | "sports" | "minimal";
  tagline: string;
  philosophy: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  bgDark: string;
  borderColor: string;
  asciiLogo: string[];
  glyphs: {
    bullet: string;
    diamond: string;
    success: string;
    warning: string;
    error: string;
    fill: string;
    empty: string;
  };
  box: {
    topLeft: string;
    topRight: string;
    bottomLeft: string;
    bottomRight: string;
    horizontal: string;
    vertical: string;
  };
}

export const STUDIO_THEMES: StudioThemeMeta[] = [
  {
    id: "tri-material",
    directionNumber: 8,
    name: "SCRIPE Tri-Material Relay Monolith",
    category: "flagship",
    tagline: "Authentic Master Brand Signal • Quadrant Masonry Blocks",
    philosophy: "Directly grounded in SCRIPE app-logo.svg. Signal Lime, Mineral Silver, Graphite Slate.",
    primaryColor: "#C6FF00",
    secondaryColor: "#D7D8D6",
    accentColor: "#3F4347",
    bgDark: "#050506",
    borderColor: "#3F4347",
    asciiLogo: [
      "  ███████╗ ██████╗██████╗ ██╗██████╗ ███████╗",
      "  ██╔════╝██╔════╝██╔══██╗██║██╔══██╗██╔════╝",
      "  ███████╗██║     ██████╔╝██║██████╔╝█████╗  ",
      "  ╚════██║██║     ██╔══██╗██║██╔═══╝ ██╔══╝  ",
      "  ███████║╚██████╗██║  ██║██║██║     ███████╗",
    ],
    glyphs: { bullet: "◆", diamond: "◈", success: "✔", warning: "▲", error: "✗", fill: "█", empty: "░" },
    box: { topLeft: "▛▀", topRight: "▀▜", bottomLeft: "▙▄", bottomRight: "▄▟", horizontal: "━", vertical: "▌" },
  },
  {
    id: "titanium-cyber",
    directionNumber: 1,
    name: "Titanium Cyber-Enterprise",
    category: "enterprise",
    tagline: "High-contrast Tier-1 Datacenter • Laser Cyan & Titanium",
    philosophy: "Precision engineering, sharp chamfers, and high-frequency cloud operations.",
    primaryColor: "#00F0FF",
    secondaryColor: "#71717A",
    accentColor: "#FFFFFF",
    bgDark: "#0A0A0C",
    borderColor: "#27272A",
    asciiLogo: [
      "  ███████╗ ██████╗██████╗ ██╗██████╗ ███████╗",
      "  ██╔════╝██╔════╝██╔══██╗██║██╔══██╗██╔════╝",
      "  ███████╗██║     ██████╔╝██║██████╔╝█████╗  ",
      "  ╚════██║██║     ██╔══██╗██║██╔═══╝ ██╔══╝  ",
      "  ███████║╚██████╗██║  ██║██║██║     ███████╗",
    ],
    glyphs: { bullet: "■", diamond: "◆", success: "✓", warning: "⚠", error: "✗", fill: "█", empty: "░" },
    box: { topLeft: "┌", topRight: "┐", bottomLeft: "└", bottomRight: "┘", horizontal: "─", vertical: "│" },
  },
  {
    id: "hyper-neon",
    directionNumber: 2,
    name: "Hyper-Monolith Neon Synth",
    category: "cyber",
    tagline: "Overdriven Cyberpunk Synthwave • Magenta, Violet & Cyan",
    philosophy: "Sub-millisecond reaction, radical contrast, and vibrant terminal electricity.",
    primaryColor: "#FF007F",
    secondaryColor: "#8B5CF6",
    accentColor: "#00F0FF",
    bgDark: "#0D0221",
    borderColor: "#A855F7",
    asciiLogo: [
      "  ▄███████▄  ▄████████    ▄████████  ▄█   ▄███████▄    ▄████████ ",
      "  ███    ███ ███    ███   ███    ███ ███  ███    ███   ███    ███ ",
      "  ███    █▀  ███    █▀    ███    ███ ███▌ ███    ███   ███    █▀  ",
      "  ▄███▄▄▄    ███         ▄███▄▄▄▄██▀ ███▌ ███    ███  ▄███▄▄▄     ",
      " ▀▀███    █  ███    █▄   ███  ▀██▄   ███  ███    ███  ███    █▄   ",
      "   █████████ ▀████████▀   ███   ▀██▄ █▀   ████████▀   ████████▀   ",
    ],
    glyphs: { bullet: "▶", diamond: "❖", success: "⚡", warning: "▲", error: "✖", fill: "▰", empty: "▱" },
    box: { topLeft: "╔", topRight: "╗", bottomLeft: "╚", bottomRight: "╝", horizontal: "═", vertical: "║" },
  },
  {
    id: "sovereign-emerald",
    directionNumber: 3,
    name: "Sovereign Glass & Emerald",
    category: "enterprise",
    tagline: "Executive Rounded Cards • Deep Emerald & Forest Mist",
    philosophy: "Calm, authoritative, institutional durability. Stripe and Supabase elegance.",
    primaryColor: "#10B981",
    secondaryColor: "#059669",
    accentColor: "#6EE7B7",
    bgDark: "#04150F",
    borderColor: "#065F46",
    asciiLogo: [
      "  ╭──────╮ ╭──────╮ ╭──────╮ ╭─╮ ╭──────╮ ╭──────╮",
      "  │ ╭────╯ │ ╭────╯ │ ╭──╮ │ │ │ │ ╭──╮ │ │ ╭────╯",
      "  │ ╰────╮ │ │      │ ╰──╯ │ │ │ │ ╰──╯ │ │ ╰────╮",
      "  ╰────╮ │ │ │      │ ╭─╮ ╭╯ │ │ │ ╭────╯ │ ╭────╯",
      "  ╰────╯ │ ╰──────╯ ╰─╯ ╰─╯  ╰─╯ ╰─╯      ╰──────╯",
    ],
    glyphs: { bullet: "•", diamond: "◆", success: "✔", warning: "⚠", error: "✘", fill: "█", empty: "─" },
    box: { topLeft: "╭", topRight: "╮", bottomLeft: "╰", bottomRight: "╯", horizontal: "─", vertical: "│" },
  },
  {
    id: "nordic-minimal",
    directionNumber: 4,
    name: "Nordic Minimalist Brutalism",
    category: "minimal",
    tagline: "Stark Monochrome • Heavy Carbon & Signal Orange",
    philosophy: "Zero ornamentation. Pure typographical hierarchy and purposeful density.",
    primaryColor: "#FFFFFF",
    secondaryColor: "#71717A",
    accentColor: "#FF5722",
    bgDark: "#000000",
    borderColor: "#27272A",
    asciiLogo: [
      "  [S] [C] [R] [I] [P] [E]",
    ],
    glyphs: { bullet: "—", diamond: "■", success: "[OK]", warning: "[!]", error: "[X]", fill: "#", empty: "." },
    box: { topLeft: "+", topRight: "+", bottomLeft: "+", bottomRight: "+", horizontal: "-", vertical: "|" },
  },
  {
    id: "apollo-gold",
    directionNumber: 5,
    name: "Apollo Obsidian & Molten Gold",
    category: "enterprise",
    tagline: "Celestial Enterprise • Molten Gold & Deep Obsidian",
    philosophy: "Warm amber luminescence, prestige financial sovereignty, and illuminated cards.",
    primaryColor: "#F59E0B",
    secondaryColor: "#D97706",
    accentColor: "#FDE68A",
    bgDark: "#0C0A05",
    borderColor: "#78350F",
    asciiLogo: [
      "   ______   ______ _____  _____ _____  ______ ",
      "  / ___) \\ / / ___|  __ \\|_   _|  __ \\|  ____|",
      " | (___ \\ V / |   | |__) | | | | |__) | |__   ",
      "  \\___ \\ > <| |   |  _  /  | | |  ___/|  __|  ",
      "  ____) / . \\ |___| | \\ \\ _| |_| |    | |____ ",
      " |_____/_/ \\_\\____|_|  \\_\\_____|_|    |______|",
    ],
    glyphs: { bullet: "◈", diamond: "◈", success: "✔", warning: "▲", error: "✖", fill: "█", empty: "░" },
    box: { topLeft: "◈", topRight: "◈", bottomLeft: "◈", bottomRight: "◈", horizontal: "─", vertical: "│" },
  },
  {
    id: "relay-hex",
    directionNumber: 6,
    name: "Quantum Relay Hex",
    category: "cyber",
    tagline: "Honeycomb Lattice • Signal Lime & Laser Cyan",
    philosophy: "Cellular routing, chamfered joints, and modular sports topology.",
    primaryColor: "#C6FF00",
    secondaryColor: "#06B6D4",
    accentColor: "#A3E635",
    bgDark: "#060A0C",
    borderColor: "#164E63",
    asciiLogo: [
      "  ⬡ ⬢ ⬡  S C R I P E  ⬡ ⬢ ⬡",
      "  RELAY TOPOLOGY CONTROL ENGINE",
    ],
    glyphs: { bullet: "⬡", diamond: "⬢", success: "⬢", warning: "▲", error: "✖", fill: "⬢", empty: "⬡" },
    box: { topLeft: "╱", topRight: "╲", bottomLeft: "╲", bottomRight: "╱", horizontal: "─", vertical: "│" },
  },
  {
    id: "auth-nebula",
    directionNumber: 7,
    name: "Auth Nebula & Starlight Vault",
    category: "cyber",
    tagline: "PBAC Cryptographic Security • Auth Iris & Nebula Violet",
    philosophy: "Starlight security anchors, policy-based access gating, and encrypted sessions.",
    primaryColor: "#8B5CF6",
    secondaryColor: "#C6FF00",
    accentColor: "#C4B5FD",
    bgDark: "#0B0716",
    borderColor: "#4C1D95",
    asciiLogo: [
      "  ✦ ✦ ✦  S C R I P E  ✦ ✦ ✦",
      "  CRYPTOGRAPHIC AUTH & PBAC VAULT",
    ],
    glyphs: { bullet: "✦", diamond: "✧", success: "✦", warning: "⚠", error: "✗", fill: "▓", empty: "░" },
    box: { topLeft: "✦", topRight: "✦", bottomLeft: "✦", bottomRight: "✦", horizontal: "━", vertical: "┃" },
  },
  {
    id: "operational-zen",
    directionNumber: 9,
    name: "Operational Zen & Harmony",
    category: "sports",
    tagline: "Zero Conflict Scheduling • Operational Emerald & Bamboo",
    philosophy: "Japanese craftsmanship, Enso balance mark, and frictionless facility scheduling.",
    primaryColor: "#61D49A",
    secondaryColor: "#10B981",
    accentColor: "#A7F3D0",
    bgDark: "#03120A",
    borderColor: "#064E3B",
    asciiLogo: [
      "  〇  S C R I P E  〇",
      "  HARMONIC RESOURCE SCHEDULING",
    ],
    glyphs: { bullet: "〇", diamond: "〚✔〛", success: "✔", warning: "▲", error: "✗", fill: "■", empty: "□" },
    box: { topLeft: "⛩", topRight: "⛩", bottomLeft: "⎿", bottomRight: "⏌", horizontal: "―", vertical: "┆" },
  },
  {
    id: "sentry-radar",
    directionNumber: 10,
    name: "Sentry Threat Radar",
    category: "sports",
    tagline: "Tactical CRT Avionics • Signal Rose & Dual CRT Horizon",
    philosophy: "Live radar sweep, tachometer telemetry, and instant fault detection.",
    primaryColor: "#FF6B6B",
    secondaryColor: "#00F0FF",
    accentColor: "#C6FF00",
    bgDark: "#110406",
    borderColor: "#881337",
    asciiLogo: [
      "  ▲ SENTRY RADAR // THREAT TELEMETRY ▲",
    ],
    glyphs: { bullet: "▲", diamond: "⊙", success: "▲", warning: "⚠", error: "✖", fill: "█", empty: " " },
    box: { topLeft: "╔", topRight: "╗", bottomLeft: "╚", bottomRight: "╝", horizontal: "═", vertical: "║" },
  },
  {
    id: "carbon-monolith",
    directionNumber: 11,
    name: "Carbon Monolith & Kinetic Lime",
    category: "sports",
    tagline: "Formula 1 Carbon Weave & Razor Lime Telemetry",
    philosophy: "High-downforce aero chassis, precision apex tracking, and instant feedback loops.",
    primaryColor: "#C6FF00",
    secondaryColor: "#71717A",
    accentColor: "#00F0FF",
    bgDark: "#08090A",
    borderColor: "#27272A",
    asciiLogo: ["  CARBON MONOLITH // FORMULA 1 KINETIC LIME"],
    glyphs: { bullet: "▶", diamond: "◆", success: "✔", warning: "▲", error: "✖", fill: "█", empty: "░" },
    box: { topLeft: "◸", topRight: "◹", bottomLeft: "◺", bottomRight: "◿", horizontal: "─", vertical: "│" },
  },
  {
    id: "tactical-pitch",
    directionNumber: 12,
    name: "Tactical Pitch & Floodlights",
    category: "sports",
    tagline: "Stadium Pitch Turf, Line Chalk & Laser Cyan",
    philosophy: "The tactical board for football intelligence, drills, and pitch builder simulations.",
    primaryColor: "#22C55E",
    secondaryColor: "#00F0FF",
    accentColor: "#F8FAFC",
    bgDark: "#051A0E",
    borderColor: "#14532D",
    asciiLogo: ["  TACTICAL PITCH // FOOTBALL INTELLIGENCE BOARD"],
    glyphs: { bullet: "⚽", diamond: "◈", success: "✔", warning: "▲", error: "✗", fill: "█", empty: "░" },
    box: { topLeft: "╔", topRight: "╗", bottomLeft: "╚", bottomRight: "╝", horizontal: "═", vertical: "║" },
  },
  {
    id: "sovereign-ledger",
    directionNumber: 13,
    name: "Sovereign Central Ledger",
    category: "enterprise",
    tagline: "Swiss Banknote Guilloche • Sapphire & Intaglio Gold",
    philosophy: "Institutional financial auditing, multi-currency ledger, and immutable accounting.",
    primaryColor: "#D97706",
    secondaryColor: "#3B82F6",
    accentColor: "#FDE68A",
    bgDark: "#060A12",
    borderColor: "#1E3A8A",
    asciiLogo: ["  SOVEREIGN LEDGER // SWISS INTAGLIO GOLD"],
    glyphs: { bullet: "§", diamond: "❖", success: "✔", warning: "⚠", error: "✗", fill: "█", empty: "─" },
    box: { topLeft: "┏", topRight: "┓", bottomLeft: "┗", bottomRight: "┛", horizontal: "━", vertical: "┃" },
  },
  {
    id: "glacial-aurora",
    directionNumber: 14,
    name: "Glacial Aurora & Sub-Zero Teal",
    category: "minimal",
    tagline: "Arctic Polar Frost & Sub-Zero Teal Luminescence",
    philosophy: "Zero thermal throttling, crystalline clarity, and cool fluid motion.",
    primaryColor: "#38BDF8",
    secondaryColor: "#2DD4BF",
    accentColor: "#F0F9FF",
    bgDark: "#030C14",
    borderColor: "#075985",
    asciiLogo: ["  GLACIAL AURORA // SUB-ZERO TEAL ARCTIC"],
    glyphs: { bullet: "❄", diamond: "◇", success: "❄", warning: "▲", error: "✖", fill: "█", empty: "░" },
    box: { topLeft: "╭", topRight: "╮", bottomLeft: "╰", bottomRight: "╯", horizontal: "─", vertical: "│" },
  },
  {
    id: "solar-plasma",
    directionNumber: 15,
    name: "Tokamak Solar Plasma",
    category: "cyber",
    tagline: "Fusion Reactor Cadmium Orange & Flare Yellow",
    philosophy: "100-million-degree magnetic containment, incandescent power, and raw energy.",
    primaryColor: "#F97316",
    secondaryColor: "#FDE047",
    accentColor: "#FFFFFF",
    bgDark: "#140702",
    borderColor: "#7C2D12",
    asciiLogo: ["  TOKAMAK SOLAR PLASMA // MAGNETIC CONFINEMENT"],
    glyphs: { bullet: "✹", diamond: "✦", success: "⚡", warning: "▲", error: "✖", fill: "█", empty: "░" },
    box: { topLeft: "⚛", topRight: "⚛", bottomLeft: "⚛", bottomRight: "⚛", horizontal: "━", vertical: "┃" },
  },
  {
    id: "blueprint-architect",
    directionNumber: 16,
    name: "C4 Blueprint Architect",
    category: "enterprise",
    tagline: "C4 Clean Architecture Cyanotype & Precision Cyan",
    philosophy: "Structural drafting, project boundary strictness, and architectural integrity.",
    primaryColor: "#60A5FA",
    secondaryColor: "#1E3A8A",
    accentColor: "#BFDBFE",
    bgDark: "#081120",
    borderColor: "#1D4ED8",
    asciiLogo: ["  C4 BLUEPRINT ARCHITECT // SYSTEM TOPOLOGY"],
    glyphs: { bullet: "┼", diamond: "⊞", success: "✔", warning: "▲", error: "✗", fill: "█", empty: "░" },
    box: { topLeft: "┌", topRight: "┐", bottomLeft: "└", bottomRight: "┘", horizontal: "─", vertical: "│" },
  },
  {
    id: "cyber-phosphor",
    directionNumber: 17,
    name: "Cyber Phosphor Matrix",
    category: "cyber",
    tagline: "P1 Green Phosphor Terminal & Matrix Cascade",
    philosophy: "Authentic monochrome green-screen terminal nostalgia with zero latency.",
    primaryColor: "#22C55E",
    secondaryColor: "#15803D",
    accentColor: "#86EFAC",
    bgDark: "#020B05",
    borderColor: "#14532D",
    asciiLogo: ["  CYBER PHOSPHOR // P1 GREEN TERMINAL MATRIX"],
    glyphs: { bullet: ">", diamond: "■", success: "[OK]", warning: "[!]", error: "[ERR]", fill: "█", empty: " " },
    box: { topLeft: "+", topRight: "+", bottomLeft: "+", bottomRight: "+", horizontal: "-", vertical: "|" },
  },
  {
    id: "velodrome-aero",
    directionNumber: 18,
    name: "Velodrome Aero & Supersonic Violet",
    category: "sports",
    tagline: "Track Cycling Velocity Cyan & Supersonic Violet",
    philosophy: "Banked wooden tracks, kinetic velocity, and aerodynamic precision.",
    primaryColor: "#00F0FF",
    secondaryColor: "#A855F7",
    accentColor: "#C6FF00",
    bgDark: "#080614",
    borderColor: "#581C87",
    asciiLogo: ["  VELODROME AERO // SUPERSONIC VELOCITY"],
    glyphs: { bullet: "»", diamond: "◆", success: "»", warning: "▲", error: "✖", fill: "█", empty: "░" },
    box: { topLeft: "╭", topRight: "╮", bottomLeft: "╰", bottomRight: "╯", horizontal: "━", vertical: "┃" },
  },
  {
    id: "ironclad-citadel",
    directionNumber: 19,
    name: "Ironclad Citadel & PBAC Vault",
    category: "enterprise",
    tagline: "Cryptographic Vault Dial & Tungsten Slate",
    philosophy: "Defense-in-depth, 5-layer enterprise perimeter, and hardware keys.",
    primaryColor: "#94A3B8",
    secondaryColor: "#F59E0B",
    accentColor: "#E2E8F0",
    bgDark: "#0A0D12",
    borderColor: "#334155",
    asciiLogo: ["  IRONCLAD CITADEL // PBAC CRYPTOGRAPHIC VAULT"],
    glyphs: { bullet: "⊘", diamond: "⊙", success: "✔", warning: "⚠", error: "⊘", fill: "█", empty: "░" },
    box: { topLeft: "⊘", topRight: "⊘", bottomLeft: "⊘", bottomRight: "⊘", horizontal: "═", vertical: "║" },
  },
  {
    id: "championship-laurels",
    directionNumber: 20,
    name: "Championship Laurels & Olympic Gold",
    category: "sports",
    tagline: "Imperial Velvet, Golden Laurels & Podium Glory",
    philosophy: "Gold medalist triumph, royal sports excellence, and perpetual leadership.",
    primaryColor: "#EAB308",
    secondaryColor: "#7E22CE",
    accentColor: "#FEF08A",
    bgDark: "#100618",
    borderColor: "#581C87",
    asciiLogo: ["  CHAMPIONSHIP LAURELS // OLYMPIC GOLD TROPHY"],
    glyphs: { bullet: "⚜", diamond: "🏆", success: "🏆", warning: "▲", error: "✖", fill: "█", empty: "░" },
    box: { topLeft: "⚜", topRight: "⚜", bottomLeft: "⚜", bottomRight: "⚜", horizontal: "─", vertical: "│" },
  },
];

export default function ThemesPage() {
  const [activeThemeId, setActiveThemeId] = useState<string>("tri-material");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [activatingId, setActivatingId] = useState<string | null>(null);

  const selectedTheme =
    STUDIO_THEMES.find((t) => t.id === activeThemeId) || STUDIO_THEMES[0];

  const filteredThemes =
    selectedCategory === "all"
      ? STUDIO_THEMES
      : STUDIO_THEMES.filter((t) => t.category === selectedCategory);

  const handleActivateTheme = async (theme: StudioThemeMeta) => {
    setActivatingId(theme.id);
    try {
      // 1. Persist in CLI engine
      await engineApi.executeCommand("theme", ["set", theme.id]);
      // 2. Persist in Studio preferences
      await engineApi.setPreference("theme", theme.id);

      setActiveThemeId(theme.id);
      toast.success(`Theme switched to Direction ${theme.directionNumber}: ${theme.name}`, {
        description: `Persisted to .scriperc and scripe.config.json`,
      });
    } catch (err: any) {
      toast.error(`Failed to activate theme: ${err.message}`);
    } finally {
      setActivatingId(null);
    }
  };

  const copyCliCommand = (id: string) => {
    navigator.clipboard.writeText(`scripe theme set ${id}`);
    toast.info(`Copied to clipboard: scripe theme set ${id}`);
  };

  return (
    <div className="page-container page-container--lg space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-[rgb(var(--border-subtle))]">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-2xl bg-gradient-to-br from-amber-500/20 to-teal-500/20 border border-amber-500/30">
            <Palette className="w-7 h-7 text-amber-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">
                SCRIPE Theme Lab
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-lime-500/20 text-lime-400 border border-lime-500/30">
                20 Master Directions
              </span>
            </div>
            <p className="text-sm text-[rgb(var(--text-muted))] mt-1">
              Switch between 20 world-class terminal design directions with live interactive previews and instant CLI synchronization.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[rgb(var(--bg-surface))] border border-[rgb(var(--border-subtle))]">
            <span className="text-xs text-[rgb(var(--text-muted))]">Active:</span>
            <span
              className="w-2.5 h-2.5 rounded-full animate-pulse"
              style={{ backgroundColor: selectedTheme.primaryColor }}
            />
            <span className="text-xs font-semibold text-[rgb(var(--text-primary))]">
              {selectedTheme.name}
            </span>
          </div>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: "all", label: "All Themes (20)" },
          { id: "flagship", label: "Flagship Default (1)" },
          { id: "enterprise", label: "Enterprise & Sovereign (5)" },
          { id: "cyber", label: "Cyber & Synth (5)" },
          { id: "sports", label: "Sports & Tactics (5)" },
          { id: "minimal", label: "Brutalist & Minimal (4)" },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setSelectedCategory(tab.id)}
            className={cn(
              "px-3.5 py-1.5 rounded-xl text-xs font-medium transition-all",
              selectedCategory === tab.id
                ? "bg-[rgb(var(--text-primary))] text-[rgb(var(--bg-base))] font-semibold shadow-sm"
                : "bg-[rgb(var(--bg-surface))] text-[rgb(var(--text-secondary))] border border-[rgb(var(--border-subtle))] hover:text-[rgb(var(--text-primary))]"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Theme Spotlight Live Preview Canvas */}
      <div
        className="rounded-3xl border border-[rgb(var(--border-subtle))] p-6 relative overflow-hidden transition-all duration-300 shadow-xl"
        style={{
          background: `radial-gradient(ellipse at top right, ${selectedTheme.primaryColor}15, ${selectedTheme.bgDark} 70%)`,
          borderColor: `${selectedTheme.borderColor}60`,
        }}
      >
        <div className="flex flex-col lg:flex-row gap-6">
          {/* Theme Meta Column */}
          <div className="lg:w-1/3 flex flex-col justify-between space-y-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span
                  className="px-2.5 py-0.5 rounded-lg text-xs font-bold uppercase tracking-wider"
                  style={{
                    backgroundColor: `${selectedTheme.primaryColor}25`,
                    color: selectedTheme.primaryColor,
                    border: `1px solid ${selectedTheme.primaryColor}50`,
                  }}
                >
                  Direction {selectedTheme.directionNumber}
                </span>
                {selectedTheme.id === "tri-material" && (
                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase tracking-wider bg-lime-500/20 text-lime-300 border border-lime-500/40">
                    Flagship Default
                  </span>
                )}
              </div>

              <h2 className="text-xl font-bold text-white tracking-tight">
                {selectedTheme.name}
              </h2>
              <p className="text-xs text-slate-300 font-medium mt-1">
                {selectedTheme.tagline}
              </p>
              <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                {selectedTheme.philosophy}
              </p>

              {/* Color Swatches */}
              <div className="mt-4 pt-4 border-t border-slate-700/50">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2">
                  Palette Matrix
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { label: "Primary", color: selectedTheme.primaryColor },
                    { label: "Secondary", color: selectedTheme.secondaryColor },
                    { label: "Accent", color: selectedTheme.accentColor },
                    { label: "Border", color: selectedTheme.borderColor },
                  ].map((swatch) => (
                    <div
                      key={swatch.label}
                      className="p-2 rounded-xl bg-black/40 border border-white/5 flex flex-col items-center gap-1"
                    >
                      <div
                        className="w-5 h-5 rounded-md shadow-inner"
                        style={{ backgroundColor: swatch.color }}
                      />
                      <span className="text-[9px] text-slate-400 font-medium">
                        {swatch.label}
                      </span>
                      <span className="text-[8px] font-mono text-slate-300">
                        {swatch.color}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-2 pt-2">
              <button
                onClick={() => handleActivateTheme(selectedTheme)}
                disabled={activatingId === selectedTheme.id}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-semibold text-black transition-all transform hover:scale-[1.02] active:scale-[0.98] shadow-lg disabled:opacity-50"
                style={{ backgroundColor: selectedTheme.primaryColor }}
              >
                <Check className="w-4 h-4" />
                {activatingId === selectedTheme.id
                  ? "Activating..."
                  : "Activate Theme Globally"}
              </button>

              <button
                onClick={() => copyCliCommand(selectedTheme.id)}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-2xl text-xs font-medium text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 transition-all"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy CLI: <code className="text-white">scripe theme set {selectedTheme.id}</code>
              </button>
            </div>
          </div>

          {/* Live Simulated Terminal Preview Canvas */}
          <div className="lg:w-2/3 rounded-2xl bg-black/80 border border-white/10 p-4 font-mono text-xs overflow-x-auto shadow-2xl">
            {/* Terminal Top Bar */}
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-white/10 text-slate-400">
              <div className="flex items-center gap-1.5">
                <div className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
                <div className="w-2.5 h-2.5 rounded-full bg-amber-500/80" />
                <div className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
                <span className="ml-2 text-[10px] text-slate-400 font-sans">
                  scripe-terminal // Direction {selectedTheme.directionNumber} ({selectedTheme.id})
                </span>
              </div>
              <span className="text-[10px] text-slate-300">UTSI v5.0 Live Telemetry</span>
            </div>

            {/* Terminal Body */}
            <div className="space-y-2 text-[11px] leading-relaxed select-text">
              {/* Box Top */}
              <div style={{ color: selectedTheme.borderColor }}>
                {selectedTheme.box.topLeft}
                {selectedTheme.box.horizontal.repeat(48)}
                {selectedTheme.box.topRight}
              </div>

              {/* Centered Brandmark */}
              <div className="py-1">
                {selectedTheme.asciiLogo.map((l, i) => (
                  <div
                    key={i}
                    style={{ color: selectedTheme.primaryColor }}
                    className="font-bold"
                  >
                    {l}
                  </div>
                ))}
              </div>

              <div style={{ color: selectedTheme.secondaryColor }}>
                {selectedTheme.box.vertical} {selectedTheme.tagline}
              </div>

              {/* Box Bottom */}
              <div style={{ color: selectedTheme.borderColor }}>
                {selectedTheme.box.bottomLeft}
                {selectedTheme.box.horizontal.repeat(48)}
                {selectedTheme.box.bottomRight}
              </div>

              {/* Live Step Tree Preview */}
              <div className="mt-3 space-y-1">
                <div className="text-slate-300 font-semibold flex items-center gap-1.5">
                  <span style={{ color: selectedTheme.primaryColor }}>
                    {selectedTheme.glyphs.diamond}
                  </span>
                  Database Schema Synchronization Pipeline (PostgreSql)
                </div>

                <div className="pl-3 space-y-1 text-slate-300">
                  <div className="flex items-center justify-between">
                    <span>
                      ├─ [Identity.Infrastructure] Schema synchronized
                    </span>
                    <span style={{ color: selectedTheme.primaryColor }}>
                      {selectedTheme.glyphs.success} 142ms
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>
                      ├─ [Venue.Infrastructure] Conflict engine registered
                    </span>
                    <span style={{ color: selectedTheme.primaryColor }}>
                      {selectedTheme.glyphs.success} 198ms
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>
                      └─ [Analytics.Infrastructure] Schema synchronized
                    </span>
                    <span style={{ color: selectedTheme.primaryColor }}>
                      {selectedTheme.glyphs.success} 115ms
                    </span>
                  </div>
                </div>
              </div>

              {/* Progress Bar Preview */}
              <div className="mt-3 pt-2 border-t border-white/5 flex items-center gap-2">
                <span className="text-slate-300 font-bold">
                  [{selectedTheme.glyphs.fill.repeat(18)}
                  <span className="text-slate-600">
                    {selectedTheme.glyphs.empty.repeat(8)}
                  </span>
                  ]
                </span>
                <span style={{ color: selectedTheme.primaryColor }} className="font-bold">
                  72%
                </span>
                <span className="text-slate-300 text-[10px]">
                  • Syncing: 12/17 modules [Finance]
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 20-Theme Responsive Grid */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[rgb(var(--text-primary))]">
            Browse All 20 Themes ({filteredThemes.length})
          </h2>
          <span className="text-xs text-[rgb(var(--text-muted))]">
            Click any card to inspect and activate
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {filteredThemes.map((theme) => {
            const isSelected = selectedTheme.id === theme.id;
            return (
              <motion.div
                key={theme.id}
                whileHover={{ y: -3 }}
                transition={{ duration: 0.2 }}
                onClick={() => setActiveThemeId(theme.id)}
                className={cn(
                  "cursor-pointer rounded-2xl p-4 border transition-all flex flex-col justify-between gap-3 relative overflow-hidden",
                  isSelected
                    ? "bg-[rgb(var(--bg-surface))] shadow-lg ring-2"
                    : "bg-[rgb(var(--bg-surface))]/60 border-[rgb(var(--border-subtle))] hover:border-[rgb(var(--border-subtle))]/80"
                )}
                style={{
                  borderColor: isSelected ? theme.primaryColor : undefined,
                  boxShadow: isSelected
                    ? `0 0 20px ${theme.primaryColor}20`
                    : undefined,
                }}
              >
                {/* Accent Ribbon */}
                <div
                  className="absolute top-0 left-0 right-0 h-1"
                  style={{
                    background: `linear-gradient(to right, ${theme.primaryColor}, ${theme.secondaryColor})`,
                  }}
                />

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span
                      className="text-[10px] font-bold px-2 py-0.5 rounded-md"
                      style={{
                        backgroundColor: `${theme.primaryColor}20`,
                        color: theme.primaryColor,
                      }}
                    >
                      Direction {theme.directionNumber}
                    </span>
                    {theme.id === "tri-material" && (
                      <span className="text-[9px] font-bold text-lime-400 bg-lime-500/10 px-1.5 py-0.5 rounded">
                        Flagship
                      </span>
                    )}
                  </div>

                  <h3 className="text-sm font-bold text-[rgb(var(--text-primary))] line-clamp-1">
                    {theme.name}
                  </h3>
                  <p className="text-xs text-[rgb(var(--text-muted))] line-clamp-2 mt-1">
                    {theme.tagline}
                  </p>
                </div>

                {/* Color Swatch Preview & Quick Apply */}
                <div className="flex items-center justify-between pt-2 border-t border-[rgb(var(--border-subtle))]">
                  <div className="flex items-center gap-1">
                    <div
                      className="w-3.5 h-3.5 rounded-full"
                      style={{ backgroundColor: theme.primaryColor }}
                    />
                    <div
                      className="w-3.5 h-3.5 rounded-full"
                      style={{ backgroundColor: theme.secondaryColor }}
                    />
                    <div
                      className="w-3.5 h-3.5 rounded-full"
                      style={{ backgroundColor: theme.accentColor }}
                    />
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleActivateTheme(theme);
                    }}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-[10px] font-semibold transition-all",
                      isSelected
                        ? "bg-lime-500 text-black"
                        : "bg-white/5 text-[rgb(var(--text-secondary))] hover:bg-white/10"
                    )}
                  >
                    {isSelected ? "Active" : "Apply"}
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
