"use client";

import { engineApi } from "@/lib/engine-client";
import { useRunCommand } from "@/hooks/use-run-command";
import { useEngine } from "@/hooks/use-engine";
import { toast } from "sonner";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { useState } from "react";
import Link from "next/link";
import {
  Settings, Keyboard, Shield, Trash2, Download,
  RefreshCw, Info, Wrench, Search, FileText,
  Lock, Eye, Globe, KeyRound, Send, Users,
  WifiOff, Palette, Sparkles, ExternalLink,
} from "lucide-react";

import { SHORTCUTS } from "@/hooks/use-shortcuts";

const shortcutGroups = [
  { title: "Navigation", items: SHORTCUTS.navigation },
  { title: "Actions", items: SHORTCUTS.actions },
  { title: "Terminal", items: SHORTCUTS.terminal },
  { title: "System", items: SHORTCUTS.system },
];

export default function SettingsPage() {
  const { run } = useRunCommand();
  const { connected } = useEngine({ pollInterval: 10_000 });
  const [rebrandTarget, setRebrandTarget] = useState<string | null>(null);
  const [webhookEvent, setWebhookEvent] = useState("tenant.created");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [prefKey, setPrefKey] = useState("");
  const [prefValue, setPrefValue] = useState("");

  return (
    <div className="page-container page-container--md">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-xl bg-gradient-to-br from-slate-500/20 to-zinc-500/20 border border-slate-500/20">
          <Settings className="w-6 h-6 text-slate-400" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Settings & Utilities</h1>
          <p className="text-sm text-[rgb(var(--text-muted))]">
            Shortcuts, preferences, diagnostics, security scans, secrets, webhooks & release management
          </p>
        </div>
      </div>

      {!connected && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <p className="text-sm text-amber-300">Connect the engine for full functionality.</p>
        </div>
      )}

      {/* Active Theme & Terminal Appearance */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">
              CLI & Studio Appearance (20 Master Themes)
            </h2>
          </div>
          <Link
            href="/themes"
            className="flex items-center gap-1.5 text-xs text-amber-400 hover:text-amber-300 font-medium transition-colors"
          >
            <span>Open Theme Lab</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="rounded-2xl border border-[rgb(var(--border-subtle))] bg-gradient-to-br from-[rgb(var(--bg-surface))] to-amber-950/10 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-lime-400 animate-pulse" />
                <h3 className="text-base font-bold text-[rgb(var(--text-primary))]">
                  Direction 8: SCRIPE Tri-Material Relay Monolith (Active Flagship)
                </h3>
              </div>
              <p className="text-xs text-[rgb(var(--text-muted))] mt-1">
                Authentic Brand Palette: Signal Lime (#C6FF00), Mineral Silver (#D7D8D6), Graphite Slate (#3F4347).
              </p>
            </div>
            <Link
              href="/themes"
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/30 hover:bg-amber-500/20 transition-all"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Switch Direction (1 – 20)
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[rgb(var(--border-subtle))]">
            {[
              { num: 8, name: "Tri-Material (Flagship)", color: "#C6FF00" },
              { num: 1, name: "Titanium Cyber", color: "#00F0FF" },
              { num: 5, name: "Apollo Molten Gold", color: "#F59E0B" },
              { num: 3, name: "Sovereign Emerald", color: "#10B981" },
            ].map((fav) => (
              <button
                key={fav.num}
                onClick={async () => {
                  try {
                    await engineApi.executeCommand("theme", ["set", String(fav.num)]);
                    await engineApi.setPreference("theme", String(fav.num));
                    toast.success(`Switched to Direction ${fav.num}: ${fav.name}`);
                  } catch (err: any) {
                    toast.error(err.message);
                  }
                }}
                className="flex items-center gap-2 p-2.5 rounded-xl bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] hover:border-amber-500/40 text-left transition-all"
              >
                <div
                  className="w-3.5 h-3.5 rounded-full shadow-sm shrink-0"
                  style={{ backgroundColor: fav.color }}
                />
                <div className="overflow-hidden">
                  <div className="text-[11px] font-bold text-[rgb(var(--text-primary))] truncate">
                    {fav.name}
                  </div>
                  <div className="text-[9px] text-[rgb(var(--text-muted))]">
                    Direction {fav.num}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Studio Preferences */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <Settings className="w-4 h-4 text-teal-400" />
          <h2 className="text-sm font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">
            Studio Preferences
          </h2>
        </div>
        <div className="rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-[rgb(var(--text-muted))] mb-1 block">Preference Key</label>
              <input value={prefKey} onChange={e => setPrefKey(e.target.value)}
                placeholder="e.g. theme, default-module, auto-build"
                className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:ring-1 focus:ring-teal-500/50" />
            </div>
            <div>
              <label className="text-xs text-[rgb(var(--text-muted))] mb-1 block">Value (for set)</label>
              <input value={prefValue} onChange={e => setPrefValue(e.target.value)}
                placeholder="e.g. dark, Identity, true"
                className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:ring-1 focus:ring-teal-500/50" />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={async () => {
              if (!prefKey) return;
              try {
                const result = await engineApi.getPreference(prefKey);
                toast.success(`${prefKey} = ${result.value ?? "(not set)"}`);
              } catch (err: any) { toast.error(err.message); }
            }}
              disabled={!prefKey}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-teal-500/10 text-teal-400 border border-teal-500/20 hover:bg-teal-500/20 transition-all disabled:opacity-40">
              <Search className="w-3.5 h-3.5" /> Get
            </button>
            <button onClick={async () => {
              if (!prefKey || !prefValue) return;
              try {
                await engineApi.setPreference(prefKey, prefValue);
                toast.success(`Set ${prefKey} = ${prefValue}`);
              } catch (err: any) { toast.error(err.message); }
            }}
              disabled={!prefKey || !prefValue}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-blue-500/10 text-blue-400 border border-blue-500/20 hover:bg-blue-500/20 transition-all disabled:opacity-40">
              <Settings className="w-3.5 h-3.5" /> Set
            </button>
            <button onClick={() => run(() => engineApi.showConfig(), "Show Full Config")}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-violet-500/10 text-violet-400 border border-violet-500/20 hover:bg-violet-500/20 transition-all">
              <Info className="w-3.5 h-3.5" /> Show Full Config
            </button>
          </div>
        </div>
      </section>

      {/* Keyboard Shortcuts */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <Keyboard className="w-4 h-4 text-blue-400" />
          <h2 className="text-sm font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">
            Keyboard Shortcuts
          </h2>
        </div>
        <div className="space-y-4">
          {shortcutGroups.map((group) => (
            <div key={group.title}>
              <h3 className="text-xs font-medium text-[rgb(var(--text-muted))] uppercase tracking-wider mb-1.5 px-1">
                {group.title}
              </h3>
              <div className="rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] overflow-hidden">
                {group.items.map((s, i) => (
                  <div
                    key={s.keys}
                    className={`flex items-center justify-between px-5 py-2.5 ${
                      i !== group.items.length - 1 ? "border-b border-[rgb(var(--border-subtle))]" : ""
                    }`}
                  >
                    <span className="text-sm text-[rgb(var(--text-secondary))]">{s.description}</span>
                    <kbd className="px-2.5 py-1 rounded-md bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-muted))]">
                      {s.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Diagnostics & Utilities */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <Wrench className="w-4 h-4 text-violet-400" />
          <h2 className="text-sm font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">
            Diagnostics & Utilities
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { label: "Platform Info", desc: "scripe info --json", icon: Info, color: "from-blue-500 to-cyan-500", action: () => run(() => engineApi.getInfo(), "Platform Info") },
            { label: "Doctor", desc: "Prerequisite check", icon: Search, color: "from-emerald-500 to-teal-500", action: () => run(() => engineApi.doctor(), "Doctor") },
            { label: "Install Deps", desc: "scripe install", icon: Download, color: "from-violet-500 to-purple-500", action: () => run(() => engineApi.install(), "Install") },
            { label: "Restore", desc: "dotnet restore + pnpm install", icon: RefreshCw, color: "from-sky-500 to-blue-500", action: () => run(() => engineApi.restore(), "Restore") },
            { label: "Clean Build", desc: "Remove bin/ obj/ dist/ build-server/", icon: Trash2, color: "from-amber-500 to-orange-500", action: () => run(() => engineApi.clean({}), "Clean") },
            { label: "Deep Clean", desc: "Also node_modules", icon: Trash2, color: "from-red-500 to-rose-500", action: () => run(() => engineApi.clean({ deep: true }), "Deep Clean") },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.label} onClick={item.action}
                className="group flex flex-col p-4 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all text-left">
                <div className={`p-2 rounded-lg bg-gradient-to-br ${item.color} w-fit mb-2`}>
                  <Icon className="w-4 h-4 text-white" />
                </div>
                <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">{item.label}</div>
                <div className="text-xs text-[rgb(var(--text-muted))] mt-0.5">{item.desc}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Security Scans */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <Lock className="w-4 h-4 text-red-400" />
          <h2 className="text-sm font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">
            Security Scans
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: "License Check", desc: "Check license compliance of all dependencies", icon: FileText, color: "from-blue-500 to-indigo-500",
              action: () => run(() => engineApi.licenseCheck(), "License Check") },
            { label: "Secret Scan", desc: "Scan codebase for leaked credentials", icon: Eye, color: "from-red-500 to-rose-500",
              action: () => run(() => engineApi.secretScan(), "Secret Scan") },
            { label: "CORS Check", desc: "Validate CORS configuration is secure", icon: Globe, color: "from-amber-500 to-orange-500",
              action: () => run(() => engineApi.corsCheck(), "CORS Check") },
            { label: "Permissions Audit", desc: "Audit permission seeding vs actual usage", icon: Users, color: "from-violet-500 to-purple-500",
              action: () => run(() => engineApi.permissionsAudit(), "Permissions Audit") },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.label} onClick={item.action}
                className="group flex flex-col p-4 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all text-left">
                <div className={`p-2 rounded-lg bg-gradient-to-br ${item.color} w-fit mb-2`}>
                  <Icon className="w-4 h-4 text-white" />
                </div>
                <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">{item.label}</div>
                <div className="text-xs text-[rgb(var(--text-muted))] mt-0.5">{item.desc}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Security & Release */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <Shield className="w-4 h-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">
            Secrets & Release
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { label: "Security Audit", desc: "Vulnerability scan", icon: Shield, color: "from-emerald-500 to-teal-500", action: () => run(() => engineApi.audit({}), "Security Audit") },
            { label: "Audit Frontend + Fix", desc: "Auto-fix frontend vulnerabilities", icon: Shield, color: "from-teal-500 to-emerald-500", action: () => run(() => engineApi.audit({ target: "frontend", fix: true }), "Audit Frontend Fix") },
            { label: "Generate Secrets", desc: "JWT + AES + Refresh keys", icon: KeyRound, color: "from-amber-500 to-orange-500", action: () => run(() => engineApi.generateSecrets({}), "Generate Secrets") },
            { label: "Apply Secrets", desc: "Write to appsettings.json", icon: KeyRound, color: "from-violet-500 to-purple-500", action: () => run(() => engineApi.generateSecrets({ apply: true }), "Apply Secrets") },
            { label: "Secrets → .env", desc: "Write secrets to .env file", icon: KeyRound, color: "from-fuchsia-500 to-pink-500", action: () => run(() => engineApi.generateSecrets({ env: true }), "Secrets to .env") },
            { label: "Release Patch", desc: "Bump patch + changelog", icon: FileText, color: "from-blue-500 to-cyan-500", action: () => run(() => engineApi.release({ level: "patch" }), "Release Patch") },
            { label: "Release Minor", desc: "Feature release", icon: FileText, color: "from-sky-500 to-blue-500", action: () => run(() => engineApi.release({ level: "minor" }), "Release Minor") },
            { label: "Release Major", desc: "Breaking change release", icon: FileText, color: "from-red-500 to-rose-500", action: () => run(() => engineApi.release({ level: "major" }), "Release Major") },
            { label: "Release + Tag", desc: "Bump minor + git tag + push", icon: FileText, color: "from-indigo-500 to-violet-500", action: () => run(() => engineApi.release({ level: "minor", tag: true }), "Release + Tag") },
            { label: "Changelog Only", desc: "Update CHANGELOG.md only", icon: FileText, color: "from-slate-500 to-zinc-500", action: () => run(() => engineApi.release({ level: "patch", changelogOnly: true }), "Changelog Only") },
            { label: "Release (Dry Run)", desc: "Preview version bump", icon: FileText, color: "from-gray-500 to-slate-500", action: () => run(() => engineApi.release({ level: "patch", dryRun: true }), "Release Dry Run") },
            { label: "Publish", desc: "Publish artifacts to registry", icon: FileText, color: "from-green-500 to-emerald-500", action: () => run(() => engineApi.publish(), "Publish") },
            { label: "Restore (Frozen)", desc: "CI mode — frozen lockfile", icon: RefreshCw, color: "from-cyan-500 to-sky-500", action: () => run(() => engineApi.restore({ frozen: true }), "Restore Frozen") },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.label} onClick={item.action}
                className="group flex flex-col p-4 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all text-left">
                <div className={`p-2 rounded-lg bg-gradient-to-br ${item.color} w-fit mb-2`}>
                  <Icon className="w-4 h-4 text-white" />
                </div>
                <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">{item.label}</div>
                <div className="text-xs text-[rgb(var(--text-muted))] mt-0.5">{item.desc}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Webhooks */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <Send className="w-4 h-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">
            Webhooks
          </h2>
        </div>
        <div className="rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] p-6 space-y-4">
          <p className="text-xs text-[rgb(var(--text-muted))]">
            Test webhook delivery by simulating an event. Enter the event type and optional target URL.
          </p>
          <div className="flex gap-3 flex-wrap">
            <div className="flex-1 min-w-[180px]">
              <label className="text-xs text-[rgb(var(--text-muted))] mb-1 block">Event Type</label>
              <select value={webhookEvent} onChange={e => setWebhookEvent(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:ring-1 focus:ring-sky-500/50">
                {["tenant.created","tenant.updated","tenant.deleted","subscription.created","subscription.cancelled","customer_account.created","customer_account.updated","customer_account.deleted","customer_account.blocked","customer_account.unblocked","customer_account.invited","user.created","user.updated","user.deleted","user.blocked","user.unblocked","user.invited","invoice.paid","feature.toggled"].map(e =>
                  <option key={e} value={e}>{e}</option>
                )}
              </select>
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="text-xs text-[rgb(var(--text-muted))] mb-1 block">Target URL (optional)</label>
              <input value={webhookUrl} onChange={e => setWebhookUrl(e.target.value)}
                placeholder="https://webhook.site/..."
                className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:ring-1 focus:ring-sky-500/50"
              />
            </div>
            <div className="flex items-end">
              <button onClick={() => run(() => engineApi.testWebhook(webhookEvent, webhookUrl || undefined), `Webhook: ${webhookEvent}`)}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-500 text-white text-sm font-semibold hover:from-sky-600 hover:to-blue-600 transition-all">
                Send Test
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Rebrand */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <Wrench className="w-4 h-4 text-pink-400" />
          <h2 className="text-sm font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">
            Rebrand
          </h2>
        </div>
        <div className="rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] p-6 space-y-4">
          <p className="text-xs text-[rgb(var(--text-muted))]">
            Rename the entire platform (namespaces, configs, package names). Always preview with Dry Run first.
          </p>
          <div className="flex gap-3">
            <input
              id="rebrand-name"
              type="text"
              placeholder="New brand name"
              className="flex-1 px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:ring-1 focus:ring-pink-500/50"
            />
            <button
              onClick={() => {
                const name = (document.getElementById("rebrand-name") as HTMLInputElement)?.value;
                if (name) run(() => engineApi.rebrand(name, { dryRun: true }), `Rebrand Dry Run → ${name}`);
              }}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-slate-500 to-zinc-500 text-white text-sm font-semibold hover:from-slate-600 hover:to-zinc-600 transition-all"
            >
              Dry Run
            </button>
            <button
              onClick={() => {
                const name = (document.getElementById("rebrand-name") as HTMLInputElement)?.value;
                if (!name) { return; }
                setRebrandTarget(name);
              }}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-pink-500 to-rose-500 text-white text-sm font-semibold hover:from-pink-600 hover:to-rose-600 transition-all"
            >
              Rebrand
            </button>
          </div>
        </div>
      </section>

      {/* Rebrand Confirmation Dialog */}
      <ConfirmationDialog
        open={!!rebrandTarget}
        onClose={() => setRebrandTarget(null)}
        onConfirm={() => {
          if (rebrandTarget) {
            run(() => engineApi.rebrand(rebrandTarget, { confirm: true }), `Rebrand → ${rebrandTarget}`);
            setRebrandTarget(null);
          }
        }}
        severity="critical"
        title={`Rebrand to "${rebrandTarget}"`}
        description={<>You are about to <strong className="text-red-400">rebrand the entire platform</strong> to <strong className="text-[rgb(var(--text-primary))]">&quot;{rebrandTarget}&quot;</strong>. This modifies hundreds of files across the codebase.</>}
        consequences={[
          "Rename all C# namespaces and assembly names",
          "Update package.json, .sln, and .csproj files",
          "Modify appsettings.json, docker-compose, and CI configs",
          "Update frontend branding references",
          "Run a Dry Run first to preview changes",
        ]}
        confirmText={rebrandTarget ?? ""}
        confirmLabel="Rebrand Platform"
      />
    </div>
  );
}
