import { stripVTControlCharacters } from "node:util";
import type { WarningOptions } from "../types.js";

interface Finding {
  code: string;
  message: string;
  details: string[];
  suggestion: string;
}

export function analyzeViteBuild(lines: Iterable<string>) {
  const warnings: Finding[] = [];
  const builds: string[] = [];
  const errors = new Set<string>();
  const chunks = new Map<string, number>();
  let pendingStage = false;
  let stage = "build";
  let timing: Finding | undefined;
  let native: Finding | undefined;
  const budgets = new Map<number, Finding>();
  function add(code: string, message: string, suggestion: string, details: string[] = []) {
    const item = { code, message, suggestion, details };
    warnings.push(item);
    return item;
  }

  for (const raw of lines) {
    const line = stripVTControlCharacters(raw).trim();
    if (!line) continue;
    const start = line.match(/^vite v\S+ building (\S+)/i);
    if (start) {
      stage = start[1];
      pendingStage = true;
      timing = undefined;
    }
    const done = line.match(/^(?:✓ )?built in (.+)$/i);
    if (done) {
      builds.push(stage + " " + done[1]);
      pendingStage = false;
    }

    // A URL asset such as an external worker may also end in .js. Vite's
    // reporter prints a gzip column for bundled JS in the standard build.
    const asset = line.match(/^(.+?\.m?js)\s+([\d,.]+)\s+kB\s*[│|]\s*gzip:/i);
    if (asset) chunks.set(asset[1], Number(asset[2].replaceAll(",", "")));
    if (/^\(!\) Your Vite config uses/.test(line)) {
      native ??= add("NATIVE_CONFIG", "Imports incompatible with the native config loader",
        "Add explicit file extensions and JSON import attributes. Verify both configs with --configLoader native.");
    } else if (native && /^-\s+(?:JSON )?import /.test(line)) {
      native.details.push(line.slice(2).replace(/\)\. Add.*$/, ")"));
    } else if (/^\(!\) Some chunks are larger/.test(line)) {
      const limit = Number(line.match(/larger than ([\d,.]+) kB/)?.[1].replaceAll(",", ""));
      const item = add("LARGE_CHUNKS", line.slice(4).split(". Consider")[0],
        "Check route entry points and defer optional features. Compare first-load bytes and requests before changing the limit.");
      if (Number.isFinite(limit)) budgets.set(limit, item);
    } else if (line.startsWith("[INEFFECTIVE_DYNAMIC_IMPORT]")) {
      const evidence = line.slice(line.indexOf("]") + 1).trim();
      add("INEFFECTIVE_DYNAMIC_IMPORT", evidence.split(" is dynamically")[0],
        "Find the static importer or barrel. Keep one loading strategy, then verify the route graph.", [evidence]);
    } else if (line.startsWith("[MODULE_LEVEL_DIRECTIVE]")) {
      add("MODULE_LEVEL_DIRECTIVE", line.slice(line.indexOf("]") + 1).trim(),
        "Check the dependency entry point and React runtime compatibility before changing compiler directives.");
    } else if (line.startsWith("[PLUGIN_TIMINGS]")) {
      timing = add("PLUGIN_TIMINGS", stage + " · " + line.slice(line.indexOf("]") + 1).trim(),
        "Profile the most expensive hook on a repeat build. Overlapping callbacks cannot be added together.");
    } else if (timing && /^[\d.]+(?:ms|s)\s+\d+%\s+.*\bplugin /.test(line)) {
      timing.details.push(line.replace(/\s+/g, " "));
    } else if (/^(?:\(!\)|\[vite:warn\]|warn(?:ing)?[: ])/i.test(line)) {
      add("BUILD_WARNING", line, "Review the warning and its plugin configuration.");
    } else if (/failed to resolve import ["']|could not resolve ["']/i.test(line)) {
      errors.add(line);
    } else if (/^(?:error during build:|failed to load config|(?:✗\s*)?build failed|\w*Error:|\[UNRESOLVED_IMPORT\]|\[PARSE_ERROR\]|\[MISSING_EXPORT\]|\[vite:[^\]]+\]\s+.*(?:failed|error)|.*\berror TS\d+:|\[ELIFECYCLE\])/i.test(line)) {
      errors.add(line);
    }
  }
  for (const [limit, item] of budgets) {
    item.details = [...chunks].filter(([, size]) => size > limit)
      .sort((a,b) => b[1] - a[1]).map(([path,size]) => path + "  " + size + " kB");
  }
  if (pendingStage && !errors.size) errors.add("Missing completion for the " + stage + " build.");
  return { builds, errors: [...errors], warnings };
}

export type BuildReport = ReturnType<typeof analyzeViteBuild>;

export function asWarning(item: Finding, verbose = false): WarningOptions {
  const count = item.details.length;
  const shown = verbose ? count : Math.min(count, 3);
  const evidence = item.details.slice(0, shown);
  if (item.code === "INEFFECTIVE_DYNAMIC_IMPORT") {
    return { title: item.code, warning: evidence[0], suggestion: item.suggestion };
  }
  const more = shown < count ? " (+" + (count - shown) + " more, use --verbose)" : "";
  return {
    title: item.code + (count > 1 ? " (" + count + ")" : ""),
    warning: [item.message, ...evidence].join(" · ") + more,
    suggestion: item.suggestion,
  };
}

