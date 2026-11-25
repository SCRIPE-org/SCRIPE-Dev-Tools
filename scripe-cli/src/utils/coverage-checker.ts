import { readdirSync, statSync, openSync, readSync, closeSync, existsSync } from "fs";
import { StringDecoder } from "string_decoder";
import { join } from "path";
import { execSync } from "child_process";
import chalk from "chalk";

/**
 * Check if the Docker daemon is running locally.
 */
export function isDockerRunning(): boolean {
      try {
            execSync("docker info", { stdio: "ignore" });
            return true;
      } catch {
            return false;
      }
}

/**
 * Recursively find all "coverage.cobertura.xml" files under a directory.
 */
export function findCoverageFiles(dir: string): string[] {
      const results: string[] = [];
      if (!existsSync(dir)) return results;
      const list = readdirSync(dir);
      for (const file of list) {
            const path = join(dir, file);
            const stat = statSync(path);
            if (stat && stat.isDirectory()) {
                  results.push(...findCoverageFiles(path));
            } else if (file === "coverage.cobertura.xml") {
                  results.push(path);
            }
      }
      return results;
}

export interface ParsedClass {
      name: string;
      covered: number;
      total: number;
      rate: number;
}

export interface FileParseResult {
      totalLines: number;
      coveredLines: number;
      classes: ParsedClass[];
      /** Deduplicated per-line hit counts keyed by className -> (lineNumber -> maxHits). */
      lineHits: Map<string, Map<number, number>>;
}

function summarizeLineHits(lineHits: Map<string, Map<number, number>>): {
      totalLines: number;
      coveredLines: number;
      classes: ParsedClass[];
} {
      let totalLines = 0;
      let coveredLines = 0;
      const classes: ParsedClass[] = [];

      for (const [className, lines] of lineHits.entries()) {
            const classTotal = lines.size;
            if (classTotal === 0) continue;

            let classCovered = 0;
            for (const hits of lines.values()) {
                  if (hits > 0) {
                        classCovered++;
                  }
            }

            totalLines += classTotal;
            coveredLines += classCovered;
            classes.push({
                  name: className,
                  covered: classCovered,
                  total: classTotal,
                  rate: classCovered / classTotal,
            });
      }

      return { totalLines, coveredLines, classes };
}

export const MAX_COBERTURA_FILE_BYTES = 512 * 1024 * 1024; // 512 MB
export const MAX_COBERTURA_CARRY_OVER_CHARS = 32 * 1024 * 1024; // 32 MB
export const DEFAULT_COBERTURA_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB

export interface ParseCoberturaOptions {
      chunkSizeBytes?: number;
      maxCarryOverChars?: number;
}

function isAsciiWhitespace(code: number): boolean {
      return code === 32 || code === 9 || code === 10 || code === 13;
}

function findLastClassOpenTag(segment: string): { openIdx: number; tagCloseIdx: number } | null {
      let pos = segment.length;
      while (pos > 0) {
            const openIdx = segment.lastIndexOf("<class", pos - 1);
            if (openIdx === -1) return null;

            const afterTag = segment.charCodeAt(openIdx + 6);
            if (isAsciiWhitespace(afterTag)) {
                  const tagCloseIdx = segment.indexOf(">", openIdx + 6);
                  if (tagCloseIdx !== -1 && segment.charCodeAt(tagCloseIdx - 1) !== 47 /* '/' */) {
                        return { openIdx, tagCloseIdx };
                  }
            }
            pos = openIdx;
      }
      return null;
}

function findUnclosedClassStart(carry: string): number {
      let pos = carry.length;
      while (pos > 0) {
            const openIdx = carry.lastIndexOf("<class", pos - 1);
            if (openIdx === -1) return -1;

            // `<class` right at chunk end — whitespace may arrive in next chunk.
            if (openIdx + 6 === carry.length) {
                  return openIdx;
            }

            const afterTag = carry.charCodeAt(openIdx + 6);
            if (isAsciiWhitespace(afterTag)) {
                  const tagCloseIdx = carry.indexOf(">", openIdx + 6);
                  // Either opening tag isn't closed yet or it isn't self-closing `<class ... />`.
                  if (tagCloseIdx === -1 || carry.charCodeAt(tagCloseIdx - 1) !== 47 /* '/' */) {
                        return openIdx;
                  }
                  // Found a completed self-closing <class .../> — nothing before it can be unclosed.
                  return -1;
            }
            pos = openIdx;
      }
      return -1;
}

function processClassSegment(segment: string, lineHits: Map<string, Map<number, number>>): void {
      const tag = findLastClassOpenTag(segment);
      if (!tag) return;

      const classTag = segment.slice(tag.openIdx + 6, tag.tagCloseIdx);
      const nameMatch = /name="([^"]+)"/.exec(classTag);
      if (!nameMatch) return;
      const className = nameMatch[1];

      // Match CQRS Handlers and Domain Entities (including compiler-generated state machines)
      const isHandler = className.endsWith("CommandHandler") ||
                        className.endsWith("QueryHandler") ||
                        className.includes("CommandHandler/") ||
                        className.includes("QueryHandler/");

      const isEntity = className.includes(".Domain.Entities.") ||
                       className.includes(".Domain.Entities/");

      if (!isHandler && !isEntity) return;

      const classBody = segment.slice(tag.tagCloseIdx + 1);
      let classLines = lineHits.get(className);

      const lineRegex = /<line\s+([^>]+)>/g;
      let lineMatch;
      while ((lineMatch = lineRegex.exec(classBody)) !== null) {
            const attrs = lineMatch[1];
            const numberMatch = /\bnumber="(\d+)"/.exec(attrs);
            const hitsMatch = /\bhits="(\d+)"/.exec(attrs);
            if (!numberMatch || !hitsMatch) continue;

            const lineNumber = Number.parseInt(numberMatch[1], 10);
            const currentHits = Number.parseInt(hitsMatch[1], 10);

            if (!classLines) {
                  classLines = new Map<number, number>();
                  lineHits.set(className, classLines);
            }

            const existingHits = classLines.get(lineNumber);
            classLines.set(
                  lineNumber,
                  existingHits === undefined ? currentHits : Math.max(existingHits, currentHits)
            );
      }
}

function drainCompleteClasses(
      carry: string,
      lineHits: Map<string, Map<number, number>>,
      filePath: string,
      maxCarryOverChars: number,
      isEof: boolean
): string {
      let searchFrom = 0;
      let closeIdx: number;
      while ((closeIdx = carry.indexOf("</class>", searchFrom)) !== -1) {
            processClassSegment(carry.slice(searchFrom, closeIdx), lineHits);
            searchFrom = closeIdx + 8; // "</class>".length
      }

      let remainder = searchFrom > 0 ? carry.slice(searchFrom) : carry;
      if (isEof) return "";

      const unclosedStart = findUnclosedClassStart(remainder);
      if (unclosedStart > 0) {
            remainder = remainder.slice(unclosedStart);
      } else if (unclosedStart === -1 && remainder.length > 6) {
            // Preserve up to 6 trailing characters in case `<class` is split across the chunk edge.
            remainder = remainder.slice(-6);
      }

      if (remainder.length > maxCarryOverChars) {
            throw new Error(
                  `Coverage report "${filePath}" contains an unclosed <class> block exceeding maximum carry-over limit of ${maxCarryOverChars} characters (${(maxCarryOverChars / (1024 * 1024)).toFixed(0)} MB).`
            );
      }

      return remainder;
}

/**
 * Parse a single Cobertura XML file using bounded synchronous chunked streaming
 * and extract deduplicated per-line hit counts keyed by (className, lineNumber)
 * for CQRS Handlers and Domain Entities.
 */
export function parseCoberturaFile(filePath: string, options?: ParseCoberturaOptions): FileParseResult {
      const fileSize = statSync(filePath).size;
      if (fileSize > MAX_COBERTURA_FILE_BYTES) {
            throw new Error(
                  `Coverage report "${filePath}" (${fileSize} bytes) exceeds maximum allowed size of ${MAX_COBERTURA_FILE_BYTES} bytes (512 MB).`
            );
      }

      const chunkSizeBytes = Math.max(1, options?.chunkSizeBytes ?? DEFAULT_COBERTURA_CHUNK_BYTES);
      const maxCarryOverChars = Math.max(64, options?.maxCarryOverChars ?? MAX_COBERTURA_CARRY_OVER_CHARS);
      const lineHits = new Map<string, Map<number, number>>();
      const buffer = Buffer.allocUnsafe(chunkSizeBytes);
      const decoder = new StringDecoder("utf8");
      let carry = "";

      const fd = openSync(filePath, "r");
      try {
            while (true) {
                  const bytesRead = readSync(fd, buffer, 0, chunkSizeBytes, null);
                  if (bytesRead === 0) break;

                  const chunk = decoder.write(buffer.subarray(0, bytesRead));
                  if (chunk.length > 0) {
                        carry = drainCompleteClasses(carry + chunk, lineHits, filePath, maxCarryOverChars, false);
                  }
            }

            const trailing = decoder.end();
            if (trailing.length > 0 || carry.length > 0) {
                  drainCompleteClasses(carry + trailing, lineHits, filePath, maxCarryOverChars, true);
            }
      } finally {
            closeSync(fd);
      }

      const { totalLines, coveredLines, classes } = summarizeLineHits(lineHits);
      return { totalLines, coveredLines, classes, lineHits };
}

export interface CoverageReport {
      percent: number;
      passed: boolean;
      totalLines: number;
      coveredLines: number;
      classesCount: number;
      details: string[];
}

/**
 * Scan all coverage reports, deduplicate per-line hit counts across all
 * coverage.cobertura.xml files by (className, lineNumber) using max hits,
 * and calculate global metrics for target classes.
 */
export function checkBackendCoverage(testResultsDir: string, threshold = 80.0): CoverageReport {
      const files = findCoverageFiles(testResultsDir);
      const mergedLineHits = new Map<string, Map<number, number>>();

      for (const file of files) {
            const result = parseCoberturaFile(file);
            for (const [className, classLines] of result.lineHits.entries()) {
                  let mergedClassLines = mergedLineHits.get(className);
                  if (!mergedClassLines) {
                        mergedClassLines = new Map<number, number>();
                        mergedLineHits.set(className, mergedClassLines);
                  }

                  for (const [lineNumber, currentHits] of classLines.entries()) {
                        const existingHits = mergedClassLines.get(lineNumber);
                        mergedClassLines.set(
                              lineNumber,
                              existingHits === undefined ? currentHits : Math.max(existingHits, currentHits)
                        );
                  }
            }
      }

      const { totalLines, coveredLines, classes } = summarizeLineHits(mergedLineHits);
      const classesCount = classes.length;
      const details = classes.map(
            (c) => `${c.name}: ${(c.rate * 100).toFixed(1)}% (${c.covered}/${c.total} lines)`
      );

      if (totalLines === 0) {
            return {
                  percent: 0,
                  passed: false,
                  totalLines: 0,
                  coveredLines: 0,
                  classesCount: 0,
                  details: ["No coverage reports found or no matching classes were evaluated."]
            };
      }

      const percent = (coveredLines / totalLines) * 100;
      const passed = percent >= threshold;
      return {
            percent,
            passed,
            totalLines,
            coveredLines,
            classesCount,
            details
      };
}
