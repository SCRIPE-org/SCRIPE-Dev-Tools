import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { describe, expect, it } from "vitest";
import {
  scanBackendSecurityGates,
  scanFrontendSecurityGates,
} from "../src/commands/arch-check-security-rules.js";
import { isScannableSecretFile } from "../src/commands/enterprise-security.js";
import {
  parseDotnetVulnerableJson,
  parsePnpmAuditJson,
  SECRET_REGISTRY,
} from "../src/commands/security.js";

describe("Permanent Architecture Security Gates (BE-040..042, FE-035..036)", () => {
  it("flags BE-040, BE-041, and BE-042 regressions on synthetic backend fixtures", () => {
    const tmp = mkdtempSync(join(tmpdir(), "scripe-be-sec-"));
    try {
      const entityDir = join(tmp, "src", "Core", "Core.Domain", "Entities");
      const svcDir = join(tmp, "src", "Modules", "Demo", "Demo.Infrastructure", "Services");
      const hostExtDir = join(tmp, "src", "Host", "API", "Extensions");
      mkdirSync(entityDir, { recursive: true });
      mkdirSync(svcDir, { recursive: true });
      mkdirSync(hostExtDir, { recursive: true });

      writeFileSync(
        join(entityDir, "LeakyWebhook.cs"),
        `public class LeakyWebhook : AuditableEntity<Guid> {\n  public string Secret { get; set; } = "";\n}`
      );
      writeFileSync(
        join(svcDir, "LeakyService.cs"),
        `public class LeakyService {\n  public async Task Run(HttpClient http, DbContext db, string id) {\n    http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", id);\n    await db.Database.ExecuteSqlRawAsync($"DELETE FROM T WHERE Id = '{id}'");\n  }\n}`
      );
      writeFileSync(join(hostExtDir, "HostConfiguration.cs"), `public static class HostConfiguration {}`);
      writeFileSync(join(tmp, "Dockerfile"), `FROM mcr.microsoft.com/dotnet/aspnet:10.0\nENTRYPOINT ["dotnet", "API.dll"]`);
      writeFileSync(join(tmp, ".dockerignore"), `**/bin/\n**/obj/\n`);
      writeFileSync(join(tmp, "Directory.Build.props"), `<Project></Project>`);

      const violations = scanBackendSecurityGates(tmp);
      const rules = violations.map((v) => v.rule.split(":")[0]);
      expect(rules).toContain("BE-040");
      expect(rules.filter((r) => r === "BE-041").length).toBe(2);
      expect(rules.filter((r) => r === "BE-042").length).toBe(4);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("flags FE-035 and FE-036 regressions on synthetic frontend fixtures", () => {
    const tmp = mkdtempSync(join(tmpdir(), "scripe-fe-sec-"));
    try {
      const compDir = join(tmp, "src", "components");
      mkdirSync(compDir, { recursive: true });
      writeFileSync(
        join(tmp, "next.config.ts"),
        `export default { productionBrowserSourceMaps: true };`
      );
      writeFileSync(
        join(compDir, "UnsafeBridge.tsx"),
        `export function UnsafeBridge({ raw }: { raw: string }) {\n  const secret = process.env.NEXT_PUBLIC_WEBHOOK_SECRET;\n  window.addEventListener("message", (e) => console.log(e.data, secret));\n  window.parent.postMessage({ ok: true }, "*");\n  return <div dangerouslySetInnerHTML={{ __html: raw }} />;\n}`
      );

      const violations = scanFrontendSecurityGates(tmp);
      const rules = violations.map((v) => v.rule.split(":")[0]);
      expect(rules.filter((r) => r === "FE-035").length).toBe(3);
      expect(rules.filter((r) => r === "FE-036").length).toBe(2);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("passes cleanly with 0 violations against the remediated SCRIPE monorepo", () => {
    const monorepoRoot = resolve(__dirname, "..", "..", "..");
    const backendDir = join(monorepoRoot, "SCRIPE-Backend");
    const frontendDir = join(monorepoRoot, "SCRIPE-Frontend");
    if (existsSync(backendDir)) {
      expect(scanBackendSecurityGates(backendDir)).toEqual([]);
    }
    if (existsSync(frontendDir)) {
      const blockingOrBaselineViolations = scanFrontendSecurityGates(frontendDir).filter(
        (v) =>
          v.severity === "critical" ||
          v.rule.startsWith("FE-035:") ||
          v.rule.startsWith("FE-036:") ||
          v.rule.startsWith("FE-038:") ||
          v.rule.startsWith("FE-039:")
      );
      expect(blockingOrBaselineViolations).toEqual([]);
    }
  });
});

describe("Security Audit JSON Parsers & Secret Registry", () => {
  it("parses pnpm and dotnet vulnerability JSON accurately and fails closed on invalid output", () => {
    const pnpmSummary = parsePnpmAuditJson(
      JSON.stringify({ metadata: { vulnerabilities: { low: 1, moderate: 2, high: 3, critical: 0 } } })
    );
    expect(pnpmSummary).toEqual({
      low: 1,
      moderate: 2,
      high: 3,
      critical: 0,
      total: 6,
      parseError: false,
    });
    expect(parsePnpmAuditJson("ERR_PNPM_AUDIT_OFFLINE").parseError).toBe(true);
    expect(parsePnpmAuditJson(JSON.stringify({ error: "registry down" })).parseError).toBe(true);

    const dotnetAudit = parseDotnetVulnerableJson(
      JSON.stringify({
        projects: [
          {
            path: "tests/Demo.Tests.csproj",
            frameworks: [
              {
                framework: "net10.0",
                transitivePackages: [
                  {
                    id: "System.Formats.Cbor",
                    resolvedVersion: "9.0.0",
                    vulnerabilities: [{ severity: "Moderate", advisoryurl: "https://example.com" }],
                  },
                ],
              },
            ],
          },
        ],
      })
    );
    expect(dotnetAudit.parseError).toBe(false);
    expect(dotnetAudit.vulnerabilities).toHaveLength(1);
    expect(dotnetAudit.vulnerabilities[0]).toMatchObject({
      id: "System.Formats.Cbor",
      resolvedVersion: "9.0.0",
      severity: "Moderate",
    });
    expect(parseDotnetVulnerableJson("MSBUILD : error MSB1009").parseError).toBe(true);
  });

  it("scans .env and .env.local while skipping .example templates and covers platform secrets", () => {
    expect(isScannableSecretFile(".env")).toBe(true);
    expect(isScannableSecretFile(".env.local")).toBe(true);
    expect(isScannableSecretFile(".env.production")).toBe(true);
    expect(isScannableSecretFile(".env.example")).toBe(false);
    expect(isScannableSecretFile("appsettings.Oracle.example.json")).toBe(false);

    const keys = SECRET_REGISTRY.map((s) => s.key);
    expect(keys).toContain("Security.InternalApiKey");
    expect(keys).toContain("CustomFields.EncryptionKey");
    expect(keys).toContain("GeoIp.OriginVerificationSecret");
    expect(keys).toContain("Database.ConnectionString");
  });
});
