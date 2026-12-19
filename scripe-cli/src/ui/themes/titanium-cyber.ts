import { CLI_VERSION } from "../../version.js";
import chalk from "chalk";
import type { CliTheme } from "../types.js";

export const titaniumCyberTheme: CliTheme = {
  id: "titanium-cyber",
  directionNumber: 1,
  name: "Titanium Cyber-Enterprise",
  tagline: "The Vercel × Linear of High-Density Software Systems",
  philosophy:
    "Architected for maximum clarity, mathematical alignment, and high-status executive engineering. Deep obsidian canvas, titanium white typography, slate borders, and laser cyan accents.",
  colors: {
    primary: (text: string) => chalk.hex("#22D3EE").bold(text),
    secondary: (text: string) => chalk.hex("#06B6D4")(text),
    accent: (text: string) => chalk.hex("#F8FAFC").bold(text),
    muted: (text: string) => chalk.hex("#64748B")(text),
    success: (text: string) => chalk.hex("#10B981").bold(text),
    warning: (text: string) => chalk.hex("#F59E0B").bold(text),
    error: (text: string) => chalk.hex("#EF4444").bold(text),
    border: (text: string) => chalk.hex("#334155")(text),
    text: (text: string) => chalk.hex("#E2E8F0")(text),
    highlight: (text: string) => chalk.hex("#FFFFFF").bold(text),
    badge: (text: string) => chalk.bgHex("#0891B2").hex("#FFFFFF").bold(` ${text} `),
  },
  glyphs: {
    bullet: "◆",
    bulletSub: "├─",
    success: "✓",
    warning: "⚠",
    error: "✗",
    info: "◈",
    pending: "⠋",
    progressFill: "■",
    progressEmpty: "░",
    diamond: "◆",
    treeBranch: "├─",
    treeLast: "└─",
    treeVertical: "│ ",
  },
  box: {
    topLeft: "┌",
    topRight: "┐",
    bottomLeft: "└",
    bottomRight: "┘",
    horizontal: "─",
    vertical: "│",
  },
  asciiLogo: [
    "  ███████╗  ██████╗ ██████╗  ██╗██████╗ ███████╗",
    "  ██╔════╝ ██╔════╝ ██╔══██╗ ██║██╔══██╗██╔════╝",
    "  ███████╗ ██║      ██████╔╝ ██║██████╔╝█████╗  ",
    "  ╚════██║ ██║      ██╔══██╗ ██║██╔═══╝ ██╔══╝  ",
    "  ███████║ ╚██████╗ ██║  ██║ ██║██║     ███████╗",
    "  ╚══════╝  ╚═════╝ ╚═╝  ╚═╝ ╚═╝╚═╝     ╚══════╝",
  ],
  compactLogo: [
    "   ___  ___ ___  ___ ___ ___ ",
    "  / __|/ __| _ \\_ _| _ \\ __|",
    "  \\__ \\ (__|   /| ||  _/ _|  ",
    "  |___/\\___|_|_\\___|_| |___| ",
  ],
  subtitles: [
    "GLOBAL ENTERPRISE PLATFORM TOOLCHAIN",
    `v${CLI_VERSION} • CORE RUNTIME: .NET 10 / REACT 19 • VITE 8`,
  ],
};
