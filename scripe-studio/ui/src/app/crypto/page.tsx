"use client";

import { useEffect, useState, useCallback } from "react";
import { motion } from "framer-motion";
import { Shield, Key, Layers, Cpu, Database } from "lucide-react";
import { useRunCommand } from "@/hooks/use-run-command";
import { engineApi } from "@/lib/engine-client";
import { KeyringTable, type KeyringEntry } from "./components/KeyringTable";
import { RewrapJobMonitor } from "./components/RewrapJobMonitor";

export default function CryptoStudioPage() {
  const { run } = useRunCommand();
  const [keyring, setKeyring] = useState<KeyringEntry[]>([]);
  const [activeKeyId, setActiveKeyId] = useState(1);
  const [wireFormat, setWireFormat] = useState("Magic Frame v2");
  const [recordCount, setRecordCount] = useState(0);
  const [dbProvider, setDbProvider] = useState("PostgreSql");
  const [isRotating, setIsRotating] = useState(false);
  const [isRewrapping, setIsRewrapping] = useState(false);

  const fetchStatus = useCallback(async () => {
    try {
      const data = await engineApi.getCryptoStatus();
      if (data?.platform) {
        setActiveKeyId(data.platform.activeKeyId);
        setWireFormat(data.platform.wireFormat || "Magic Frame v2");
        setKeyring(data.platform.keyring.map((k) => ({
          id: k.id,
          status: k.status,
          algorithm: data.platform.algorithm || "AES-256-GCM + HKDF-SHA256",
          createdUtc: k.createdUtc,
          fingerprint: k.materialMasked,
        })));
      }
      if (data?.dbStats) {
        setRecordCount(data.dbStats.recordCount || 0);
        setDbProvider(data.dbStats.provider || "PostgreSql");
      }
    } catch {}
  }, []);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  const handleRotatePlatformKey = async () => {
    setIsRotating(true);
    try {
      await run(
        () => engineApi.executeCommand("scripe", ["crypto", "rotate", "--platform"]),
        "Rotate Platform Key"
      );
      await fetchStatus();
    } finally {
      setIsRotating(false);
    }
  };

  const handleStartRewrap = async () => {
    setIsRewrapping(true);
    try {
      await run(
        () => engineApi.executeCommand("scripe", ["crypto", "rewrap", "--batch", "500"]),
        "Database Rewrap Migration"
      );
      await fetchStatus();
    } finally {
      setIsRewrapping(false);
    }
  };

  return (
    <div className="page-container">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs text-[rgb(var(--text-muted))] mb-1">
            <span>Infrastructure</span>
            <span>/</span>
            <span className="text-[rgb(var(--text-primary))] font-medium">Cryptography</span>
          </div>
          <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))] flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-linear-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white shadow-sm">
              <Shield className="h-4 w-4" />
            </div>
            Cryptographic Operations & Migration
          </h1>
          <p className="text-sm text-[rgb(var(--text-secondary))] mt-1 max-w-3xl">
            Live key lifecycle management, multi-version platform keyring, and zero-downtime database rewrap engine for Custom Fields.
          </p>
        </div>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="glass-card p-5 flex items-start gap-3.5 transition-all hover:border-blue-500/40"
        >
          <div className="w-10 h-10 rounded-xl bg-linear-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white shrink-0 shadow-sm">
            <Key className="h-5 w-5" />
          </div>
          <div>
            <span className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider block">Active Key</span>
            <div className="text-xl font-bold text-[rgb(var(--text-primary))] mt-0.5">Key #{activeKeyId}</div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400 font-medium mt-1">
              <span className="status-dot status-dot-running" /> Platform Root Active
            </span>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="glass-card p-5 flex items-start gap-3.5 transition-all hover:border-cyan-500/40"
        >
          <div className="w-10 h-10 rounded-xl bg-linear-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-white shrink-0 shadow-sm">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <span className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider block">Wire Protocol</span>
            <div className="text-xl font-bold text-[rgb(var(--text-primary))] mt-0.5">{wireFormat}</div>
            <span className="inline-block text-[11px] font-mono text-[rgb(var(--text-muted))] mt-1 px-1.5 py-0.5 rounded bg-[rgb(var(--bg-inset))]">
              0x02 + AAD Binding
            </span>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          className="glass-card p-5 flex items-start gap-3.5 transition-all hover:border-violet-500/40"
        >
          <div className="w-10 h-10 rounded-xl bg-linear-to-br from-violet-500 to-purple-600 flex items-center justify-center text-white shrink-0 shadow-sm">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <span className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider block">Tenant Keys</span>
            <div className="text-xl font-bold text-[rgb(var(--text-primary))] mt-0.5">BYOK Derived</div>
            <span className="inline-block text-[11px] font-mono text-[rgb(var(--text-muted))] mt-1 px-1.5 py-0.5 rounded bg-[rgb(var(--bg-inset))]">
              HKDF-SHA256
            </span>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="glass-card p-5 flex items-start gap-3.5 transition-all hover:border-emerald-500/40"
        >
          <div className="w-10 h-10 rounded-xl bg-linear-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white shrink-0 shadow-sm">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <span className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider block">Live Database</span>
            <div className="text-xl font-bold text-[rgb(var(--text-primary))] mt-0.5">{recordCount.toLocaleString()} Rows</div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400 font-medium mt-1">
              <span className="status-dot status-dot-running" /> {dbProvider} Connected
            </span>
          </div>
        </motion.div>
      </div>

      {/* Main Sections */}
      <div className="space-y-6">
        <KeyringTable
          entries={keyring}
          activeKeyId={activeKeyId}
          onRotate={handleRotatePlatformKey}
          isRotating={isRotating}
        />

        <RewrapJobMonitor
          totalRecords={recordCount}
          rewrappedRecords={0}
          activeBatchSize={500}
          onStartRewrap={handleStartRewrap}
          isRunning={isRewrapping}
        />
      </div>
    </div>
  );
}
