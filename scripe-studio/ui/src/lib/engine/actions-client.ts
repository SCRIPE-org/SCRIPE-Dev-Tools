// ─── Actions Client ──────────────────────────────────────────────
// Build, dev, start, test, quality, docker, and devops actions.
import { request } from "./http";

export const actionsClient = {
  // Build
  buildBackend: () => request<{ id: string }>("/actions/build-backend", { method: "POST" }),
  buildFrontend: () => request<{ id: string }>("/actions/build-frontend", { method: "POST" }),
  buildAll: () => request<{ id: string }>("/actions/build-all", { method: "POST" }),
  buildCli: () => request<{ id: string }>("/actions/build-cli", { method: "POST" }),

  // Dev servers
  devFrontend: () => request<{ id: string }>("/actions/dev-frontend", { method: "POST" }),
  devBackend: (options?: { env?: string }) =>
    request<{ id: string }>("/actions/dev-backend", { method: "POST", body: JSON.stringify(options ?? {}) }),
  devAll: (options?: { env?: string }) =>
    request<{ id: string }>("/actions/dev-all", { method: "POST", body: JSON.stringify(options ?? {}) }),

  // Production servers
  startFrontend: (options?: { port?: number }) =>
    request<{ id: string }>("/actions/start-frontend", { method: "POST", body: JSON.stringify(options ?? {}) }),
  startBackend: (options?: { published?: boolean; env?: string }) =>
    request<{ id: string }>("/actions/start-backend", { method: "POST", body: JSON.stringify(options ?? {}) }),
  startAll: (options?: { published?: boolean; port?: number; env?: string }) =>
    request<{ id: string }>("/actions/start-all", { method: "POST", body: JSON.stringify(options ?? {}) }),

  // Quality
  seed: (options?: { dev?: boolean; module?: string; reset?: boolean; env?: string }) =>
    request<{ id: string }>("/actions/seed", { method: "POST", body: JSON.stringify(options ?? {}) }),
  check: (options?: { quick?: boolean; fix?: boolean; json?: boolean }) =>
    request<{ id: string }>("/actions/check", { method: "POST", body: JSON.stringify(options ?? {}) }),
  doctor: (options?: { full?: boolean; json?: boolean }) =>
    request<{ id: string }>("/actions/doctor", { method: "POST", body: JSON.stringify(options ?? {}) }),
  lint: (options?: { fix?: boolean; target?: string }) =>
    request<{ id: string }>("/actions/lint", { method: "POST", body: JSON.stringify(options ?? {}) }),
  format: () => request<{ id: string }>("/actions/format", { method: "POST" }),
  formatCheck: () => request<{ id: string }>("/actions/format-check", { method: "POST" }),
  install: () => request<{ id: string }>("/actions/install", { method: "POST" }),
  restore: (options?: { frozen?: boolean }) =>
    request<{ id: string }>("/actions/restore", { method: "POST", body: JSON.stringify(options ?? {}) }),
  audit: (options?: { target?: string; fix?: boolean }) =>
    request<{ id: string }>("/actions/audit", { method: "POST", body: JSON.stringify(options ?? {}) }),
  healthCheck: (options?: { ready?: boolean; watch?: boolean; url?: string }) =>
    request<{ id: string }>("/actions/health-check", { method: "POST", body: JSON.stringify(options ?? {}) }),
  analyze: (target?: string) =>
    request<{ id: string }>("/actions/analyze", { method: "POST", body: JSON.stringify({ target }) }),
  clean: (options?: { deep?: boolean; dryRun?: boolean }) =>
    request<{ id: string }>("/actions/clean", { method: "POST", body: JSON.stringify(options ?? {}) }),

  // Rebrand & Sync
  rebrand: (name: string, options?: { prefix?: string; domain?: string; skipRename?: boolean; confirm?: boolean; dryRun?: boolean }) =>
    request<{ id: string }>("/actions/rebrand", { method: "POST", body: JSON.stringify({ name, ...options }) }),
  syncApi: (swaggerUrl: string, module: string) =>
    request<{ id: string }>("/actions/sync-api", { method: "POST", body: JSON.stringify({ swaggerUrl, module }) }),
  storybook: (options?: { build?: boolean; port?: number }) =>
    request<{ id: string }>("/actions/storybook", { method: "POST", body: JSON.stringify(options ?? {}) }),
  viewLogs: (options?: { target?: string; level?: string; service?: string; since?: string }) =>
    request<{ id: string }>("/actions/logs", { method: "POST", body: JSON.stringify(options ?? {}) }),
  dockerAction: (action: string, services?: string[], flags?: string[]) =>
    request<{ id: string }>(`/actions/docker/${action}`, { method: "POST", body: JSON.stringify({ services, flags }) }),

  // Testing
  runTests: (options?: { target?: string; coverage?: boolean; watch?: boolean }) =>
    request<{ id: string }>("/actions/test", { method: "POST", body: JSON.stringify(options ?? {}) }),
  runE2e: (options?: { headed?: boolean; ui?: boolean; debug?: boolean; updateSnapshots?: boolean; file?: string }) =>
    request<{ id: string }>("/actions/e2e", { method: "POST", body: JSON.stringify(options ?? {}) }),

  // Release & DevOps
  release: (options: { level: string; tag?: boolean; dryRun?: boolean; changelogOnly?: boolean }) =>
    request<{ id: string }>("/actions/release", { method: "POST", body: JSON.stringify(options) }),
  benchmark: (url?: string, opts?: { rps?: string; duration?: string }) =>
    request<{ id: string }>("/actions/benchmark", { method: "POST", body: JSON.stringify({ url, ...opts }) }),
  generateChangelog: (since?: string) =>
    request<{ id: string }>("/actions/changelog", { method: "POST", body: JSON.stringify({ since }) }),
  publish: (target?: string) =>
    request<{ id: string }>("/actions/publish", { method: "POST", body: JSON.stringify({ target }) }),
  initContributor: () => request<{ id: string }>("/actions/init-contributor", { method: "POST" }),
  generateReport: (format?: string) =>
    request<{ id: string }>("/actions/report", { method: "POST", body: JSON.stringify({ format }) }),
  generateCiPipeline: (provider?: string) =>
    request<{ id: string }>("/actions/ci-pipeline", { method: "POST", body: JSON.stringify({ provider }) }),
  upgradeCli: () => request<{ id: string }>("/actions/upgrade", { method: "POST" }),

  // DX
  searchCodebase: (query: string, scope?: string) =>
    request<{ id: string }>("/actions/search", { method: "POST", body: JSON.stringify({ query, scope }) }),
  trace: (port?: number) =>
    request<{ id: string }>("/actions/trace", { method: "POST", body: JSON.stringify({ port }) }),
};
