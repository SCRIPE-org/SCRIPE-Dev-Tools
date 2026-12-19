import { CLI_VERSION } from "../../version.js";
import chalk from "chalk";
import type { CliTheme } from "../types.js";

export const nordicMinimalTheme: CliTheme = {
  id: "nordic-minimal",
  directionNumber: 4,
  name: "Nordic Minimalist Brutalism",
  tagline: "The Bun × Go Toolchain Pure Ergonomics",
  philosophy:
    "Stripped of gimmicks, gradients, and extraneous decoration. Stark high-contrast typography, wide letter-spacing, square block meters, and pure speed.",
  colors: {
    primary: (text: string) => chalk.white.bold(text),
    secondary: (text: string) => chalk.hex("#A1A1AA")(text),
    accent: (text: string) => chalk.hex("#FF5500").bold(text),
    muted: (text: string) => chalk.hex("#71717A")(text),
    success: (text: string) => chalk.white.bold(text),
    warning: (text: string) => chalk.hex("#FF5500").bold(text),
    error: (text: string) => chalk.hex("#FF3333").bold(text),
    border: (text: string) => chalk.hex("#52525B")(text),
    text: (text: string) => chalk.hex("#E4E4E7")(text),
    highlight: (text: string) => chalk.white.bold(text),
    badge: (text: string) => chalk.bgHex("#27272A").hex("#FFFFFF").bold(` ${text} `),
  },
  glyphs: {
    bullet: "::",
    bulletSub: "..",
    success: "[OK]",
    warning: "[WARN]",
    error: "[FAIL]",
    info: "::",
    pending: "[..]",
    progressFill: "■",
    progressEmpty: "□",
    diamond: "■",
    treeBranch: "├─",
    treeLast: "└─",
    treeVertical: "│ ",
  },
  box: {
    topLeft: "━",
    topRight: "━",
    bottomLeft: "━",
    bottomRight: "━",
    horizontal: "━",
    vertical: "┃",
  },
  asciiLogo: [
    "      S   C   R   I   P   E      D   E   V      T   O   O   L   S",
  ],
  compactLogo: [
    "   S C R I P E   C L I",
  ],
  subtitles: [
    `[ SOFTWARE PLATFORM ENGINE • CORE SYSTEM v${CLI_VERSION} ]`,
  ],
};
