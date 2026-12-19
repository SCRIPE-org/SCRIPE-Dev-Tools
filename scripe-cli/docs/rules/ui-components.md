---
trigger: glob
globs: "SCRIPE-Frontend/**, SCRIPE-Docs-Portal/**"
description: "Mandatory @core/ui/* primitives, SCRIPE Nexus Token System, Ink on Signal Lime law, and flat matte card anatomy."
---

# SCRIPE Frontend UI Component & Design System Rules

> Always use the shared design system. Never use native HTML form elements directly.
> Every screen must adhere strictly to the Nexus Token System, Card Anatomy, and Theme Invariants.

---

## 1. Mandatory: Use `@core/ui/*` Primitives

ALL feature components MUST use the shared UI library at `@core/ui/*`.

### Component Mapping

| Instead of | Use |
|---|---|
| `<input type="text">` | `<Input>` from `@core/ui/input` |
| `<input type="password">` | `<PasswordInput>` from `@core/ui/password-input` |
| `<button>` | `<Button>` from `@core/ui/button` |
| `<select>` | `<Select>` from `@core/ui/select` |
| `<textarea>` | `<Textarea>` from `@core/ui/textarea` |
| `<input type="checkbox">` | `<Checkbox>` from `@core/ui/checkbox` |
| `<label>` | `<Label>` from `@core/ui/label` |
| `<dialog>` | `<Dialog>` from `@core/ui/dialog` |
| `<div className="rounded-xl border ...">` (card) | `<Card>` from `@core/ui/card` |
| `<div className="badge">` | `<Badge>` from `@core/ui/badge` |

### Available Components (75+)

All at `@core/ui/{name}`: Input, Button, Select, Textarea, Card, Dialog,
Badge, Checkbox, Label, Tabs, Tooltip, Popover, Avatar, Breadcrumb, Skeleton, etc.

---

## 2. SCRIPE Nexus Token System

SCRIPE UI is built on a precise semantic token architecture configured in `globals.css` that provides native Light and Dark theme parity. Never use raw hex codes or Tailwind palette color classes (`emerald`, `sky`, `purple`, `amber`, `rose`, `slate`) when semantic tokens exist.

### 2.1 Ground & Surface Elevation Hierarchy

| Token | Dark Theme | Light Theme | Usage |
|---|---|---|---|
| `--nx-ground` / `bg-nx-ground` | `#0b0d10` | `#f7f8f5` | Canvas background, dashboard stage, page body |
| `--nx-surface` / `bg-nx-surface` | `#15181c` | `#ffffff` | Primary cards, panels, table surfaces, modals |
| `--nx-raised` / `bg-nx-raised` | `#1f242b` | `#eef0eb` | Nested containers, hover fills, table headers, pill badges |
| `--nx-raised-2` / `bg-nx-raised-2` | `#272d36` | `#e6e8e3` | Progress track background, nested input backgrounds, sliders |

### 2.2 Text & Ink Tokens

| Token | Dark Theme | Light Theme | Usage |
|---|---|---|---|
| `--nx-ink` / `text-nx-ink` | `#f7f8f5` | `#0d0d0e` | High-emphasis headings, card titles, key metric numbers |
| `--nx-ink-2` / `text-nx-ink-2` | `#b9bdb8` | `#4b504c` | Body text, form labels, secondary descriptions |
| `--nx-ink-3` / `text-nx-ink-3` | `#909691` | `#5e635e` | Muted captions, metadata, timestamps, table column headers |

### 2.3 Hairlines & Borders

| Token | Dark Theme | Light Theme | Usage |
|---|---|---|---|
| `--nx-line` / `border-nx-line` | `#30363d` | `#cfd4cd` | Crisp resting card borders, divider lines (`divide-nx-line`) |
| `--nx-line-hi` / `border-nx-line-hi` | `#6e7681` | `#767c75` | Interactive hover highlights (`hover:border-nx-line-hi`), active states |

### 2.4 Brand Accent & The Contrast Law

- `--nx-accent-fill` (`#c6ff00` Signal Lime): Primary interactive fill and active indicators.
- `--nx-on-fill` (`#0b0d10` Ink): The foreground text or icon color for any surface using Signal Lime fill.
- `--nx-accent` (`#c6ff00` dark / `#4c6200` light): High-contrast text or outline accent.
- `--nx-accent-wash` (`color-mix(...)`): Ultra-subtle accent tint for active selections.

> ⚠️ **MANDATORY CONTRAST INVARIANT: INK ON LIME ONLY**  
> Signal Lime (`#c6ff00`) is an ultra-bright chromatic yellow-green with high luminance.  
> **NEVER** use white text (`text-white`) or white icons on `--nx-accent` or `--nx-accent-fill`.  
> Always use `text-nx-on-fill` (or `text-black` / `text-nx-ink`) to ensure WCAG AAA accessibility.

### 2.5 Semantic Status Tokens

Always map feature statuses, severity levels, and KPI trends to semantic tokens:

| Semantic State | Text Class | Background Pill Class | Border Class | Indicator Dot |
|---|---|---|---|---|
| **Healthy / Success** | `text-success` | `bg-success/10` | `border-success/20` | `bg-success shadow-[0_0_6px_rgba(34,197,94,0.7)]` |
| **Degraded / Warning** | `text-warning` | `bg-warning/10` | `border-warning/20` | `bg-warning shadow-[0_0_6px_rgba(234,179,8,0.7)]` |
| **Incident / Destructive** | `text-destructive` | `bg-destructive/10` | `border-destructive/20` | `bg-destructive shadow-[0_0_6px_rgba(239,68,68,0.7)]` |
| **Info / Telemetry** | `text-info` | `bg-info/10` | `border-info/20` | `bg-info shadow-[0_0_6px_rgba(14,165,233,0.7)]` |
| **Primary / Action** | `text-primary` | `bg-primary/10` | `border-primary/20` | `bg-primary shadow-[0_0_6px_rgba(198,255,0,0.7)]` |

---

## 3. Card Anatomy: "Structure, Not Furniture"

A card in SCRIPE is a disciplined, architectural frame for dense data presentation — not decorative furniture.

### 3.1 Resting Card Rules
1. **Flat Matte Slab:** `<Card className="border-nx-line bg-nx-surface text-nx-ink p-4 sm:p-5">`
2. **Zero Resting Box Shadows:** NEVER add `shadow-xs`, `shadow-sm`, `shadow-md`, or custom dark drop-shadows to cards at rest. Shadows add visual clutter to operational dashboards.
3. **No Pseudo-Gradient Lines:** Strip decorative pseudo-elements (`before:via-...`, `after:bg-gradient-to-r`). Accent colors belong on badges, status pills, or metric numbers.
4. **Hairline Precision:** Hairline border `border-nx-line` at rest. Hover brightens the hairline to `hover:border-nx-line-hi` and subtly shifts background to `hover:bg-nx-hover`.

### 3.2 Nested Containers & Sub-Cards
When placing items inside a card (e.g. service health rows, metric tiles, quota nodes):
- Use `border-nx-line bg-nx-raised` or `bg-nx-surface`.
- Dividers between rows must use `divide-nx-line` or `border-t border-nx-line`.
- Sub-item hover states: `hover:border-nx-line-hi hover:bg-nx-hover`.

### 3.3 Metric & Stat Card Anatomy
```tsx
<Card className="flex flex-col justify-between border-nx-line bg-nx-surface p-4 text-nx-ink hover:border-nx-line-hi">
  <div className="flex items-center justify-between">
    <span className="text-xs font-semibold uppercase tracking-wider text-nx-ink-3">
      Active Tenants
    </span>
    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
      <Building2 className="h-4 w-4" />
    </div>
  </div>
  <div className="mt-2 flex items-baseline gap-2">
    <span className="font-mono text-2xl font-bold text-nx-ink sm:text-3xl">
      {count}
    </span>
    <Badge className="border-success/20 bg-success/10 text-success">
      +12%
    </Badge>
  </div>
  <p className="mt-1 text-xs text-nx-ink-3">
    Comparing to previous 30 days
  </p>
</Card>
```

---

## 4. Prohibited Anti-Patterns

| Anti-Pattern | Why It Is Prohibited | Proper Alternative |
|---|---|---|
| `bg-[#0c101a]`, `text-white`, `border-slate-800` | Hardcoded dark colors break Light Theme completely | `bg-nx-surface`, `text-nx-ink`, `border-nx-line` |
| `text-white` on `bg-nx-accent` | Fails WCAG AAA accessibility contrast | `text-nx-on-fill` or `text-black` |
| `shadow-xs`, `shadow-sm`, `shadow-md`, `shadow-inner` on resting cards/dashboards | Violates SCRIPE flat-matte tactical aesthetic and adds visual clutter | Flat matte surface bounded by hairline `border-nx-line` |
| `before:bg-gradient-to-r` top card borders | Pseudo-skeuomorphic visual noise | Crisp semantic badge inside the card header |
| `bg-emerald-500`, `text-sky-400`, `text-purple-500` | Tailwind palette bypasses theme token overrides | `text-success`, `text-info`, `text-primary` |
| `<div className="rounded-xl border ...">` | Bypasses Card component abstraction and testing | `<Card className="...">` |
| `border-border`, `border-border/*` | Legacy uncalibrated border token without theme parity | `border-nx-line`, `border-nx-line-hi` |
| `bg-muted`, `bg-card` | Legacy background surfaces lacking Ground/Surface/Raised elevation hierarchy | `bg-nx-ground`, `bg-nx-surface`, `bg-nx-raised` |
| `text-muted-foreground`, `text-foreground` | Legacy ink tokens lacking 3-tier emphasis and contrast law | `text-nx-ink` (primary/headings), `text-nx-ink-2` (body), `text-nx-ink-3` (muted) |

---

## 5. Tailwind 4.3.5 Compatibility, Light-Mode Contrast Law & Toast/Tenant Patterns (`FE-037`)

SCRIPE Frontend runs **Tailwind CSS `4.3.5`** (`@import "tailwindcss";` + `@theme inline` in `src/shell/globals.css`), where `nx-*` color tokens resolve to complete CSS variables (`var(--nx-...)`) rather than raw RGB/HSL triplets.

1. **Tailwind v4 `nx-*/<alpha>` Opacity Modifiers Allowed (`FE-037`):** Under Tailwind CSS `4.3.5` (`@theme inline` in `globals.css`), `nx-*` color tokens compile slash-opacity utilities (`bg-nx-surface/80`, `border-nx-line/60`, `text-nx-ink/80`) cleanly via `color-mix()`. Prefer calibrated semantic surfaces (`bg-nx-accent-wash`, `bg-nx-raised`, `border-nx-line`) or explicit `nx-*/<alpha>` modifiers — never legacy v3 `*-opacity-*` utilities (`bg-opacity-*`, `text-opacity-*`).
2. **Removed Tailwind v3 Legacy Utilities & Non-Standard Spacing:** Avoid removed v3 opacity utilities (`bg-opacity-*`, `text-opacity-*`) and arbitrary non-quarter-step spacing (`h-8.5` is valid v4 `0.25rem` / quarter-step; non-quarter-step decimals remain prohibited per `FE-037`). Use `backdrop-blur-xs` / `backdrop-blur-sm` / `backdrop-blur-md` consistently.
3. **Light-Mode `text-white` Contrast Guard (`FE-037`):** NEVER use bare `text-white` on light or theme-adaptive surfaces (`bg-nx-surface`, `bg-nx-ground`, `bg-nx-raised`, `bg-nx-accent`, `bg-nx-accent-fill`, `bg-card`, `bg-background`). On light and theme-adaptive backgrounds, always replace bare `text-white` with semantic ink tokens (`text-nx-ink`, `text-nx-ink-2`, or `text-nx-on-fill`), optionally adding `dark:text-white` only where the dark-mode surface supports white text (`bg-nx-surface text-nx-ink dark:text-white`); bare `text-white` remains valid only on fixed dark surfaces (`bg-nx-obsidian`, `bg-slate-900`, `bg-emerald-700`, etc.).
4. **Sileo Toast & Tenant Query Scoping:** Always use `useEnhancedToast()` from `@core/hooks/use-enhanced-toast` for feedback (never raw `alert()`), and scope TanStack Query keys with `useCurrentTenantId()` from `@core/providers/tenant-context-provider`.

---

## 6. Exception: Customizer Studio Sidebar Panels

The Customizer Studio sidebar uses compact, custom-styled controls.
If using `@core/ui` components preserves the design, use them.
If they conflict with the compact layout, native elements are acceptable
with an `// UI-EXCEPTION: compact studio layout` comment explaining why.

