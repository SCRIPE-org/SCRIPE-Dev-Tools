import { describe, expect, it } from "vitest";
import { extractActionableError } from "../src/ui/engine/error-extractor.js";

describe("extractActionableError — PostgreSQL RLS, SSL & Redis diagnostics", () => {
  it("guides users to --grants-only and RLS apply/verify on schema permission denied (42501)", () => {
    const diag = extractActionableError(
      "",
      "Npgsql.PostgresException (0x80004005): 42501: permission denied for schema identity",
      { module: "Identity" }
    );

    expect(diag.title).toContain("Permission Denied");
    expect(diag.offense).toContain("permission denied for schema identity");
    expect(diag.suggestion).toContain("scripe db rls setup-dev-role -e development --grants-only");
    expect(diag.suggestion).toContain("scripe db rls apply --all -e development");
    expect(diag.suggestion).toContain("scripe db rls verify --all -e development");
  });

  it("guides users on role administration permission denied (42501)", () => {
    const diag = extractActionableError(
      "Npgsql.PostgresException (0x80004005): 42501: permission denied to alter role",
      ""
    );

    expect(diag.title).toContain("Role Administration Permission Denied");
    expect(diag.suggestion).toContain("--grants-only");
    expect(diag.suggestion).toContain("Database__MigrationConnectionString");
    expect(diag.suggestion).toContain("scripe db rls status --all -e development");
  });

  it("identifies RLS policy violations with context guidance", () => {
    const diag = extractActionableError(
      "",
      'Npgsql.PostgresException (0x80004005): 42501: new row violates row-level security policy for table "tenants"'
    );

    expect(diag.title).toContain("Row-Level Security Policy Violation");
    expect(diag.suggestion).toContain("SeedingScope");
    expect(diag.suggestion).toContain("scripe db rls status --all -e development");
    expect(diag.suggestion).toContain("scripe db rls apply --all -e development");
  });

  it("flags SSL handshake failures as likely Production .env.production targeting", () => {
    const diag = extractActionableError(
      "",
      "Npgsql.NpgsqlException (0x80004005): Exception while performing SSL handshake"
    );

    expect(diag.title).toContain("SSL/TLS Handshake Failed");
    expect(diag.suggestion).toContain(".env.production");
    expect(diag.suggestion).toContain("scripe dev backend -e development");
  });

  it("detects StackExchange.Redis endpoint-less config errors cleanly", () => {
    const diag = extractActionableError(
      "Unhandled exception. System.ArgumentException: No endpoints specified (Parameter 'config')\n" +
        "   at StackExchange.Redis.ConnectionMultiplexer.Validate(ConfigurationOptions config)",
      ""
    );

    expect(diag.title).toContain("Redis Configuration / Endpoint Error");
    expect(diag.offense).toContain("No endpoints specified");
    expect(diag.suggestion).toContain("${{Redis.REDISHOST}}");
    expect(diag.suggestion).toContain("scripe dev backend -e development");
  });

  it("preserves generic PostgreSQL migration error fallback for unclassified errors", () => {
    const diag = extractActionableError(
      "",
      "Npgsql.PostgresException (0x80004005): 22P02: invalid input syntax for type uuid",
      { module: "CRM" }
    );

    expect(diag.title).toContain("PostgreSQL Migration Error");
    expect(diag.suggestion).toContain("scripe db status -m CRM");
  });
});
