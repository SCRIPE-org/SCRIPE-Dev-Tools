// ─── Infrastructure Registrar ────────────────────────────────────
// Registers: docker, release, health, logs, monitoring, architecture
//   intelligence, and all remaining devops commands

import type { Command } from "commander";
import { dockerUpCommand, dockerDownCommand, dockerBuildCommand, dockerLogsCommand, dockerStatusCommand } from "../commands/docker.js";
import { releaseCommand, healthCommand, logsCommand } from "../commands/advanced.js";
import { benchmarkCommand, changelogCommand, publishCommand, initContributorCommand, reportCommand, ciPipelineCommand, upgradeCommand, traceCommand } from "../commands/enterprise.js";
import { graphCommand, statsCommand, diffCommand, inspectCommand, unusedCommand, complexityCommand, coverageMergeCommand, searchCommand, openCommand } from "../commands/architecture.js";
import { configShowCommand, configGetCommand, configSetCommand, configResetCommand } from "../commands/config.js";
import { archCheckCommand } from "../commands/arch-check.js";
import {
  astraflowInstallCommand, astraflowUpdateCommand, astraflowUninstallCommand, astraflowStatusCommand,
  astraflowVersionsCommand, astraflowPassthroughCommand, astraflowRawCommand,
} from "../commands/astraflow.js";
import {
  astraflowBaselineCommand, astraflowBaselinesCommand, astraflowCompareCommand,
  astraflowExportCommand, astraflowDoctorCommand,
} from "../commands/astraflow-workflows.js";

export function registerInfraCommands(program: Command): void {
  // ── Docker ──
  const docker = program.command("docker").description("Docker compose management");
  docker.command("up").description("Start Docker services")
    .argument("[services...]", "Specific services to start")
    .option("--monolith", "Use docker-compose.monolith.yml")
    .option("--observability", "Use docker-compose.observability.yml")
    .option("--monitoring", "Use docker-compose.monitoring.yml")
    .option("--all", "Merge all compose files")
    .option("-d, --detach", "Detached mode (default: true)")
    .option("-f, --file <path>", "Custom compose file")
    .option("--dry-run", "Show command only")
    .action((services, opts) => dockerUpCommand(services, opts));
  docker.command("down").description("Stop Docker services")
    .option("--monolith", "docker-compose.monolith.yml")
    .option("--all", "All compose files")
    .option("-v, --volumes", "Also remove volumes")
    .option("--dry-run", "Preview")
    .action((opts) => dockerDownCommand(opts));
  docker.command("build").description("Build Docker images")
    .argument("[service]", "Specific service to build")
    .option("--no-cache", "Force rebuild without cache")
    .option("--dry-run", "Show command only")
    .action((service, opts) => dockerBuildCommand(service, opts));
  docker.command("logs").description("View Docker service logs")
    .argument("[service]", "Specific service")
    .option("-f, --follow", "Follow log output")
    .option("--tail <n>", "Last N lines")
    .action((service, opts) => dockerLogsCommand(service, opts));
  docker.command("status").description("Show running containers and health")
    .option("--json", "JSON output")
    .action((opts) => dockerStatusCommand(opts));

  // ── AstraFlow (manages and calls the AstraFlow.Cli dotnet tool) ──
  const astraflow = program.command("astraflow").description("Install, manage and call the AstraFlow CLI (inspect, validate, report, diff, graph, scan)");
  astraflow.command("install").description("Restore pinned local tools or install an explicit standalone AstraFlow.Cli version")
    .option("--tool-version <v>", "Exact stable version for standalone use, must match project pins when present")
    .option("--dry-run", "Show command only")
    .action((opts) => astraflowInstallCommand(opts));
  astraflow.command("update").description("Restore reviewed local pins or update standalone AstraFlow.Cli without downgrading")
    .option("--tool-version <v>", "Exact stable version for standalone use, must match project pins when present")
    .option("--dry-run", "Show command only")
    .action((opts) => astraflowUpdateCommand(opts));
  astraflow.command("uninstall").description("Uninstall the standalone global AstraFlow.Cli outside a managed project")
    .option("--dry-run", "Show command only")
    .action((opts) => astraflowUninstallCommand(opts));
  astraflow.command("status").description("Show installed vs pinned AstraFlow CLI version")
    .option("--json", "JSON output")
    .action((opts) => astraflowStatusCommand(opts));
  astraflow.command("versions").description("List the pinned AstraFlow package family versions")
    .option("--json", "JSON output")
    .action((opts) => astraflowVersionsCommand(opts));
  astraflow.command("inspect").description("Inspect handlers, notifications, mappings or projections")
    .argument("[target...]", "handlers|notifications|mappings|projections and/or a path (default: SCRIPE-Backend)")
    .option("--detail", "Include detailed rows")
    .option("-o, --output <fmt>", "json | markdown | sarif | text")
    .option("--dry-run", "Show command only")
    .option("--out <file>", "Save the output to a file")
    .action((target, opts) => astraflowPassthroughCommand("inspect", target ?? [], opts));
  astraflow.command("validate").description("Validate AstraFlow registrations and mapping plans")
    .argument("[path...]", "Path to analyze (default: SCRIPE-Backend)")
    .option("-o, --output <fmt>", "json | markdown | sarif | text")
    .option("--dry-run", "Show command only")
    .option("--out <file>", "Save the output to a file")
    .action((path, opts) => astraflowPassthroughCommand("validate", path ?? [], opts));
  astraflow.command("report").description("Generate a full AstraFlow report")
    .argument("[path...]", "Path to analyze (default: SCRIPE-Backend)")
    .option("-o, --output <fmt>", "json | markdown | sarif | text")
    .option("--dry-run", "Show command only")
    .option("--out <file>", "Save the output to a file")
    .action((path, opts) => astraflowPassthroughCommand("report", path ?? [], opts));
  astraflow.command("diff").description("Diff two AstraFlow JSON reports")
    .argument("<before>", "Earlier report (json)")
    .argument("<after>", "Later report (json)")
    .option("-o, --output <fmt>", "json | markdown | text")
    .option("--dry-run", "Show command only")
    .option("--out <file>", "Save the output to a file")
    .action((before, after, opts) => astraflowPassthroughCommand("diff", [before, after], opts));
  astraflow.command("graph").description("Export the handler/mapping graph")
    .argument("[path...]", "Path to analyze (default: SCRIPE-Backend)")
    .option("-f, --format <format>", "Graph output format (mermaid, dot, canvas-json)")
    .option("--style <style>", "Graph layout style (relational, pipeline, events)")
    .option("--group-by <groupBy>", "Cluster grouping (module, feature)")
    .option("-o, --output-file <file>", "Save graph output to file")
    .option("--direction <dir>", "TB | LR")
    .option("--cluster", "Cluster nodes by module")
    .option("--dry-run", "Show command only")
    .option("--out <file>", "Save the output to a file")
    .action((path, opts) => astraflowPassthroughCommand("graph", path ?? [], opts));
  astraflow.command("scan").description("Scan for MediatR / AutoMapper usage that can migrate to AstraFlow")
    .argument("[path...]", "Path to analyze (default: SCRIPE-Backend)")
    .option("-o, --output <fmt>", "json | markdown | text")
    .option("--dry-run", "Show command only")
    .option("--out <file>", "Save the output to a file")
    .action((path, opts) => astraflowPassthroughCommand("scan", path ?? [], opts));
  astraflow.command("baseline").description("Save a JSON report as a named baseline (.scripe/astraflow/baselines)")
    .argument("[name]", "Baseline name (default: baseline)")
    .argument("[path]", "Path to analyze (default: SCRIPE-Backend)")
    .option("--json", "JSON output")
    .action((name, path, opts) => astraflowBaselineCommand(name, path, opts));
  astraflow.command("baselines").description("List saved baselines")
    .option("--json", "JSON output")
    .action((opts) => astraflowBaselinesCommand(opts));
  astraflow.command("compare").description("Report now and diff against a saved baseline")
    .argument("[name]", "Baseline name (default: baseline)")
    .argument("[path]", "Path to analyze (default: SCRIPE-Backend)")
    .option("-o, --output <fmt>", "json | markdown | text (default: summary)")
    .option("--fail-on-change", "Exit 1 when anything was added or removed (CI gate)")
    .option("--json", "JSON output")
    .action((name, path, opts) => astraflowCompareCommand(name, path, opts));
  astraflow.command("export").description("Write every report format, both graph formats, scan and validate to a folder")
    .argument("[path]", "Path to analyze (default: SCRIPE-Backend)")
    .option("--out <dir>", "Output folder (default: reports/astraflow/<timestamp>)")
    .option("--json", "JSON output")
    .action((path, opts) => astraflowExportCommand(path, opts));
  astraflow.command("doctor").description("Check the CLI, package family lockstep, central package management and generator isolation")
    .option("--json", "JSON output")
    .action((opts) => astraflowDoctorCommand(opts));
  astraflow.command("run").description("Run any raw AstraFlow CLI command: scripe astraflow run -- <args>")
    .argument("<args...>", "Raw arguments forwarded to astraflow")
    .allowUnknownOption()
    .option("--dry-run", "Show command only")
    .action((args, opts) => astraflowRawCommand(args, opts));

  // ── Release ──
  program.command("release").description("Version bump + changelog + git tag")
    .argument("<type>", "patch | minor | major")
    .option("--tag", "Create git tag and push")
    .option("--changelog-only", "Generate CHANGELOG.md only")
    .option("--dry-run", "Preview changes")
    .action((type, opts) => releaseCommand(type, opts));

  // ── Monitoring ──
  program.command("health").description("Check application health endpoints")
    .argument("[url]", "Base URL (default: http://localhost:5035)")
    .option("--ready", "Check /health/ready (readiness probe)")
    .option("--watch", "Poll every 5s with live status")
    .option("--json", "JSON output")
    .action((url, opts) => healthCommand(url, opts));

  program.command("logs").description("Tail application logs")
    .argument("<source>", "backend | docker")
    .argument("[service]", "Docker service name")
    .option("--level <level>", "Filter by log level (Error, Warning, etc.)")
    .option("--since <duration>", "Time filter (e.g., 1h, 30m)")
    .option("--json", "Raw structured JSON")
    .action((source, service, opts) => logsCommand(source, service, opts));

  program.command("trace").description("OpenTelemetry trace viewer")
    .option("-p, --port <port>", "Port", "5001")
    .action((opts) => traceCommand(opts));

  // ── DevOps ──
  program.command("benchmark").description("HTTP load test")
    .argument("<url>", "Target URL")
    .option("--rps <n>", "Requests per second", "50")
    .option("--duration <dur>", "Duration", "10s")
    .action((url, opts) => benchmarkCommand(url, opts));

  program.command("changelog").description("Generate CHANGELOG from git commits")
    .option("--since <ref>", "Git reference", "HEAD~50")
    .option("-o, --output <path>", "Output file")
    .action((opts) => changelogCommand(opts));

  program.command("publish").description("Build + package for deployment")
    .option("-t, --target <target>", "Target: docker | zip | azure", "docker")
    .option("--tag", "Tag git release")
    .action((opts) => publishCommand(opts));

  program.command("init-contributor").description("Setup new contributor environment")
    .action(() => initContributorCommand());

  program.command("report").description("Generate platform health report")
    .option("--format <format>", "Format: text | json | html", "text")
    .option("-o, --output <path>", "Output file")
    .action((opts) => reportCommand(opts));

  program.command("ci-pipeline").description("Generate CI/CD pipeline config")
    .option("-p, --provider <provider>", "Provider: github | gitlab | azure", "github")
    .action((opts) => ciPipelineCommand(opts));

  program.command("upgrade").description("Rebuild CLI from latest source")
    .action(() => upgradeCommand());

  // ── Architecture Intelligence ──
  program.command("search").description("Full-text search across codebase")
    .argument("<query>", "Search query")
    .option("--scope <scope>", "Scope: backend | frontend | all", "all")
    .option("--max <n>", "Max results", "25")
    .action((query, opts) => searchCommand(query, opts));

  program.command("open").description("Quick navigation shortcuts")
    .argument("<target>", "Target: studio | swagger | frontend | dashboard | <module>")
    .action((target) => openCommand(target));

  program.command("graph").description("Module dependency graph visualization")
    .option("--format <format>", "Output format: mermaid | json", "mermaid")
    .option("--json", "JSON output")
    .action((opts) => graphCommand(opts));

  program.command("stats").description("Codebase metrics dashboard")
    .option("--json", "JSON output")
    .action((opts) => statsCommand(opts));

  program.command("diff").description("Show module changes since a reference")
    .argument("<module>", "Module name")
    .option("--since <ref>", "Git reference (tag, branch, commit)", "HEAD~10")
    .action((mod, opts) => diffCommand(mod, opts));

  program.command("inspect").description("Deep module inspection")
    .argument("<module>", "Module name")
    .action((mod) => inspectCommand(mod));

  program.command("unused").description("Dead code detection")
    .option("-t, --type <type>", "What to scan: permissions | endpoints | imports", "permissions")
    .option("-m, --module <name>", "Specific module")
    .action((opts) => unusedCommand(opts));

  program.command("complexity").description("Cyclomatic complexity report")
    .option("-m, --module <name>", "Specific module")
    .action((opts) => complexityCommand(opts));

  program.command("coverage").description("Merge coverage reports")
    .command("merge")
    .description("Merge backend and frontend lcov/cobertura coverage reports")
    .option("-o, --output <path>", "Output directory")
    .action((opts) => coverageMergeCommand(opts));

  program.command("arch-check").description("Scan codebase for architecture compliance violations")
    .option("--target <target>", "Scan target: all, frontend, backend, mobile", "all")
    .option("--depth <depth>", "Scan depth: quick, standard, deep", "deep")
    .option("-m, --module <modules...>", "Scan specific module(s)")
    .option("--exclude <modules...>", "Exclude module(s) from scan")
    .option("--rules <rules...>", "Run specific rule IDs only (e.g., FE-001 BE-007)")
    .option("--changed", "Restrict scan findings to files changed against git base ref")
    .option("--base <ref>", "Compare changed files against specified git base ref (implies --changed)")
    .option("--export <format>", "Export report: docx, html, json")
    .option("-o, --output <path>", "Export output directory", "./reports")
    .option("--json", "Output raw JSON to stdout")
    .option("--fix", "Automatically remediate architecture violations where possible")
    .action(async (opts) => { await archCheckCommand(opts); });

  const config = program.command("config").description("Platform and diagnostics configuration management")
    .option("--resolved", "Show resolved values")
    .option("--json", "JSON output")
    .action((opts) => configShowCommand(opts));

  config.command("show").description("Display configuration dashboard")
    .option("--resolved", "Show resolved values")
    .option("--json", "JSON output")
    .action((opts) => configShowCommand(opts));

  config.command("get").description("Get a dot-separated configuration value")
    .argument("<key>", "Key path (e.g. diagnostics.showWarnings, defaults.env)")
    .option("--json", "JSON output")
    .action((key, opts) => configGetCommand(key, opts));

  config.command("set").description("Set a dot-separated configuration value in scripe.config.json")
    .argument("<key>", "Key path (e.g. diagnostics.showWarnings, defaults.env)")
    .argument("<value>", "Value to set (boolean, string, or number)")
    .action((key, val) => configSetCommand(key, val));

  config.command("reset").description("Reset a configuration section to baseline defaults")
    .argument("[section]", "Section to reset (e.g. diagnostics)", "diagnostics")
    .action((section) => configResetCommand(section));
}
