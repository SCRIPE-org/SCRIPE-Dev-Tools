import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  MAX_COBERTURA_CARRY_OVER_CHARS,
  MAX_COBERTURA_FILE_BYTES,
  checkBackendCoverage,
  parseCoberturaFile,
} from "../src/utils/coverage-checker.js";

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "scripe-cobertura-test-"));
}

function buildCoberturaXml(classesXml: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<coverage line-rate="0.5" version="1.9">
  <packages>
    <package name="Scripe">
      <classes>
        ${classesXml}
      </classes>
    </package>
  </packages>
</coverage>`;
}

describe("Backend Cobertura Coverage Deduplication", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("deduplicates repeated line entries within <methods> and <lines> of a single XML file", () => {
    const dir = makeTempDir();
    tempDirs.push(dir);

    const xmlPath = path.join(dir, "coverage.cobertura.xml");
    fs.writeFileSync(
      xmlPath,
      buildCoberturaXml(`
        <class name="Scripe.Module.Venue.Application.Commands.CreateCourtCommandHandler" filename="CreateCourtCommandHandler.cs">
          <methods>
            <method name="Handle">
              <lines>
                <line number="10" hits="2" branch="False" />
                <line number="11" hits="0" branch="False" />
                <line hits="4" number="12" branch="False" />
              </lines>
            </method>
          </methods>
          <lines>
            <line number="10" hits="2" branch="False" />
            <line number="11" hits="0" branch="False" />
            <line hits="4" number="12" branch="False" />
          </lines>
        </class>
      `),
      "utf-8"
    );

    const parsed = parseCoberturaFile(xmlPath);
    expect(parsed.totalLines).toBe(3);
    expect(parsed.coveredLines).toBe(2);
    expect(parsed.classes).toHaveLength(1);
    expect(parsed.classes[0]).toEqual({
      name: "Scripe.Module.Venue.Application.Commands.CreateCourtCommandHandler",
      covered: 2,
      total: 3,
      rate: 2 / 3,
    });
    expect(parsed.lineHits.get("Scripe.Module.Venue.Application.Commands.CreateCourtCommandHandler")).toEqual(
      new Map([
        [10, 2],
        [11, 0],
        [12, 4],
      ])
    );
  });

  it("deduplicates shared classes across multiple per-project Cobertura XMLs using max hits per (className, lineNumber)", () => {
    const dir = makeTempDir();
    tempDirs.push(dir);

    // Simulate 4 separate test project coverage reports that all emit Core.Domain.Entities.Tenant
    // plus project-specific handlers. Without deduplication, Tenant's 5 lines would be counted 4x = 20 lines
    // and projects that did not execute Tenant would drag coverage below 80%.
    const projectReports: Array<{ folder: string; xml: string }> = [
      {
        folder: "proj-core-tests",
        xml: buildCoberturaXml(`
          <class name="Scripe.Core.Domain.Entities.Tenant" filename="Tenant.cs">
            <lines>
              <line number="10" hits="5" />
              <line number="11" hits="3" />
              <line number="12" hits="0" />
              <line number="13" hits="1" />
              <line number="14" hits="0" />
            </lines>
          </class>
          <class name="Scripe.Module.Venue.Application.Queries.GetCourtsQueryHandler" filename="GetCourtsQueryHandler.cs">
            <lines>
              <line number="20" hits="2" />
              <line number="21" hits="2" />
              <line number="22" hits="2" />
              <line number="23" hits="2" />
              <line number="24" hits="2" />
            </lines>
          </class>
          <class name="Scripe.Infrastructure.UnrelatedHelper" filename="UnrelatedHelper.cs">
            <lines>
              <line number="1" hits="0" />
              <line number="2" hits="0" />
            </lines>
          </class>
        `),
      },
      {
        folder: "proj-venue-tests",
        xml: buildCoberturaXml(`
          <class name="Scripe.Core.Domain.Entities.Tenant" filename="Tenant.cs">
            <lines>
              <line number="10" hits="0" />
              <line number="11" hits="0" />
              <line number="12" hits="4" />
              <line number="13" hits="0" />
              <line number="14" hits="0" />
            </lines>
          </class>
        `),
      },
      {
        folder: "proj-crm-tests",
        xml: buildCoberturaXml(`
          <class name="Scripe.Core.Domain.Entities.Tenant" filename="Tenant.cs">
            <lines>
              <line number="10" hits="0" />
              <line number="11" hits="0" />
              <line number="12" hits="0" />
              <line number="13" hits="0" />
              <line number="14" hits="0" />
            </lines>
          </class>
        `),
      },
      {
        folder: "proj-billing-tests",
        xml: buildCoberturaXml(`
          <class name="Scripe.Core.Domain.Entities.Tenant" filename="Tenant.cs">
            <lines>
              <line number="10" hits="1" />
              <line number="11" hits="0" />
              <line number="12" hits="0" />
              <line number="13" hits="0" />
              <line number="14" hits="0" />
            </lines>
          </class>
        `),
      },
    ];

    for (const report of projectReports) {
      const subDir = path.join(dir, report.folder);
      fs.mkdirSync(subDir, { recursive: true });
      fs.writeFileSync(path.join(subDir, "coverage.cobertura.xml"), report.xml, "utf-8");
    }

    // Tenant merged: lines 10(5), 11(3), 12(4), 13(1), 14(0) => 4/5 covered
    // GetCourtsQueryHandler: lines 20..24 => 5/5 covered
    // Global deduplicated total: 9/10 = 90.0% across 2 classes (passes 80.0% default threshold)
    const report = checkBackendCoverage(dir);

    expect(report.classesCount).toBe(2);
    expect(report.totalLines).toBe(10);
    expect(report.coveredLines).toBe(9);
    expect(report.percent).toBeCloseTo(90.0, 5);
    expect(report.passed).toBe(true);
    expect(report.details).toEqual([
      "Scripe.Core.Domain.Entities.Tenant: 80.0% (4/5 lines)",
      "Scripe.Module.Venue.Application.Queries.GetCourtsQueryHandler: 100.0% (5/5 lines)",
    ]);

    // Threshold enforcement still works accurately with custom threshold
    const strictReport = checkBackendCoverage(dir, 95.0);
    expect(strictReport.passed).toBe(false);
    expect(strictReport.percent).toBeCloseTo(90.0, 5);
  });

  it("returns zeroed failed CoverageReport when no coverage files or matching classes exist", () => {
    const dir = makeTempDir();
    tempDirs.push(dir);

    const report = checkBackendCoverage(dir);
    expect(report).toEqual({
      percent: 0,
      passed: false,
      totalLines: 0,
      coveredLines: 0,
      classesCount: 0,
      details: ["No coverage reports found or no matching classes were evaluated."],
    });
  });

  it("streams identically across chunk boundaries splitting <class, </class>, <line>, and UTF-8 bytes", () => {
    const dir = makeTempDir();
    tempDirs.push(dir);

    const xmlPath = path.join(dir, "coverage.cobertura.xml");
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<coverage line-rate="0.75" version="1.9">
  <sources><source>D:\\مشاريع\\SCRIPE\\SCRIPE-Backend</source></sources>
  <packages>
    <package name="Scripe">
      <classes>
        <class name="Scripe.Module.Venue.Application.Commands.EmptyCommandHandler" filename="Empty.cs" />
        <class name="Scripe.Module.Venue.Application.Commands.CreateCourtCommandHandler" filename="CreateCourtCommandHandler.cs">
          <methods>
            <method name="Handle">
              <lines>
                <line number="10" hits="1" branch="False" />
                <line number="11" hits="0" branch="False" />
              </lines>
            </method>
          </methods>
          <lines>
            <line number="10" hits="3" branch="False" />
            <line number="11" hits="0" branch="False" />
            <line hits="5" number="12" branch="True" />
          </lines>
        </class>
        <class name="Scripe.Core.Domain.Entities.Court" filename="Court.cs">
          <lines>
            <line number="40" hits="2" />
            <line number="41" hits="2" />
          </lines>
        </class>
      </classes>
    </package>
  </packages>
</coverage>`;
    fs.writeFileSync(xmlPath, xml, "utf-8");

    const baseline = parseCoberturaFile(xmlPath);
    expect(baseline.totalLines).toBe(5);
    expect(baseline.coveredLines).toBe(4);
    expect(baseline.classes).toHaveLength(2);

    // Exercise prime & tiny chunk sizes that cut through `<class`, `</class>`, `<line .../>`, and Arabic UTF-8 bytes
    for (const chunkSizeBytes of [1, 3, 5, 7, 13, 19, 37, 64]) {
      const streamed = parseCoberturaFile(xmlPath, { chunkSizeBytes });
      expect(streamed.totalLines).toBe(baseline.totalLines);
      expect(streamed.coveredLines).toBe(baseline.coveredLines);
      expect(streamed.classes).toEqual(baseline.classes);
      expect(streamed.lineHits).toEqual(baseline.lineHits);
    }
  });

  it("enforces the 512 MB file ceiling and the 32 MB unclosed carry-over guard while discarding non-class prefixes", () => {
    const dir = makeTempDir();
    tempDirs.push(dir);

    expect(MAX_COBERTURA_FILE_BYTES).toBe(512 * 1024 * 1024);
    expect(MAX_COBERTURA_CARRY_OVER_CHARS).toBe(32 * 1024 * 1024);

    // 1. Oversized file rejected before reading
    const hugeFile = path.join(dir, "huge.xml");
    fs.writeFileSync(hugeFile, "", "utf-8");
    fs.truncateSync(hugeFile, MAX_COBERTURA_FILE_BYTES + 1);
    expect(() => parseCoberturaFile(hugeFile)).toThrow(/512 MB/);

    // 2. Large non-<class> preamble does NOT trip small carry-over guard because prefix is discarded
    const noisyPrefixFile = path.join(dir, "noisy-prefix.xml");
    const bigComment = `<!-- ${"x".repeat(4096)} -->`;
    fs.writeFileSync(
      noisyPrefixFile,
      `<?xml version="1.0"?><coverage>${bigComment}<packages><package><classes><class name="Scripe.Core.Domain.Entities.Arena"><lines><line number="1" hits="1" /></lines></class></classes></package></packages></coverage>`,
      "utf-8"
    );
    const parsedNoisy = parseCoberturaFile(noisyPrefixFile, {
      chunkSizeBytes: 256,
      maxCarryOverChars: 512,
    });
    expect(parsedNoisy.totalLines).toBe(1);
    expect(parsedNoisy.coveredLines).toBe(1);

    // 3. Malformed unclosed <class> block exceeding maxCarryOverChars throws cleanly
    const unclosedFile = path.join(dir, "unclosed-class.xml");
    fs.writeFileSync(
      unclosedFile,
      `<coverage><classes><class name="Scripe.Core.Domain.Entities.Broken"><lines>${"<line number=\"1\" hits=\"1\" />".repeat(50)}`,
      "utf-8"
    );
    expect(() =>
      parseCoberturaFile(unclosedFile, {
        chunkSizeBytes: 128,
        maxCarryOverChars: 256,
      })
    ).toThrow(/unclosed <class> block/i);
  });
});
