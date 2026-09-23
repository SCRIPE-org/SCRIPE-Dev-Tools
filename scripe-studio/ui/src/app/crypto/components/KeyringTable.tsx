"use client";

import { ShieldCheck, Key, Clock } from "lucide-react";

export interface KeyringEntry {
  id: number;
  status: "Active" | "Retained" | "Revoked";
  algorithm: string;
  createdUtc: string;
  fingerprint: string;
}

interface KeyringTableProps {
  entries: KeyringEntry[];
  activeKeyId: number;
  onRotate?: () => void;
  isRotating?: boolean;
}

export function KeyringTable({ entries, activeKeyId, onRotate, isRotating }: KeyringTableProps) {
  return (
    <div className="glass-card p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white shrink-0 shadow-sm">
            <Key className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[rgb(var(--text-primary))]">
              Platform Root Keyring
            </h2>
            <p className="text-xs text-[rgb(var(--text-muted))] mt-0.5">
              Historical and active AES-256-GCM root keys used for tenant key derivation and decryption.
            </p>
          </div>
        </div>
        <button
          onClick={onRotate}
          disabled={isRotating}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-600 text-white font-medium text-xs hover:from-blue-600 hover:to-indigo-700 shadow-sm transition-all disabled:opacity-50"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          {isRotating ? "Rotating Key..." : "Rotate Platform Key"}
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))]">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-inset))]/60 text-[rgb(var(--text-muted))] font-semibold uppercase tracking-wider text-[10px]">
              <th className="py-3 px-4">Key ID</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Algorithm</th>
              <th className="py-3 px-4">Key Material</th>
              <th className="py-3 px-4">Created Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgb(var(--border-subtle))]/40">
            {entries.map((key) => {
              const isActive = key.id === activeKeyId;
              return (
                <tr key={key.id} className="hover:bg-[rgb(var(--bg-surface-hover))] transition-colors">
                  <td className="py-3 px-4 font-mono font-semibold text-[rgb(var(--text-primary))]">
                    #{key.id}
                  </td>
                  <td className="py-3 px-4">
                    {isActive ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/20">
                        <span className="status-dot status-dot-running" />
                        Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium text-[rgb(var(--text-muted))] bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))]">
                        <span className="status-dot status-dot-stopped" />
                        Retained
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-[rgb(var(--text-secondary))]">
                    {key.algorithm}
                  </td>
                  <td className="py-3 px-4">
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[rgb(var(--bg-inset))] text-cyan-400 border border-[rgb(var(--border-subtle))]">
                      {key.fingerprint}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs text-[rgb(var(--text-muted))]">
                    <span className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-[rgb(var(--text-muted))]" />
                      {new Date(key.createdUtc).toLocaleString()}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
