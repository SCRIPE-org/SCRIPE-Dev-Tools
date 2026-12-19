/**
 * SCRIPE CLI — Actionable Error & Diagnostic Extractor
 *
 * Intelligently analyzes stdout/stderr from child processes (EF Core, MSBuild,
 * dotnet test, pnpm Vite / docs Turbopack) and translates raw compiler/database
 * exceptions into structured, actionable diagnostics with root causes,
 * code locations, and concrete remediation suggestions.
 */

import { stripAnsi } from "./terminal.js";
import type { DiagnosticOptions } from "../types.js";

export interface ActionableDiagnostic extends DiagnosticOptions {
  rawSnippet?: string;
}

export interface ErrorExtractorContext {
  module?: string;
  command?: string;
  provider?: string;
  projectPath?: string;
}

/**
 * Clean compiler and runtime noise from stack traces.
 */
function cleanStackLine(line: string): boolean {
  if (!line || !line.trim()) return false;
  if (/^Microsoft \(R\) Build Engine/i.test(line)) return false;
  if (/^Copyright \(C\) Microsoft/i.test(line)) return false;
  if (/^MSBuild version/i.test(line)) return false;
  if (/Determining projects to restore/i.test(line)) return false;
  return true;
}

/**
 * Extract an actionable diagnostic from raw stderr and stdout streams.
 */
export function extractActionableError(
  rawStderr: string,
  rawStdout: string,
  context: ErrorExtractorContext = {}
): ActionableDiagnostic {
  const combined = `${rawStderr || ""}\n${rawStdout || ""}`;
  const lines = combined
    .split("\n")
    .map((l) => stripAnsi(l).trim())
    .filter(cleanStackLine);

  const modName = context.module ? `[${context.module}]` : "";
  const provider = context.provider || "Database";

  // 1. Check for PostgreSQL / Npgsql specific errors
  const npgsqlMatch = combined.match(
    /(?:Npgsql\.(?:PostgresException|NpgsqlException)|NpgsqlException)(?:\s*\([^)]*\))?:\s*(?:[0-9A-Z]{5}:\s*)?([^\r\n]+)/i
  );
  if (npgsqlMatch) {
    const errorMsg = npgsqlMatch[1].trim();

    // Specific PostgreSQL sub-cases:
    if (/relation\s+["']?([^"'\s]+)["']?\s+already exists/i.test(errorMsg)) {
      const relMatch = errorMsg.match(/relation\s+["']?([^"'\s]+)["']?\s+already exists/i);
      const relation = relMatch ? relMatch[1] : "table";
      return {
        title: `PostgreSQL Object Conflict ${modName}`.trim(),
        location: context.projectPath,
        offense: `Database table/relation "${relation}" already exists in schema.`,
        suggestion: [
          `1. Check if the table was created manually or by another migration: scripe db status ${context.module ? `-m ${context.module}` : ""}`,
          `2. If baseline migration already exists, check __EFMigrationsHistory table.`,
          `3. Run migration with detailed logs: scripe db update ${context.module ? `-m ${context.module}` : ""} --show-errors`,
        ].join("\n"),
        rawSnippet: extractStackTraceSnippet(lines, "Npgsql"),
      };
    }

    if (/column\s+["']?([^"'\s]+)["']?\s+does not exist/i.test(errorMsg)) {
      return {
        title: `PostgreSQL Column Missing ${modName}`.trim(),
        location: context.projectPath,
        offense: errorMsg,
        suggestion: [
          `1. Check migration dependencies and schema version: scripe db status ${context.module ? `-m ${context.module}` : ""}`,
          `2. Check for un-migrated entity changes: scripe db diff ${context.module ? `-m ${context.module}` : ""}`,
          `3. Re-run isolated: scripe db update ${context.module ? `-m ${context.module}` : ""} --show-errors`,
        ].join("\n"),
        rawSnippet: extractStackTraceSnippet(lines, "Npgsql"),
      };
    }

    if (/password authentication failed|role\s+["']?[^"'\s]+["']?\s+does not exist/i.test(errorMsg)) {
      return {
        title: `PostgreSQL Authentication Failure ${modName}`.trim(),
        offense: errorMsg,
        suggestion: [
          "1. Verify database username and password in appsettings.json or environment variables.",
          "2. Validate backend credentials: scripe env validate --backend",
          "3. Verify PostgreSQL container is healthy: scripe docker status",
        ].join("\n"),
        rawSnippet: extractStackTraceSnippet(lines, "Npgsql"),
      };
    }

    if (/connection refused|failed to connect/i.test(errorMsg)) {
      return {
        title: `PostgreSQL Connection Refused ${modName}`.trim(),
        offense: "Could not connect to PostgreSQL server (connection refused / host unreachable).",
        suggestion: [
          "1. Check if the PostgreSQL database service is running: scripe docker status",
          "2. Ensure Docker containers are running: scripe docker up",
          "3. Verify host and port in appsettings.json (e.g., localhost:5432).",
        ].join("\n"),
        rawSnippet: extractStackTraceSnippet(lines, "Npgsql"),
      };
    }

    // Generic Npgsql error
    return {
      title: `PostgreSQL Migration Error ${modName}`.trim(),
      location: context.projectPath,
      offense: errorMsg,
      suggestion: [
        `1. Inspect migration status: scripe db status ${context.module ? `-m ${context.module}` : ""}`,
        `2. Check schema drift: scripe db diff ${context.module ? `-m ${context.module}` : ""}`,
        `3. Re-run with full error traces: scripe db update ${context.module ? `-m ${context.module}` : ""} --show-errors`,
      ].join("\n"),
      rawSnippet: extractStackTraceSnippet(lines, "Npgsql"),
    };
  }

  // 2. Check for SQL Server / SqlClient specific errors
  const sqlMatch = combined.match(
    /(?:Microsoft\.Data\.SqlClient\.SqlException|SqlException):\s*([^\r\n]+)/i
  );
  if (sqlMatch) {
    const errorMsg = sqlMatch[1].trim();
    return {
      title: `SQL Server Migration Error ${modName}`.trim(),
      location: context.projectPath,
      offense: errorMsg,
      suggestion: [
        `1. Verify SQL Server database status and schema isolation.`,
        `2. Check migration status: scripe db status ${context.module ? `-m ${context.module}` : ""}`,
        `3. Re-run with full error traces: scripe db update ${context.module ? `-m ${context.module}` : ""} --show-errors`,
      ].join("\n"),
      rawSnippet: extractStackTraceSnippet(lines, "SqlException"),
    };
  }

  // 3. Check for Migration Lock / Timeout
  if (/exclusive lock for migration application/i.test(combined) && /timed? ?out|timeout/i.test(combined)) {
    return {
      title: `Database Migration Lock Timeout ${modName}`.trim(),
      offense: "Timeout expired while acquiring exclusive EF Core migration lock.",
      suggestion: [
        "1. Another migration process or container is holding the database migration lock (__EFMigrationsLock).",
        "2. Ensure no concurrent 'scripe db update' processes are running.",
        "3. Wait a moment and retry, or inspect active database connections.",
      ].join("\n"),
      rawSnippet: extractStackTraceSnippet(lines, "lock"),
    };
  }

  // 4. Check for Pending Model Changes (EF Core uncreated migrations)
  if (/pending model changes|has-pending-model-changes/i.test(combined)) {
    return {
      title: `Pending Model Changes Detected ${modName}`.trim(),
      offense: "The compiled domain entities have changes that are not yet scripted in migrations.",
      suggestion: [
        `1. Scaffold the missing migration: scripe db add-migration <Name> ${context.module ? `-m ${context.module}` : ""}`,
        `2. Inspect model drift: scripe db diff ${context.module ? `-m ${context.module}` : ""}`,
      ].join("\n"),
      rawSnippet: extractStackTraceSnippet(lines, "pending"),
    };
  }

  // 5. Check for C# Compilation Error (CSxxxx)
  const csErrorMatch = combined.match(
    /([A-Za-z0-9_\-./\\]+\.cs)\((\d+,\d+)\):\s*error\s*([A-Za-z0-9]+):\s*([^\r\n]+)/
  );
  if (csErrorMatch) {
    return {
      title: `C# Compilation Error (${csErrorMatch[3]})`,
      location: `${csErrorMatch[1]}:${csErrorMatch[2]}`,
      offense: csErrorMatch[4].trim(),
      suggestion: [
        "1. Open the referenced C# file at the specified line number.",
        "2. Resolve the syntax or type violation.",
        "3. Rebuild backend: scripe build backend",
      ].join("\n"),
      rawSnippet: extractStackTraceSnippet(lines, "error CS"),
    };
  }

  // 6. Generic Exception Match (Any .NET Exception)
  const genericExceptionMatch = combined.match(
    /(?:System\.[A-Za-z0-9_.]*Exception|[A-Za-z0-9_.]*Exception):\s*([^\r\n]+)/i
  );
  if (genericExceptionMatch) {
    const errorMsg = genericExceptionMatch[1].trim();
    return {
      title: `Execution Failure ${modName}`.trim(),
      location: context.projectPath,
      offense: errorMsg,
      suggestion: [
        `1. Re-run isolated command with full details: scripe db update ${context.module ? `-m ${context.module}` : ""} --show-errors`,
        `2. Verify configuration and database provider (${provider}) settings.`,
      ].join("\n"),
      rawSnippet: extractStackTraceSnippet(lines, "Exception"),
    };
  }

  // 7. Fallback: extract last meaningful non-empty lines
  const meaningfulLines = lines.filter((l) => l.length > 5 && !l.startsWith("at ") && !l.startsWith("---"));
  const lastLine = meaningfulLines[meaningfulLines.length - 1] || "Process exited with non-zero status";

  return {
    title: `Command Execution Failed ${modName}`.trim(),
    location: context.projectPath || context.command,
    offense: lastLine,
    suggestion: [
      `1. Run the command with '--show-errors' or '-v' to view complete logs and stack traces.`,
      `2. Verify environment prerequisites: scripe doctor`,
    ].join("\n"),
    rawSnippet: lines.slice(-8).join("\n"),
  };
}

/**
 * Extract a relevant 5-10 line stack trace snippet around a target keyword.
 */
function extractStackTraceSnippet(lines: string[], keyword: string): string {
  const index = lines.findIndex((l) => l.toLowerCase().includes(keyword.toLowerCase()));
  if (index === -1) {
    return lines.slice(-8).join("\n");
  }

  const start = Math.max(0, index - 1);
  const end = Math.min(lines.length, index + 8);
  return lines.slice(start, end).join("\n");
}
