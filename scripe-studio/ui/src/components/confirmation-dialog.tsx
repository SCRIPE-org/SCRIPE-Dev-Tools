"use client";

import { useState, useCallback, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle, ShieldAlert, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────

export type ConfirmationSeverity = "critical" | "warning" | "info";

export interface ConfirmationDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  severity: ConfirmationSeverity;
  title: string;
  description: string | ReactNode;
  /** Bullet points explaining what will happen */
  consequences?: string[];
  /** For critical severity — the exact string the user must type to proceed */
  confirmText?: string;
  /** Label for the confirm button (default: derived from severity) */
  confirmLabel?: string;
  /** Label for the cancel button (default: "Cancel") */
  cancelLabel?: string;
  /** Loading state for the confirm button */
  loading?: boolean;
}

const SEVERITY_CONFIG: Record<ConfirmationSeverity, {
  icon: typeof AlertTriangle;
  iconBg: string;
  iconColor: string;
  buttonBg: string;
  buttonHover: string;
  borderColor: string;
  accentColor: string;
  defaultLabel: string;
}> = {
  critical: {
    icon: ShieldAlert,
    iconBg: "bg-red-500/10",
    iconColor: "text-red-400",
    buttonBg: "bg-red-600 hover:bg-red-700",
    buttonHover: "hover:bg-red-700",
    borderColor: "border-red-500/30",
    accentColor: "text-red-400",
    defaultLabel: "Delete",
  },
  warning: {
    icon: AlertTriangle,
    iconBg: "bg-amber-500/10",
    iconColor: "text-amber-400",
    buttonBg: "bg-amber-600 hover:bg-amber-700",
    buttonHover: "hover:bg-amber-700",
    borderColor: "border-amber-500/30",
    accentColor: "text-amber-400",
    defaultLabel: "Confirm",
  },
  info: {
    icon: Info,
    iconBg: "bg-blue-500/10",
    iconColor: "text-blue-400",
    buttonBg: "bg-blue-600 hover:bg-blue-700",
    buttonHover: "hover:bg-blue-700",
    borderColor: "border-blue-500/30",
    accentColor: "text-blue-400",
    defaultLabel: "Proceed",
  },
};

// ─── Component ────────────────────────────────────────────────────

export function ConfirmationDialog({
  open,
  onClose,
  onConfirm,
  severity,
  title,
  description,
  consequences,
  confirmText,
  confirmLabel,
  cancelLabel = "Cancel",
  loading = false,
}: ConfirmationDialogProps) {
  const [typedText, setTypedText] = useState("");
  const config = SEVERITY_CONFIG[severity];
  const Icon = config.icon;
  const label = confirmLabel ?? config.defaultLabel;

  // For critical severity, the user must type the confirmText exactly
  const isCritical = severity === "critical" && confirmText;
  const canConfirm = isCritical ? typedText === confirmText : true;

  const handleConfirm = useCallback(() => {
    if (!canConfirm || loading) return;
    onConfirm();
    setTypedText("");
  }, [canConfirm, loading, onConfirm]);

  const handleClose = useCallback(() => {
    if (loading) return;
    setTypedText("");
    onClose();
  }, [loading, onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={handleClose}
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 10 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              "bg-[rgb(var(--surface-raised))] border rounded-2xl p-6 max-w-md w-full mx-4 shadow-2xl",
              config.borderColor
            )}
          >
            {/* Header */}
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center shrink-0", config.iconBg)}>
                  <Icon className={cn("w-5 h-5", config.iconColor)} />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">
                    {title}
                  </h3>
                  <p className={cn("text-[10px] font-medium uppercase tracking-wider mt-0.5", config.accentColor)}>
                    {severity === "critical" ? "Destructive Action" : severity === "warning" ? "Warning" : "Confirmation"}
                  </p>
                </div>
              </div>
              <button
                onClick={handleClose}
                disabled={loading}
                className="p-1.5 rounded-lg hover:bg-[rgb(var(--surface-hover))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] transition-colors disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Description */}
            <div className="text-xs text-[rgb(var(--text-secondary))] leading-relaxed mb-4">
              {typeof description === "string" ? <p>{description}</p> : description}
            </div>

            {/* Consequences List */}
            {consequences && consequences.length > 0 && (
              <div className={cn(
                "rounded-xl p-3 mb-4 border",
                severity === "critical"
                  ? "bg-red-500/5 border-red-500/15"
                  : severity === "warning"
                    ? "bg-amber-500/5 border-amber-500/15"
                    : "bg-blue-500/5 border-blue-500/15"
              )}>
                <p className="text-[10px] font-medium text-[rgb(var(--text-muted))] uppercase tracking-wider mb-2">
                  This action will:
                </p>
                <ul className="space-y-1.5">
                  {consequences.map((item, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-[rgb(var(--text-secondary))]">
                      <span className={cn("mt-0.5 w-1.5 h-1.5 rounded-full shrink-0",
                        severity === "critical" ? "bg-red-400" : severity === "warning" ? "bg-amber-400" : "bg-blue-400"
                      )} />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Critical: Type to confirm */}
            {isCritical && (
              <div className="mb-4">
                <label className="text-xs text-[rgb(var(--text-muted))] mb-1.5 block">
                  Type <span className="font-mono font-semibold text-red-400">{confirmText}</span> to confirm:
                </label>
                <input
                  type="text"
                  value={typedText}
                  onChange={(e) => setTypedText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && canConfirm && handleConfirm()}
                  placeholder={confirmText}
                  autoFocus
                  className={cn(
                    "w-full px-3 py-2.5 rounded-xl text-sm font-mono transition-all",
                    "bg-[rgb(var(--bg-inset))] border text-[rgb(var(--text-primary))]",
                    "placeholder:text-[rgb(var(--text-muted))]/30 focus:outline-none",
                    typedText === confirmText
                      ? "border-green-500/50 ring-1 ring-green-500/20"
                      : typedText.length > 0
                        ? "border-red-500/30"
                        : "border-[rgb(var(--border-subtle))] focus:border-red-500/30"
                  )}
                />
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-2 justify-end">
              <button
                onClick={handleClose}
                disabled={loading}
                className="px-4 py-2.5 rounded-xl text-xs font-medium text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--surface-hover))] transition-colors disabled:opacity-50 cursor-pointer"
              >
                {cancelLabel}
              </button>
              <button
                onClick={handleConfirm}
                disabled={!canConfirm || loading}
                className={cn(
                  "px-4 py-2.5 rounded-xl text-xs font-semibold text-white transition-all cursor-pointer",
                  "disabled:opacity-30 disabled:cursor-not-allowed",
                  canConfirm ? config.buttonBg : "bg-[rgb(var(--surface-elevated))] text-[rgb(var(--text-muted))]"
                )}
              >
                {loading ? (
                  <span className="flex items-center gap-2">
                    <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Processing...
                  </span>
                ) : label}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}

// ─── Hook: useConfirmation ────────────────────────────────────────

interface UseConfirmationOptions {
  severity: ConfirmationSeverity;
  title: string;
  description: string | ReactNode;
  consequences?: string[];
  /** For critical severity — the exact string the user must type */
  confirmText?: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
}

interface UseConfirmationReturn {
  /** Call this to open the dialog */
  requestConfirmation: () => void;
  /** Spread these props onto <ConfirmationDialog /> */
  dialogProps: ConfirmationDialogProps;
}

export function useConfirmation(options: UseConfirmationOptions): UseConfirmationReturn {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const requestConfirmation = useCallback(() => setOpen(true), []);

  const handleConfirm = useCallback(async () => {
    setLoading(true);
    try {
      await options.onConfirm();
    } finally {
      setLoading(false);
      setOpen(false);
    }
  }, [options]);

  return {
    requestConfirmation,
    dialogProps: {
      open,
      onClose: () => setOpen(false),
      onConfirm: handleConfirm,
      severity: options.severity,
      title: options.title,
      description: options.description,
      consequences: options.consequences,
      confirmText: options.confirmText,
      confirmLabel: options.confirmLabel,
      loading,
    },
  };
}
