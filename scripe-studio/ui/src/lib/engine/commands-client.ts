// ─── Commands & Activity Client ──────────────────────────────────
import { request } from "./http";
import type { RunningCommand, CommandRecord, ActivityItem, CommandOutput } from "./types";

export const commandsClient = {
  executeCommand: (command: string, args?: string[], module?: string) =>
    request<{ id: string }>("/commands/execute", {
      method: "POST",
      body: JSON.stringify({ command, args, module }),
    }),
  killCommand: (id: string) =>
    request<{ success: boolean }>(`/commands/${id}/kill`, { method: "POST" }),
  getRunningCommands: () => request<RunningCommand[]>("/commands/running"),
  getCommandHistory: (limit = 20) => request<CommandRecord[]>(`/commands/history?limit=${limit}`),
  getCommandOutput: (id: string) => request<CommandOutput>(`/commands/${id}/output`),
  getActivity: (limit = 30) => request<ActivityItem[]>(`/activity?limit=${limit}`),
};
