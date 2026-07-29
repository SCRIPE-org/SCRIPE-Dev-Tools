import { readdirSync, statSync, readFileSync, existsSync } from "fs";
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

interface ParsedClass {
      name: string;
      covered: number;
      total: number;
      rate: number;
}

interface FileParseResult {
      totalLines: number;
      coveredLines: number;
      classes: ParsedClass[];
}

/**
 * Parse a single Cobertura XML file and extract line coverage metrics
 * for CQRS Handlers and Domain Entities.
 */
export function parseCoberturaFile(filePath: string): FileParseResult {
      const xml = readFileSync(filePath, "utf-8");
      const classRegex = /<class\s+([^>]+)>([\s\S]*?)<\/class>/g;
      
      let match;
      let totalLines = 0;
      let coveredLines = 0;
      const classes: ParsedClass[] = [];

      while ((match = classRegex.exec(xml)) !== null) {
            const classTag = match[1];
            const classBody = match[2];

            const nameMatch = /name="([^"]+)"/.exec(classTag);
            if (!nameMatch) continue;
            const className = nameMatch[1];

            // Match CQRS Handlers and Domain Entities (including compiler-generated state machines)
            const isHandler = className.endsWith("CommandHandler") || 
                              className.endsWith("QueryHandler") ||
                              className.includes("CommandHandler/") ||
                              className.includes("QueryHandler/");
            
            const isEntity = className.includes(".Domain.Entities.") || 
                             className.includes(".Domain.Entities/");

            if (isHandler || isEntity) {
                  let classTotal = 0;
                  let classCovered = 0;

                  const lineRegex = /<line\s+[^>]*hits="(\d+)"/g;
                  let lineMatch;
                  while ((lineMatch = lineRegex.exec(classBody)) !== null) {
                        classTotal++;
                        if (lineMatch[1] !== "0") {
                              classCovered++;
                        }
                  }

                  if (classTotal > 0) {
                        totalLines += classTotal;
                        coveredLines += classCovered;
                        classes.push({
                              name: className,
                              covered: classCovered,
                              total: classTotal,
                              rate: classCovered / classTotal
                        });
                  }
            }
      }

      return { totalLines, coveredLines, classes };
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
 * Scan all coverage reports and calculate global metrics for target classes.
 */
export function checkBackendCoverage(testResultsDir: string, threshold = 80.0): CoverageReport {
      const files = findCoverageFiles(testResultsDir);
      let totalLines = 0;
      let coveredLines = 0;
      const details: string[] = [];
      let classesCount = 0;

      for (const file of files) {
            const result = parseCoberturaFile(file);
            totalLines += result.totalLines;
            coveredLines += result.coveredLines;
            classesCount += result.classes.length;
            for (const c of result.classes) {
                  details.push(`${c.name}: ${(c.rate * 100).toFixed(1)}% (${c.covered}/${c.total} lines)`);
            }
      }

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
