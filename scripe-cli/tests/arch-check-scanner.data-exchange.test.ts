import { describe, it, expect } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  calculateScore,
  scanBackendModule,
} from "../src/commands/arch-check-scanner.js";
import {
  scanBackendDataExchangeControllerGates,
  scanBackendSecurityGates,
  scanFrontendDataExchangeGates,
  scanFrontendSecurityGates,
} from "../src/commands/arch-check-security-rules.js";

function withTempDir(prefix: string, run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), prefix));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function scaffoldMinimalModule(modulesDir: string, moduleName: string): {
  modDir: string;
  domainDir: string;
  appDir: string;
  infraDir: string;
} {
  const modDir = join(modulesDir, moduleName);
  const domainDir = join(modDir, `${moduleName}.Domain`);
  const appDir = join(modDir, `${moduleName}.Application`);
  const infraDir = join(modDir, `${moduleName}.Infrastructure`);

  mkdirSync(join(domainDir, "Entities"), { recursive: true });
  mkdirSync(join(appDir, "Commands"), { recursive: true });
  mkdirSync(join(infraDir, "Persistence", "Configurations"), { recursive: true });

  writeFileSync(
    join(domainDir, "Entities", "SampleRecord.cs"),
    `namespace ${moduleName}.Domain.Entities;
public class SampleRecord : AuditableEntity {
    public string Name { get; set; } = string.Empty;
}
`,
    "utf-8"
  );

  return { modDir, domainDir, appDir, infraDir };
}

describe("arch-check-scanner: Data Exchange & Reporting Gates (BE-046..BE-049, FE-038)", () => {
  describe("BE-046: Rendering Library Boundary in src/Modules/*", () => {
    it("RED: flags <PackageReference> and using directives for QuestPDF, ClosedXML, CsvHelper, DocumentFormat.OpenXml, and SkiaSharp", () => {
      withTempDir("scripe-be046-red-", (root) => {
        const modulesDir = join(root, "src", "Modules");
        const { appDir, infraDir } = scaffoldMinimalModule(modulesDir, "Academy");

        writeFileSync(
          join(infraDir, "Academy.Infrastructure.csproj"),
          `<Project Sdk="Microsoft.NET.Sdk">
  <ItemGroup>
    <PackageReference Include="QuestPDF" Version="2025.1.0" />
    <PackageReference Include="ClosedXML" Version="0.104.2" />
    <PackageReference Include="CsvHelper" Version="33.0.1" />
    <PackageReference Include="DocumentFormat.OpenXml.Framework" Version="3.2.0" />
    <PackageReference Include="SkiaSharp.NativeAssets.Linux" Version="3.116.1" />
  </ItemGroup>
</Project>
`,
          "utf-8"
        );

        writeFileSync(
          join(appDir, "LegacyRenderer.cs"),
          `using QuestPDF.Fluent;
using ClosedXML.Excel;
using CsvHelper;
using DocumentFormat.OpenXml.Packaging;
global using SkiaSharp;

namespace Academy.Application;
public sealed class LegacyRenderer { }
`,
          "utf-8"
        );

        const violations = scanBackendModule(modulesDir, "Academy", "deep", root);
        const be046 = violations.filter((v) => v.rule.startsWith("BE-046"));

        expect(be046).toHaveLength(10);
        expect(be046.every((v) => v.severity === "critical")).toBe(true);
        expect(calculateScore(be046)).toBeLessThan(100);
      });
    });

    it("GREEN: allows IDocumentGenerationService orchestration and ignores commented references", () => {
      withTempDir("scripe-be046-green-", (root) => {
        const modulesDir = join(root, "src", "Modules");
        const { appDir, infraDir } = scaffoldMinimalModule(modulesDir, "Academy");

        writeFileSync(
          join(infraDir, "Academy.Infrastructure.csproj"),
          `<Project Sdk="Microsoft.NET.Sdk">
  <!-- <PackageReference Include="QuestPDF" Version="2025.1.0" /> -->
  <ItemGroup>
    <ProjectReference Include="..\\..\\Core\\Core.Application\\Core.Application.csproj" />
  </ItemGroup>
</Project>
`,
          "utf-8"
        );

        writeFileSync(
          join(appDir, "AcademyReportService.cs"),
          `// Technical rendering uses QuestPDF/ClosedXML inside Core.Infrastructure/Documents only.
// using QuestPDF.Fluent;
using Core.Application.Documents;

namespace Academy.Application;
public sealed class AcademyReportService(IDocumentGenerationService docs) { }
`,
          "utf-8"
        );

        const violations = scanBackendModule(modulesDir, "Academy", "deep", root);
        expect(violations.filter((v) => v.rule.startsWith("BE-046"))).toEqual([]);
      });
    });
  });

  describe("BE-047: Binary Command Cache Exclusion (IsResponseCacheable => false)", () => {
    it("RED: flags binary/report IIdempotentCommand records missing IsResponseCacheable => false or setting it to true", () => {
      withTempDir("scripe-be047-red-", (root) => {
        const modulesDir = join(root, "src", "Modules");
        const { appDir } = scaffoldMinimalModule(modulesDir, "DataTransfer");

        writeFileSync(
          join(appDir, "Commands", "UnsafeExportCommands.cs"),
          `using AstraFlow.Mediator;
using Core.Application.Common;
using Core.Application.Documents;
using Core.Application.Idempotency;

namespace DataTransfer.Application.Commands;

public sealed record MissingBodyExportCommand(Guid TenantId)
    : ICommand<DataExchangeBinaryFile>, IIdempotentCommand;

public sealed record MissingOverrideReportCommand(Guid ReportId)
    : ICommand<GeneratedDocumentFile>, IIdempotentCommand
{
    public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey();
}

public sealed record CacheEnabledDownloadCommand(Guid JobId)
    : ICommand<Result<FileDownloadDto>>, IIdempotentCommand
{
    public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey();
    bool IIdempotentCommand.IsResponseCacheable => true;
}
`,
          "utf-8"
        );

        const violations = scanBackendModule(modulesDir, "DataTransfer", "deep", root);
        const be047 = violations.filter((v) => v.rule.startsWith("BE-047"));

        expect(be047).toHaveLength(3);
        expect(be047.every((v) => v.severity === "critical")).toBe(true);
        expect(be047.map((v) => v.message).join("\n")).toContain("MissingBodyExportCommand");
        expect(be047.map((v) => v.message).join("\n")).toContain("MissingOverrideReportCommand");
        expect(be047.map((v) => v.message).join("\n")).toContain("CacheEnabledDownloadCommand");
      });
    });

    it("GREEN: passes when binary/report IIdempotentCommand records declare IsResponseCacheable => false and ignores non-binary commands", () => {
      withTempDir("scripe-be047-green-", (root) => {
        const modulesDir = join(root, "src", "Modules");
        const { appDir } = scaffoldMinimalModule(modulesDir, "DataTransfer");

        writeFileSync(
          join(appDir, "Commands", "SafeExportCommands.cs"),
          `using AstraFlow.Mediator;
using Core.Application.Common;
using Core.Application.Documents;
using Core.Application.Idempotency;

namespace DataTransfer.Application.Commands;

public sealed record SafeExportCommand(string EntityKey, string? IdempotencyKey = null)
    : ICommand<DataExchangeBinaryFile>, IIdempotentCommand
{
    public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey(IdempotencyKey);
    bool IIdempotentCommand.IsResponseCacheable => false;
}

public sealed record SafeDocumentCommand(Guid Id, string? IdempotencyKey = null)
    : ICommand<GeneratedDocumentFile>, IIdempotentCommand
{
    public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey(IdempotencyKey);
    public bool IsResponseCacheable => false;
}

public sealed record SafeFileDownloadCommand(Guid Id)
    : ICommand<FileDownloadDto>, IIdempotentCommand
{
    public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey();
    public bool IsResponseCacheable { get { return false; } }
}

public sealed record NonBinaryCommand(string Name) : ICommand<Guid>, IIdempotentCommand
{
    public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey();
}
`,
          "utf-8"
        );

        const violations = scanBackendModule(modulesDir, "DataTransfer", "deep", root);
        expect(violations.filter((v) => v.rule.startsWith("BE-047"))).toEqual([]);
      });
    });
  });

  describe("BE-048: Host Controller Binary/CSV Rendering Boundary", () => {
    it("RED: flags inline StringBuilder CSV building and direct QuestPDF/ClosedXML/OpenXml usage in Host/API/Controllers", () => {
      withTempDir("scripe-be048-red-", (root) => {
        const ctrlDir = join(root, "src", "Host", "API", "Controllers", "Reports");
        mkdirSync(ctrlDir, { recursive: true });

        writeFileSync(
          join(ctrlDir, "LegacyExportController.cs"),
          `using System.Text;
using ClosedXML.Excel;
using DocumentFormat.OpenXml.Packaging;
using Microsoft.AspNetCore.Mvc;
using QuestPDF.Fluent;

namespace Host.API.Controllers.Reports;

public sealed class LegacyExportController : ControllerBase
{
    [HttpGet("csv")]
    public IActionResult ExportCsv()
    {
        var sb = new StringBuilder();
        sb.AppendLine("Id,Name");
        return File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", "export.csv");
    }

    [HttpGet("xlsx")]
    public IActionResult ExportXlsx()
    {
        using var wb = new XLWorkbook();
        return Ok();
    }
}
`,
          "utf-8"
        );

        const direct = scanBackendDataExchangeControllerGates(root);
        const viaSec = scanBackendSecurityGates(root).filter((v) => v.rule.startsWith("BE-048"));

        expect(direct.length).toBeGreaterThanOrEqual(4);
        expect(direct.every((v) => v.rule.startsWith("BE-048") && v.severity === "critical")).toBe(true);
        expect(viaSec).toHaveLength(direct.length);
      });
    });

    it("GREEN: passes thin controllers dispatching via ISender and returning File(...)", () => {
      withTempDir("scripe-be048-green-", (root) => {
        const ctrlDir = join(root, "src", "Host", "API", "Controllers", "Reports");
        mkdirSync(ctrlDir, { recursive: true });

        writeFileSync(
          join(ctrlDir, "ReportsController.cs"),
          `using AstraFlow.Mediator;
using Microsoft.AspNetCore.Mvc;

namespace Host.API.Controllers.Reports;

public sealed class ReportsController(ISender sender) : ControllerBase
{
    [HttpGet("export")]
    public async Task<IActionResult> Export(CancellationToken ct)
    {
        var result = await sender.Send(new ExportReportQuery(), ct);
        return File(result.Value.Content, result.Value.ContentType, result.Value.FileName);
    }
}
`,
          "utf-8"
        );

        expect(scanBackendDataExchangeControllerGates(root)).toEqual([]);
      });
    });
  });

  describe("BE-049: DataExchange & Reporting Provider Layering", () => {
    it("RED: flags IEntityDataExchangeProvider and IReportDatasetProvider implementations in *.Application", () => {
      withTempDir("scripe-be049-red-", (root) => {
        const modulesDir = join(root, "src", "Modules");
        const { appDir } = scaffoldMinimalModule(modulesDir, "Venue");

        writeFileSync(
          join(appDir, "VenueDataProviders.cs"),
          `using Core.Application.DataExchange;
using Core.Application.Documents;

namespace Venue.Application.Providers;

public sealed class VenueCourtDataExchangeProvider(
    IVenueUnitOfWork uow
) : IEntityDataExchangeProvider
{
    public string EntityKey => "venue.court";
}

public sealed class VenueUtilizationDatasetProvider : IReportDatasetProvider
{
    public string ReportKey => "venue.utilization";
}
`,
          "utf-8"
        );

        const violations = scanBackendModule(modulesDir, "Venue", "deep", root);
        const be049 = violations.filter((v) => v.rule.startsWith("BE-049"));

        expect(be049).toHaveLength(2);
        expect(be049.every((v) => v.severity === "critical")).toBe(true);
      });
    });

    it("GREEN: allows providers in *.Infrastructure and non-implementing interface references in *.Application", () => {
      withTempDir("scripe-be049-green-", (root) => {
        const modulesDir = join(root, "src", "Modules");
        const { appDir, infraDir } = scaffoldMinimalModule(modulesDir, "Venue");

        mkdirSync(join(infraDir, "DataExchange"), { recursive: true });
        mkdirSync(join(infraDir, "Reporting"), { recursive: true });

        writeFileSync(
          join(appDir, "ProviderLookupService.cs"),
          `using Core.Application.Common;
using Core.Application.DataExchange;
using Core.Application.Documents;

namespace Venue.Application.Services;
public sealed class ProviderLookupService(IEnumerable<IReportDatasetProvider> providers)
{
    public Result<IEntityDataExchangeProvider> Resolve() => throw null!;
}
`,
          "utf-8"
        );

        writeFileSync(
          join(infraDir, "DataExchange", "VenueCourtDataExchangeProvider.cs"),
          `using Core.Application.DataExchange;

namespace Venue.Infrastructure.DataExchange;
public sealed class VenueCourtDataExchangeProvider : IEntityDataExchangeProvider
{
    public string EntityKey => "venue.court";
}
`,
          "utf-8"
        );

        writeFileSync(
          join(infraDir, "Reporting", "VenueUtilizationReportDatasetProvider.cs"),
          `using Core.Application.Documents;

namespace Venue.Infrastructure.Reporting;
public sealed class VenueUtilizationReportDatasetProvider : IReportDatasetProvider
{
    public string ReportKey => "venue.utilization";
}
`,
          "utf-8"
        );

        const violations = scanBackendModule(modulesDir, "Venue", "deep", root);
        expect(violations.filter((v) => v.rule.startsWith("BE-049"))).toEqual([]);
      });
    });
  });

  describe("FE-038: Frontend Data Exchange & Download Hygiene", () => {
    it("RED: flags window.open(/api/|/v1/), raw fetch() in src/modules/, non-allowlisted URL.createObjectURL(), and SpreadsheetML XML builders", () => {
      withTempDir("scripe-fe038-red-", (root) => {
        const modViewDir = join(root, "src", "modules", "crm", "reports", "src", "presentation", "views");
        const modSvcDir = join(root, "src", "modules", "crm", "reports", "src", "data", "services");
        const coreUtilDir = join(root, "src", "core", "utils");
        mkdirSync(modViewDir, { recursive: true });
        mkdirSync(modSvcDir, { recursive: true });
        mkdirSync(coreUtilDir, { recursive: true });

        writeFileSync(
          join(modViewDir, "BadReportView.tsx"),
          `"use client";
export function BadReportView() {
  const downloadDirect = () => {
    window.open("/api/v1/reports/export", "_blank");
    const url = "/v1/crm/export";
    window.open(url, "_blank");
  };
  const exportBlob = () => {
    const objectUrl = URL.createObjectURL(new Blob(["test"]));
    return objectUrl;
  };
  const buildXls = () => '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"></Workbook>';
  return { downloadDirect, exportBlob, buildXls };
}
`,
          "utf-8"
        );

        writeFileSync(
          join(modSvcDir, "BadReportService.ts"),
          `export async function fetchRawReport() {
  return fetch("/api/v1/crm/reports");
}
`,
          "utf-8"
        );

        writeFileSync(
          join(coreUtilDir, "legacy-blob.ts"),
          `export function makeUrl(blob: Blob) {
  return URL.createObjectURL(blob);
}
`,
          "utf-8"
        );

        const direct = scanFrontendDataExchangeGates(root);
        const viaSec = scanFrontendSecurityGates(root).filter((v) => v.rule.startsWith("FE-038"));

        expect(direct).toHaveLength(6);
        expect(direct.every((v) => v.rule.startsWith("FE-038") && v.severity === "critical")).toBe(true);
        expect(viaSec).toHaveLength(6);
        expect(calculateScore(direct)).toBeLessThan(100);
      });
    });

    it("GREEN: allows file-download.ts, image-upload-field.tsx, useAvatarViewModel.ts, external window.open(), core fetch(), and ApiService", () => {
      withTempDir("scripe-fe038-green-", (root) => {
        const coreCommonDir = join(root, "src", "core", "common");
        const coreUiDir = join(root, "src", "core", "ui");
        const coreSvcDir = join(root, "src", "core", "services");
        const avatarVmDir = join(root, "src", "modules", "shared", "profile", "core", "src", "presentation", "viewmodels");
        const academyViewDir = join(root, "src", "modules", "academy", "locations", "src", "presentation", "views");
        const crmSvcDir = join(root, "src", "modules", "crm", "reports", "src", "data", "services");

        for (const d of [coreCommonDir, coreUiDir, coreSvcDir, avatarVmDir, academyViewDir, crmSvcDir]) {
          mkdirSync(d, { recursive: true });
        }

        writeFileSync(
          join(coreCommonDir, "file-download.ts"),
          `export function downloadBlobFile(blob: Blob) {
  const url = URL.createObjectURL(blob);
  return url;
}
`,
          "utf-8"
        );

        writeFileSync(
          join(coreUiDir, "image-upload-field.tsx"),
          `export function previewImage(file: File) {
  return URL.createObjectURL(file);
}
`,
          "utf-8"
        );

        writeFileSync(
          join(avatarVmDir, "useAvatarViewModel.ts"),
          `export function previewAvatar(file: File) {
  return URL.createObjectURL(file);
}
`,
          "utf-8"
        );

        writeFileSync(
          join(coreSvcDir, "custom-domain-relay-client.ts"),
          `export async function bindNonce() {
  return fetch("/api/auth/sso/bind", { method: "POST" });
}
`,
          "utf-8"
        );

        writeFileSync(
          join(academyViewDir, "ExternalLocationsView.tsx"),
          `export function openMap(address: string) {
  window.open(\`https://www.google.com/maps/search/?api=1&query=\${encodeURIComponent(address)}\`, "_blank", "noopener,noreferrer");
}
`,
          "utf-8"
        );

        writeFileSync(
          join(crmSvcDir, "ReportService.ts"),
          `export class ReportService {
  constructor(private readonly api: { fetch: (u: string) => Promise<unknown> }) {}
  load() {
    // fetch("ignored comment")
    return this.api.fetch("/api/v1/reports");
  }
}
`,
          "utf-8"
        );

        const authDir = join(root, "src", "modules", "shared", "auth", "core", "data", "services");
        mkdirSync(authDir, { recursive: true });
        writeFileSync(
          join(authDir, "SsoService.ts"),
          `export async function consumeNonce() {
  const res = await fetch("/api/auth/sso/consume-binding", {
    method: "POST",
    credentials: "same-origin",
  });
  return res.json();
}
`,
          "utf-8"
        );

        expect(scanFrontendDataExchangeGates(root)).toEqual([]);
      });
    });

    it("RED: flags raw fetch('/api/v1/...') and binary .blob() fetches inside src/modules/ even when Next.js /api/auth/ BFF calls exist", () => {
      withTempDir("scripe-fe038-fetch-red-", (root) => {
        const modSvcDir = join(root, "src", "modules", "academy", "reports", "src", "data", "services");
        mkdirSync(modSvcDir, { recursive: true });
        writeFileSync(
          join(modSvcDir, "AcademyExportService.ts"),
          `export async function exportDirect() {
  const res = await fetch("/api/v1/academy/reports/export");
  return res.blob();
}
`,
          "utf-8"
        );

        const hits = scanFrontendDataExchangeGates(root);
        expect(hits).toHaveLength(1);
        expect(hits[0].rule).toBe("FE-038: Data Exchange & Download Hygiene");
        expect(hits[0].severity).toBe("critical");
      });
    });
  });
});
