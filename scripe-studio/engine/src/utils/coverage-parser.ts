import { readdirSync, statSync, readFileSync, existsSync } from "fs";
import { join } from "path";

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

export function parseCoberturaFile(filePath: string): { totalLines: number; coveredLines: number; classes: ParsedClass[] } {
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

export function getCoverageStats(testResultsDir: string, threshold = 80.0) {
  const files = findCoverageFiles(testResultsDir);
  let totalLines = 0;
  let coveredLines = 0;
  const classes: ParsedClass[] = [];

  for (const file of files) {
    const result = parseCoberturaFile(file);
    totalLines += result.totalLines;
    coveredLines += result.coveredLines;
    classes.push(...result.classes);
  }

  if (totalLines === 0) {
    return {
      percent: 0,
      passed: false,
      totalLines: 0,
      coveredLines: 0,
      classes: []
    };
  }

  const percent = (coveredLines / totalLines) * 100;
  return {
    percent,
    passed: percent >= threshold,
    totalLines,
    coveredLines,
    classes
  };
}
