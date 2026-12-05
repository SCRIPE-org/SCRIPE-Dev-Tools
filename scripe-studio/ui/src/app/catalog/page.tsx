"use client";

import { useState, useCallback, useEffect } from "react";
import { Layers, RefreshCcw, ShieldCheck, AlertTriangle, Play, Eye, CheckCircle2, WifiOff } from "lucide-react";
import { engineApi } from "@/lib/engine-client";
import type { CatalogDiffReport, CatalogDomainDiff } from "@/lib/engine/catalog-client";
import { useEngine } from "@/hooks/use-engine";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { toast } from "sonner";

const ENVIRONMENTS = [
  { value: "development", label: "Development" },
  { value: "local", label: "Local" },
  { value: "production", label: "Production" },
];

export default function CatalogSyncPage() {
  const { connected } = useEngine({ pollInterval: 10_000 });
  const [env, setEnv] = useState("development");
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pruneOrphans, setPruneOrphans] = useState(false);
  const [confirmProdPrune, setConfirmProdPrune] = useState(false);
  const [report, setReport] = useState<CatalogDiffReport | null>(null);
  const [activeDomain, setActiveDomain] = useState<string>("permissions");
  const [filterKind, setFilterKind] = useState<"all" | "missing" | "modified" | "renamed" | "orphaned">("all");

  const loadDiff = useCallback(async () => {
    setLoading(true);
    try {
      const data = await engineApi.catalogDiff(env);
      setReport(data);
    } catch (err: any) {
      toast.error(err?.message || "Failed to inspect catalog diff");
    } finally {
      setLoading(false);
    }
  }, [env]);

  useEffect(() => {
    if (connected) {
      loadDiff();
    }
  }, [connected, loadDiff]);

  const executeSync = async (dryRun: boolean, prodConfirmText?: string) => {
    setSyncing(true);
    try {
      const res = await engineApi.catalogSync({
        env,
        dryRun,
        pruneOrphans,
        confirm: prodConfirmText,
      });
      setReport(res.after);
      toast.success(dryRun ? "Dry-run preview completed (no DB writes)." : "Essential catalog synchronized.");
    } catch (err: any) {
      toast.error(err?.message || "Catalog sync failed");
    } finally {
      setSyncing(false);
      setConfirmProdPrune(false);
    }
  };

  const selectedDomain: CatalogDomainDiff | undefined = report?.domains.find((d) => d.domain === activeDomain) ?? report?.domains[0];
  const visibleEntries = selectedDomain
    ? [
        ...(filterKind === "all" || filterKind === "missing" ? selectedDomain.missing : []),
        ...(filterKind === "all" || filterKind === "modified" ? selectedDomain.modified : []),
        ...(filterKind === "all" || filterKind === "renamed" ? selectedDomain.renamed : []),
        ...(filterKind === "all" || filterKind === "orphaned" ? selectedDomain.orphaned : []),
      ]
    : [];

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Layers className="h-6 w-6 text-emerald-500" />
            Essential Baseline Catalog Sync
          </h1>
          <p className="text-sm text-muted-foreground">
            Discover, compare, and safely reconcile permissions, super-admin & SCRIPE internal roles, features, editions, workspaces, and menus.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={env}
            onChange={(e) => setEnv(e.target.value)}
            className="rounded-md border border-border bg-background px-3 py-1.5 text-sm"
          >
            {ENVIRONMENTS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs">
            <input
              type="checkbox"
              checked={pruneOrphans}
              onChange={(e) => setPruneOrphans(e.target.checked)}
            />
            Prune orphans
          </label>

          <button
            onClick={loadDiff}
            disabled={!connected || loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            <RefreshCcw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh Diff
          </button>

          <button
            onClick={() => executeSync(true)}
            disabled={!connected || syncing}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            <Eye className="h-4 w-4" />
            Dry-Run
          </button>

          <button
            onClick={() => {
              if (env === "production" && pruneOrphans) {
                setConfirmProdPrune(true);
              } else {
                executeSync(false);
              }
            }}
            disabled={!connected || syncing}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            Sync Catalog
          </button>
        </div>
      </div>

      {!connected && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
          <WifiOff className="h-4 w-4" /> Studio Engine is offline. Start `scripe studio` to inspect live catalog drift.
        </div>
      )}

      {report && (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <div className="rounded-lg border border-border bg-card p-4">
              <div className="text-xs text-muted-foreground">Overall Parity ({report.environment})</div>
              <div className="mt-1 flex items-center gap-2 text-lg font-bold">
                {report.hasDrift ? (
                  <>
                    <AlertTriangle className="h-5 w-5 text-amber-500" />
                    {report.totalChanges} pending change(s)
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                    In Sync (0 drift)
                  </>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-card p-4">
              <div className="text-xs text-muted-foreground">SCRIPE Internal Role (`T_SCRIPE_SA`)</div>
              <div className="mt-1 text-lg font-bold">
                {report.scripeInternalHealth.internalRolePermissionCount} / {report.scripeInternalHealth.expectedEligiblePermissionCount}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-card p-4">
              <div className="text-xs text-muted-foreground">SCRIPE Tenant Permission Pool</div>
              <div className="mt-1 text-lg font-bold">
                {report.scripeInternalHealth.internalTenantPermissionCount} / {report.scripeInternalHealth.expectedEligiblePermissionCount}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-card p-4">
              <div className="text-xs text-muted-foreground">`SYSTEM_SUPER_ADMIN` & Subscription</div>
              <div className="mt-1 flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
                {report.scripeInternalHealth.systemSuperAdminPermissionCount}/{report.scripeInternalHealth.expectedSystemSuperAdminPermissionCount} ·{" "}
                {report.scripeInternalHealth.hasActiveLifetimeInternalSubscription ? "Lifetime Active" : "Sub Missing"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {report.domains.map((d) => {
              const delta = d.missingCount + d.modifiedCount + d.renamedCount + d.orphanedCount;
              return (
                <button
                  key={d.domain}
                  onClick={() => setActiveDomain(d.domain)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
                    activeDomain === d.domain ? "border-emerald-500 bg-emerald-500/15" : "border-border hover:bg-muted"
                  }`}
                >
                  {d.domain} ({d.dbActiveCount}/{d.codeCount}) {delta > 0 ? `• ${delta}` : "✓"}
                </button>
              );
            })}
          </div>

          {selectedDomain && (
            <div className="rounded-lg border border-border bg-card p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold">
                  {selectedDomain.domain} — +{selectedDomain.missingCount} missing · ~{selectedDomain.modifiedCount} modified · &gt;{selectedDomain.renamedCount} renamed · -{selectedDomain.orphanedCount} orphaned
                </div>
                <div className="flex gap-1.5">
                  {(["all", "missing", "modified", "renamed", "orphaned"] as const).map((k) => (
                    <button
                      key={k}
                      onClick={() => setFilterKind(k)}
                      className={`rounded px-2 py-1 text-xs ${
                        filterKind === k ? "bg-foreground text-background" : "border border-border"
                      }`}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </div>

              {visibleEntries.length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">No drift entries in this view.</div>
              ) : (
                <div className="max-h-96 overflow-auto rounded border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="p-2 font-semibold">Status</th>
                        <th className="p-2 font-semibold">Key</th>
                        <th className="p-2 font-semibold">Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleEntries.slice(0, 200).map((entry, idx) => (
                        <tr key={`${entry.key}-${idx}`} className="border-t border-border">
                          <td className="p-2 font-mono">{entry.status}</td>
                          <td className="p-2 font-mono">{entry.key}</td>
                          <td className="p-2 text-muted-foreground">{entry.details}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <ConfirmationDialog
        open={confirmProdPrune}
        onClose={() => setConfirmProdPrune(false)}
        severity="critical"
        title="Confirm Production Orphan Pruning"
        description='Type SYNC_PRODUCTION_PRUNE to confirm soft-retiring orphaned system rows in Production.'
        confirmText="SYNC_PRODUCTION_PRUNE"
        confirmLabel="Prune & Sync"
        onConfirm={() => executeSync(false, "SYNC_PRODUCTION_PRUNE")}
      />
    </div>
  );
}
