import type { CliTheme, StepItem, StepStatus } from "../types.js";
import { getTheme } from "../registry.js";
import { loadActiveThemeId } from "../config.js";
import { padRight, stripAnsi } from "./terminal.js";

export class StepTree {
  private theme: CliTheme;
  private title: string;
  private items: StepItem[] = [];
  private startTime = Date.now();

  constructor(title: string, theme?: CliTheme) {
    this.title = title;
    this.theme = theme || getTheme(loadActiveThemeId());
  }

  addStep(
    title: string,
    status: StepStatus = "pending",
    detail?: string,
    durationMs?: number
  ): this {
    this.items.push({
      title,
      status,
      detail,
      durationMs,
      children: [],
    });
    return this;
  }

  addSubStep(
    parentIndex: number,
    title: string,
    status: StepStatus = "pending",
    detail?: string
  ): this {
    if (this.items[parentIndex]) {
      if (!this.items[parentIndex].children) {
        this.items[parentIndex].children = [];
      }
      this.items[parentIndex].children!.push({
        title,
        status,
        detail,
      });
    }
    return this;
  }

  formatStatusBadge(status: StepStatus, durationMs?: number): string {
    const timeStr = durationMs !== undefined ? ` ${durationMs}ms` : "";
    if (status === "info") {
      return this.theme.colors.accent(`[ℹ INFO${timeStr}]`);
    }
    switch (this.theme.id) {
      case "apollo-gold":
        switch (status) {
          case "success":
            return this.theme.colors.success(`[SUCCESS${timeStr}]`);
          case "warn":
            return this.theme.colors.warning(`[WARN${timeStr}]`);
          case "error":
            return this.theme.colors.error(`[FAILED${timeStr}]`);
          case "running":
            return this.theme.colors.primary("[IN PROGRESS]");
          case "pending":
          default:
            return this.theme.colors.muted("[QUEUED]");
        }
      case "titanium-cyber":
        switch (status) {
          case "success":
            return this.theme.colors.success("✓");
          case "warn":
            return this.theme.colors.warning("⚠");
          case "error":
            return this.theme.colors.error("✗");
          case "running":
            return this.theme.colors.primary("⠋");
          case "pending":
          default:
            return this.theme.colors.muted("○");
        }
      case "hyper-neon":
        switch (status) {
          case "success":
            return this.theme.colors.success(`⚡ OK${timeStr}`);
          case "warn":
            return this.theme.colors.warning("⚡ WARN");
          case "error":
            return this.theme.colors.error("⚡ ERR");
          case "running":
            return this.theme.colors.accent("» RUNNING");
          case "pending":
          default:
            return this.theme.colors.muted("· IDLE");
        }
      case "sovereign-emerald":
        switch (status) {
          case "success":
            return this.theme.colors.success("[✓]");
          case "warn":
            return this.theme.colors.warning("[!]");
          case "error":
            return this.theme.colors.error("[✗]");
          case "running":
            return this.theme.colors.primary("[⠹]");
          case "pending":
          default:
            return this.theme.colors.muted("[ ]");
        }
      case "relay-hex":
        switch (status) {
          case "success":
            return this.theme.colors.success(`⬢ OK${timeStr}`);
          case "warn":
            return this.theme.colors.warning("⬡ WARN");
          case "error":
            return this.theme.colors.error("⬡ ERR");
          case "running":
            return this.theme.colors.secondary("⬡ RUNNING");
          case "pending":
          default:
            return this.theme.colors.muted("⬡ QUEUED");
        }
      case "auth-nebula":
        switch (status) {
          case "success":
            return this.theme.colors.success(`✦ VERIFIED${timeStr}`);
          case "warn":
            return this.theme.colors.warning("✦ ALERT");
          case "error":
            return this.theme.colors.error("✦ FAILED");
          case "running":
            return this.theme.colors.primary("✧ ACTIVE");
          case "pending":
          default:
            return this.theme.colors.muted("✧ QUEUED");
        }
      case "tri-material":
        switch (status) {
          case "success":
            return this.theme.colors.success(`[✔ LIVE${timeStr}]`);
          case "warn":
            return this.theme.colors.warning(`[! ALERT${timeStr}]`);
          case "error":
            return this.theme.colors.error(`[✗ FAULT${timeStr}]`);
          case "running":
            return this.theme.colors.primary("[▶ RUNNING]");
          case "pending":
          default:
            return this.theme.colors.muted("[░ QUEUED]");
        }
      case "operational-zen":
        switch (status) {
          case "success":
            return this.theme.colors.success(`〚 ✔ 〛${timeStr}`);
          case "warn":
            return this.theme.colors.warning("〚 ⚠ 〛");
          case "error":
            return this.theme.colors.error("〚 ✗ 〛");
          case "running":
            return this.theme.colors.primary("〚 ⠹ 〛");
          case "pending":
          default:
            return this.theme.colors.muted("〚   〛");
        }
      case "sentry-radar":
        switch (status) {
          case "success":
            return this.theme.colors.success(`▲ LOCK${timeStr}`);
          case "warn":
            return this.theme.colors.warning("▲ CAUTION");
          case "error":
            return this.theme.colors.error("▲ THREAT");
          case "running":
            return this.theme.colors.secondary("▲ SCANNING");
          case "pending":
          default:
            return this.theme.colors.muted("△ STANDBY");
        }
      case "nordic-minimal":
      default:
        switch (status) {
          case "success":
            return this.theme.colors.success("[OK]");
          case "warn":
            return this.theme.colors.warning("[WARN]");
          case "error":
            return this.theme.colors.error("[FAIL]");
          case "running":
            return this.theme.colors.accent("[..]");
          case "pending":
          default:
            return this.theme.colors.muted("[  ]");
        }
    }
  }

  render(): string {
    const lines: string[] = [];
    const headerPrefix = this.theme.colors.primary(this.theme.glyphs.bullet);
    lines.push(`  ${headerPrefix} ${this.theme.colors.highlight(this.title)}`);

    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      const isLast = i === this.items.length - 1 && (!item.children || item.children.length === 0);
      const branch = isLast ? this.theme.glyphs.treeLast : this.theme.glyphs.treeBranch;

      const badge = this.formatStatusBadge(item.status, item.durationMs);

      if (this.theme.id === "nordic-minimal") {
        // Nordic minimal 2-column tabular layout
        const key = padRight(item.title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10), 10);
        const desc = item.detail || item.title;
        const dots = ".".repeat(Math.max(2, 60 - desc.length));
        lines.push(
          `  ${this.theme.colors.muted(key)} ${this.theme.colors.text(desc)} ${this.theme.colors.muted(dots)} ${badge}`
        );
      } else if (this.theme.id === "apollo-gold") {
        const stepNum = `Step ${String(i + 1).padStart(2, "0")} / ${String(this.items.length).padStart(2, "0")}`;
        const glyph = item.status === "success" ? this.theme.glyphs.diamond : item.status === "pending" ? this.theme.glyphs.bulletSub : this.theme.glyphs.bullet;
        const dots = ".".repeat(Math.max(2, 50 - item.title.length));
        lines.push(
          `    ${this.theme.colors.primary(glyph)} ${this.theme.colors.accent(stepNum)} : ${this.theme.colors.text(item.title)} ${this.theme.colors.muted(dots)} ${badge}`
        );
      } else if (this.theme.id === "tri-material") {
        const stepNum = `Step ${String(i + 1).padStart(2, "0")} / ${String(this.items.length).padStart(2, "0")}`;
        const glyph = item.status === "success" ? "■" : item.status === "pending" ? "░" : "▶";
        const dots = ".".repeat(Math.max(2, 50 - item.title.length));
        lines.push(
          `    ${this.theme.colors.primary(glyph)} ${this.theme.colors.secondary(stepNum)} : ${this.theme.colors.text(item.title)} ${this.theme.colors.muted(dots)} ${badge}`
        );
      } else {
        const icon = this.formatStatusBadge(item.status);
        const detail = item.detail ? ` ${this.theme.colors.muted(`[${item.detail}]`)}` : "";
        const dots = ".".repeat(Math.max(2, 52 - stripAnsi(item.title).length));
        lines.push(
          `    ${this.theme.colors.border(branch)} ${icon} ${this.theme.colors.text(item.title)} ${this.theme.colors.muted(dots)}${detail}`
        );
      }

      // Render children / sub-steps
      if (item.children && item.children.length > 0) {
        for (let j = 0; j < item.children.length; j++) {
          const child = item.children[j];
          const isChildLast = j === item.children.length - 1;
          const childBranch = isChildLast ? this.theme.glyphs.treeLast : this.theme.glyphs.treeBranch;
          const subIndent = this.theme.id === "apollo-gold" ? "      " : "      ";
          lines.push(
            `${subIndent}${this.theme.colors.border(childBranch)} ${this.theme.colors.text(child.title)}${child.detail ? ` ${this.theme.colors.muted(child.detail)}` : ""}`
          );
        }
      }
    }

    return lines.join("\n");
  }

  print(): void {
    console.log(this.render());
  }

  getElapsedMs(): number {
    return Date.now() - this.startTime;
  }
}

/**
 * Factory to create a new step tree with the active theme.
 */
export function createStepTree(title: string, theme?: CliTheme): StepTree {
  return new StepTree(title, theme);
}
