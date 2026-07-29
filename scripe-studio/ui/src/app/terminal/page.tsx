"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { motion } from "framer-motion";
import {
  Terminal as TerminalIcon, Plus, X, Play, Square, WifiOff, Trash2, Loader2,
} from "lucide-react";
import { cn, stripAnsi } from "@/lib/utils";
import { engineApi, type RunningCommand, type CommandRecord } from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { toast } from "sonner";

interface TerminalTab {
  id: string;
  label: string;
  commandId?: string; // linked running command
  lines: string[];
  done: boolean;
  exitCode?: number;
  inputValue: string;
}

function classifyLine(line: string): string {
  if (line.startsWith("[stderr]") || line.startsWith("[error]")) return "text-red-400";
  if (line.includes("warning") || line.includes("WARN")) return "text-amber-400";
  if (line.includes("error") || line.includes("ERROR") || line.includes("FAIL")) return "text-red-400";
  if (line.includes("success") || line.includes("PASS") || line.includes("✓")) return "text-green-400";
  if (line.includes("info") || line.includes("INFO")) return "text-blue-400";
  return "text-[rgb(var(--text-secondary))]";
}

export default function TerminalPage() {
  const { connected, socket, enginePort, onCommandOutput } = useEngine({ enableSocket: true, pollInterval: 5_000 });
  const [tabs, setTabs] = useState<TerminalTab[]>([{
    id: "default",
    label: "Terminal 1",
    lines: [],
    done: false,
    inputValue: "",
  }]);
  const [activeTab, setActiveTab] = useState("default");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const autoScrollRef = useRef(true);
  const initializedRef = useRef(false);

  // ─── Load running commands as tabs on mount ─────────────────────
  useEffect(() => {
    if (!connected || initializedRef.current) return;
    initializedRef.current = true;

    const loadRunning = async () => {
      try {
        const running = await engineApi.getRunningCommands();
        if (running.length === 0) return;

        const newTabs: TerminalTab[] = running.map((cmd, i) => ({
          id: cmd.id,
          label: cmd.command.slice(0, 30),
          commandId: cmd.id,
          lines: [],
          done: false,
          inputValue: "",
        }));

        setTabs(prev => {
          // Keep default tab + add running tabs
          const existing = new Set(prev.map(t => t.id));
          const toAdd = newTabs.filter(t => !existing.has(t.id));
          return [...prev, ...toAdd];
        });

        // Fetch buffered output for each
        for (const cmd of running) {
          try {
            const out = await engineApi.getCommandOutput(cmd.id);
            setTabs(prev => prev.map(t =>
              t.id === cmd.id ? { ...t, lines: out.lines.map(stripAnsi) } : t
            ));
          } catch {}
        }

        if (running.length > 0) {
          setActiveTab(running[0].id);
        }
      } catch {}
    };

    loadRunning();
  }, [connected]);

  // ─── Listen for command output via WebSocket ────────────────────
  useEffect(() => {
    if (!socket) return;

    const handler = (data: { id: string; line: string; done?: boolean; exitCode?: number }) => {
      setTabs(prev => {
        // Find tab with this commandId
        let tab = prev.find(t => t.commandId === data.id);

        if (!tab) {
          // Auto-create tab for new commands
          const newTab: TerminalTab = {
            id: data.id,
            label: `Command`,
            commandId: data.id,
            lines: [],
            done: false,
            inputValue: "",
          };
          tab = newTab;
          const updated = [...prev, newTab];
          // Set as active
          setTimeout(() => setActiveTab(data.id), 0);
          return updated.map(t => {
            if (t.id !== data.id) return t;
            const cleanLine = stripAnsi(data.line);
            const newLines = cleanLine ? [...t.lines, cleanLine] : t.lines;
            // Update label from first line
            const label = t.label === "Command" && cleanLine ? cleanLine.slice(0, 40) : t.label;
            return { ...t, lines: newLines.slice(-2000), done: !!data.done, exitCode: data.exitCode, label };
          });
        }

        return prev.map(t => {
          if (t.commandId !== data.id) return t;
          const cleanLine = stripAnsi(data.line);
          const newLines = cleanLine ? [...t.lines, cleanLine] : t.lines;
          return { ...t, lines: newLines.slice(-2000), done: !!data.done, exitCode: data.exitCode };
        });
      });
    };

    socket.on("command:output", handler);
    return () => { socket.off("command:output", handler); };
  }, [socket]);

  // Auto-scroll to bottom
  useEffect(() => {
    if (autoScrollRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [tabs, activeTab]);

  const handleScroll = () => {
    if (!scrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    autoScrollRef.current = scrollHeight - scrollTop - clientHeight < 50;
  };

  const currentTab = tabs.find(t => t.id === activeTab) ?? tabs[0];

  const executeInTab = async (input: string) => {
    if (!input.trim() || !connected) return;

    const parts = input.trim().split(/\s+/);
    const command = parts[0];
    const args = parts.slice(1);

    // Add the command line to output
    setTabs(prev => prev.map(t =>
      t.id === activeTab ? { ...t, lines: [...t.lines, `$ ${input}`], done: false, inputValue: "" } : t
    ));

    try {
      const { id } = await engineApi.executeCommand(command, args);
      // Link this tab to the command
      setTabs(prev => prev.map(t =>
        t.id === activeTab ? { ...t, commandId: id, label: input.slice(0, 30) } : t
      ));
    } catch (err: any) {
      setTabs(prev => prev.map(t =>
        t.id === activeTab ? { ...t, lines: [...t.lines, `[error] ${err.message}`], done: true } : t
      ));
      toast.error(err.message);
    }
  };

  const addTab = () => {
    const id = `tab-${Date.now()}`;
    const num = tabs.length + 1;
    setTabs(prev => [...prev, { id, label: `Terminal ${num}`, lines: [], done: false, inputValue: "" }]);
    setActiveTab(id);
  };

  const closeTab = (tabId: string) => {
    if (tabs.length <= 1) return;
    setTabs(prev => {
      const next = prev.filter(t => t.id !== tabId);
      if (activeTab === tabId && next.length > 0) {
        setActiveTab(next[next.length - 1].id);
      }
      return next;
    });
  };

  const killActive = async () => {
    if (!currentTab?.commandId) return;
    try {
      await engineApi.killCommand(currentTab.commandId);
      toast.success("Command killed");
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const [history, setHistory] = useState<CommandRecord[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  const loadHistory = async () => {
    if (!connected) return;
    try {
      const h = await engineApi.getCommandHistory();
      setHistory(h);
      setShowHistory(true);
    } catch (err: any) { toast.error(err.message); }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-56px)] animate-fade-in">
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-3 border-b border-[rgb(var(--border-subtle))]">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-green-500 to-emerald-600 flex items-center justify-center">
          <TerminalIcon className="w-4 h-4 text-white" />
        </div>
        <div>
          <h1 className="text-lg font-bold text-[rgb(var(--text-primary))]">Terminal</h1>
          <p className="text-[10px] text-[rgb(var(--text-muted))]">
            {connected ? "Connected" : `Engine offline (port ${enginePort})`}
          </p>
        </div>
        <div className="ml-auto flex gap-1">
          <button onClick={loadHistory} title="Command History"
            className="p-2 rounded-lg hover:bg-[rgb(var(--surface-hover))] text-[rgb(var(--text-muted))] transition-all cursor-pointer">
            <Play className="w-4 h-4 rotate-180" />
          </button>
          {currentTab?.commandId && !currentTab.done && (
            <button onClick={killActive} title="Kill command"
              className="p-2 rounded-lg hover:bg-red-500/10 text-red-400 transition-all cursor-pointer">
              <Square className="w-4 h-4" />
            </button>
          )}
          <button onClick={() => setTabs(prev => prev.map(t => t.id === activeTab ? { ...t, lines: [] } : t))}
            title="Clear output"
            className="p-2 rounded-lg hover:bg-[rgb(var(--surface-hover))] text-[rgb(var(--text-muted))] transition-all cursor-pointer">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Command History Panel */}
      {showHistory && (
        <div className="px-4 py-2 bg-[rgb(var(--bg-base))] border-b border-[rgb(var(--border-subtle))] max-h-40 overflow-y-auto">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-semibold text-[rgb(var(--text-muted))] uppercase">Command History</span>
            <button onClick={() => setShowHistory(false)} className="text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))]">
              <X className="w-3 h-3" />
            </button>
          </div>
          {history.length === 0 ? (
            <p className="text-xs text-[rgb(var(--text-muted))]">No history</p>
          ) : (
            history.map((rec, i) => (
              <button key={i} onClick={() => {
                const fullCmd = [rec.command, ...(rec.args ?? [])].join(" ");
                setTabs(prev => prev.map(t => t.id === activeTab ? { ...t, inputValue: fullCmd } : t));
                setShowHistory(false);
                inputRef.current?.focus();
              }}
                className="w-full text-left px-2 py-1 text-xs font-mono text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--surface-hover))] rounded transition-colors cursor-pointer flex items-center justify-between">
                <span>$ {rec.command} {(rec.args ?? []).join(" ")}</span>
                <span className={cn("text-[9px] px-1.5 py-0.5 rounded", rec.status === "success" ? "text-green-400 bg-green-500/10" : rec.status === "failed" ? "text-red-400 bg-red-500/10" : "text-blue-400 bg-blue-500/10")}>{rec.status}</span>
              </button>
            ))
          )}
        </div>
      )}

      {/* Connection Warning */}
      {!connected && (
        <div className="flex items-center gap-3 px-6 py-2 bg-amber-500/10 border-b border-amber-500/20">
          <WifiOff className="w-3.5 h-3.5 text-amber-400" />
          <p className="text-xs text-amber-300">Engine offline — start it on port {enginePort}</p>
        </div>
      )}

      {/* Tab Bar */}
      <div className="flex items-center gap-0.5 px-4 py-1.5 bg-[rgb(var(--bg-inset))] border-b border-[rgb(var(--border-subtle))] overflow-x-auto">
        {tabs.map(tab => (
          <div key={tab.id}
            className={cn(
              "flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-t-lg text-xs font-medium transition-all cursor-pointer group min-w-0",
              activeTab === tab.id
                ? "bg-[rgb(var(--bg-surface))] text-[rgb(var(--text-primary))] border border-b-0 border-[rgb(var(--border-subtle))]"
                : "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
            )}
            onClick={() => setActiveTab(tab.id)}>
            {tab.commandId && !tab.done && (
              <Loader2 className="w-3 h-3 text-green-400 animate-spin shrink-0" />
            )}
            {tab.commandId && tab.done && (
              <span className={cn("w-2 h-2 rounded-full shrink-0", tab.exitCode === 0 ? "bg-green-400" : "bg-red-400")} />
            )}
            <span className="truncate max-w-[120px]">{tab.label}</span>
            {tabs.length > 1 && (
              <button data-close-tab
                onClick={e => { e.stopPropagation(); closeTab(tab.id); }}
                className="p-0.5 rounded hover:bg-[rgb(var(--surface-hover))] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        ))}
        <button data-add-tab onClick={addTab}
          className="p-1.5 rounded-lg hover:bg-[rgb(var(--surface-hover))] text-[rgb(var(--text-muted))] transition-all cursor-pointer"
          title="New tab (Ctrl+T)">
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Output Area */}
      <div ref={scrollRef} onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-4 font-mono text-xs leading-relaxed bg-[rgb(var(--bg-inset))]">
        {currentTab.lines.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-[rgb(var(--text-muted))]">
            <TerminalIcon className="w-12 h-12 opacity-10 mb-3" />
            <p className="text-sm">Type a command below to start</p>
            <p className="text-[10px] mt-1">Try: scripe info, scripe doctor, scripe build backend</p>
          </div>
        ) : (
          currentTab.lines.map((line, i) => (
            <div key={i} className={cn("whitespace-pre-wrap break-all", classifyLine(line))}>
              {line}
            </div>
          ))
        )}
        {currentTab.done && currentTab.exitCode !== undefined && (
          <div className={cn("mt-2 pt-2 border-t border-[rgb(var(--border-subtle))]",
            currentTab.exitCode === 0 ? "text-green-400" : "text-red-400")}>
            Process exited with code {currentTab.exitCode}
          </div>
        )}
      </div>

      {/* Input Area */}
      <div className="flex items-center gap-2 px-4 py-3 border-t border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))]">
        <span className="text-green-400 font-mono text-sm font-bold shrink-0">$</span>
        <input
          ref={inputRef}
          data-terminal-input
          type="text"
          value={currentTab.inputValue}
          onChange={e => setTabs(prev => prev.map(t => t.id === activeTab ? { ...t, inputValue: e.target.value } : t))}
          onKeyDown={e => {
            if (e.key === "Enter") {
              executeInTab(currentTab.inputValue);
            }
          }}
          placeholder={connected ? "Enter command (e.g. scripe info)" : "Engine offline..."}
          disabled={!connected}
          className="flex-1 bg-transparent text-sm text-[rgb(var(--text-primary))] font-mono outline-none placeholder:text-[rgb(var(--text-muted))] disabled:opacity-50"
        />
        <button onClick={() => executeInTab(currentTab.inputValue)}
          disabled={!connected || !currentTab.inputValue.trim()}
          className="p-2 rounded-lg bg-green-500/10 text-green-400 hover:bg-green-500/20 disabled:opacity-30 transition-all cursor-pointer">
          <Play className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
