// ─── Scaffolding Command Registrar ────────────────────────────────
// Registers: new-module, new-feature, remove-module, remove-feature,
//            add-bg-service, remove-bg-service, sync-api, rebrand, scaffold full

import type { Command } from "commander";
import { UnsupportedCapabilitySelectionError } from "../utils/shared-foundations-capabilities.js";
import { mergeCommandOptions } from "../utils/command-options.js";
import { newModuleCommand } from "../commands/new-module.js";
import { newFeatureCommand } from "../commands/new-feature.js";
import { removeModuleCommand } from "../commands/remove-module.js";
import { removeFeatureCommand } from "../commands/remove-feature.js";
import { addBgServiceCommand } from "../commands/add-bg-service.js";
import { removeBgServiceCommand } from "../commands/remove-bg-service.js";
import { syncApiCommand } from "../commands/sync-api.js";
import { rebrandCommand } from "../commands/rebrand.js";
import { scaffoldFullCommand } from "../commands/enterprise.js";

export function registerScaffoldingCommands(program: Command): void {
  program.command("new-module")
    .description("Create a new full-stack module (backend 3-project structure + frontend module). Shared capability choices: see docs/shared-foundations-generation.md (inherited hooks, opt-ins and module-owned policy).")
    .argument("<name>", "Module name in PascalCase (e.g., Products, Inventory)")
    .option("--from-blueprint <file>", "Create the module and all its entities from a .scripe-blueprint.json file")
    .option("--backend-only", "Generate only backend module")
    .option("--frontend-only", "Generate only frontend module")
    .option("--entity <name>", "Name of the first entity (default: singularized module name)")
    .option("--with-no-entity", "Create module without initial entity (bare skeleton)")
    .option("--no-cache", "Skip cache integration on queries/commands (default: cacheable)")
    .option("--no-cleaner-bg-service", "Skip soft-delete cleanup job generation")
    .option("--no-custom-fields", "Skip generating an entity-type-catalog registration for this entity")
    .option("--with-webhooks", "Include IWebhookEmitter on generated CRUD commands; does not select transactional Outbox/Inbox workflow behavior (see docs/shared-foundations-generation.md)")
    .option("--idempotent", "Require durable idempotency; currently fails closed until module receipt/fingerprint and transaction policies are defined")
    .option("--lookup-provider", "Generate a tenant-scoped Name picker for a small reference catalog (substring search can scan authorized rows)")
    .option("--import-export", "Generate tenant-scoped Data Exchange provider (Excel/CSV Import, Export, Smart Template) and wire GenericCrudView toolbar actions")
    .option("--workspace-type <type>", "Workspace type: User | Module (default: Module)")
    .option("--context-scope <scope>", "Visibility context scope: Both | PlatformOnly | TenantOnly (default: TenantOnly)")
    .option("--feature-flag <flag>", "License gating feature flag (default: auto-generated {ModuleName}.Access)")
    .option("--home-route <route>", "Landing route under tenant context (default: /{entityPluralKebab})")
    .option("--platform-home-route <route>", "Landing route under platform context (default: null)")
    .option("--required-permission <permission>", "Explicit permission required to access the workspace (default: null)")
    .option("--color-hue <hue>", "OKLCH color hue angle (0-360, default: random)")
    .option("--workspace <workspace>", "Frontend workspace directory (e.g. user, billing, hrms, shared)")
    .option("--dry-run", "Preview files without creating them")
    .action(async (name: string, opts: Record<string, unknown>) => {
      await newModuleCommand(name, {
        fromBlueprint: opts.fromBlueprint as string | undefined,
        backendOnly: opts.backendOnly as boolean | undefined,
        frontendOnly: opts.frontendOnly as boolean | undefined,
        noCache: opts.cache === false,
        noCleanerBgService: opts.cleanerBgService === false,
        noCustomFields: opts.customFields === false,
        entity: opts.entity as string | undefined,
        withNoEntity: opts.withNoEntity as boolean | undefined,
        withWebhooks: opts.withWebhooks as boolean | undefined,
        idempotent: opts.idempotent as boolean | undefined,
        lookupProvider: opts.lookupProvider as boolean | undefined,
        importExport: opts.importExport as boolean | undefined,
        workspaceType: opts.workspaceType as string | undefined,
        contextScope: opts.contextScope as string | undefined,
        featureFlag: opts.featureFlag as string | undefined,
        homeRoute: opts.homeRoute as string | undefined,
        platformHomeRoute: opts.platformHomeRoute as string | undefined,
        requiredPermission: opts.requiredPermission as string | undefined,
        colorHue: opts.colorHue ? parseInt(opts.colorHue as string, 10) : undefined,
        workspace: opts.workspace as string | undefined,
        dryRun: opts.dryRun as boolean | undefined,
      });
    });

  program.command("new-feature")
    .description("Generate full CRUD files for an entity (18 backend + 10 frontend files). Shared capability choices: see docs/shared-foundations-generation.md; CRUD defaults do not imply durable idempotency or multilingual search.")
    .argument("[module]", "Module name (e.g., Products)")
    .argument("[entity]", "Entity name in PascalCase (e.g., Invoice)")
    .option("--from-blueprint <file>", "Generate entity from a blueprint file")
    .option("-p, --properties <props>", 'Property definitions (e.g., "Title:string:required:max(200),Amount:decimal:required")')
    .option("--backend-only", "Generate only backend files")
    .option("--frontend-only", "Generate only frontend files")
    .option("--no-controller", "Skip controller generation")
    .option("--no-cache", "Skip cache integration on queries/commands (default: cacheable)")
    .option("--no-cleaner-bg-service", "Skip soft-delete cleanup job check/append")
    .option("--no-custom-fields", "Skip generating an entity-type-catalog registration for this entity")
    .option("--with-webhooks", "Include IWebhookEmitter on generated CRUD commands; does not select transactional Outbox/Inbox workflow behavior (see docs/shared-foundations-generation.md)")
    .option("--idempotent", "Require durable idempotency; currently fails closed until module receipt/fingerprint and transaction policies are defined")
    .option("--lookup-provider", "Generate a tenant-scoped IEntityLookupProvider for a small reference catalog (substring search can scan authorized rows)")
    .option("--lookup-display-field <field>", "Explicit non-PII string lookup label (requires --lookup-provider)")
    .option("--lookup-search-fields <fields>", "Comma-separated non-PII lookup fields (requires --lookup-provider)")
    .option("--import-export", "Generate tenant-scoped Data Exchange provider (Excel/CSV Import, Export, Smart Template) and wire GenericCrudView toolbar actions")
    .option("--requires-tenant-context", "Restrict menu item to tenant context")
    .option("--requires-platform-context", "Restrict menu item to platform context")
    .option("--feature-flag <flag>", "License gating feature flag for this menu item")
    .option("--paradigm <paradigm>", "Entity paradigm: ddd | standard (default: ddd)")
    .option("--state-machine <spec>", "Domain actions on an enum field: Field:Action=From1|From2~To/Action2=From~To")
    .option("--with-mobile", "Also scaffold Flutter Coach App feature skeleton")
    .option("--permission-preset <preset>", "PBAC preset: tenant (default) or user (adds OperationalUserOnly). Requires a backend controller.", (value, previous) => {
      if (previous !== undefined && previous !== value) {
        throw new UnsupportedCapabilitySelectionError("Conflicting --permission-preset values. Select one backend controller guard.");
      }
      return value;
    })
    .option("--no-tests", "Skip unit test generation (default: generated)")
    .option("--dry-run", "Preview files without creating them")
    .action(async (module?: string, entity?: string, opts: Record<string, unknown> = {}) => {
      await newFeatureCommand(module, entity, {
        ...opts,
        fromBlueprint: opts.fromBlueprint as string | undefined,
        noCache: opts.cache === false,
        noCleanerBgService: opts.cleanerBgService === false,
        noCustomFields: opts.customFields === false,
        withWebhooks: opts.withWebhooks as boolean | undefined,
        idempotent: opts.idempotent as boolean | undefined,
        lookupProvider: opts.lookupProvider as boolean | undefined,
        lookupDisplayField: opts.lookupDisplayField as string | undefined,
        lookupSearchFields: opts.lookupSearchFields as string | undefined,
        importExport: opts.importExport as boolean | undefined,
        requiresTenantContext: opts.requiresTenantContext as boolean | undefined,
        requiresPlatformContext: opts.requiresPlatformContext as boolean | undefined,
        featureFlag: opts.featureFlag as string | undefined,
        withMobile: opts.withMobile as boolean | undefined,
        noController: opts.controller === false,
        noTests: opts.tests === false,
      });
    });

  program.command("sync-api")
    .description("Generate frontend proxy code from Swagger/OpenAPI JSON")
    .argument("<url>", "Swagger JSON URL (e.g., https://localhost:5035/swagger/v1/swagger.json)")
    .requiredOption("-m, --module <module>", "Target frontend module name")
    .option("--check", "Drift gate: write nothing, exit 1 when generated files differ from the spec (CI)")
    .option("--tag <tags>", "Only generate clients for these OpenAPI tags (comma separated)")
    .option("--prune", "Delete generated clients whose tag no longer exists in the spec")
    .option("--json", "Machine-readable change report")
    .option("--dry-run", "Preview files without creating them")
    .action(async (url: string, opts: Record<string, unknown>) => {
      await syncApiCommand(url, opts);
    });

  program.command("remove-module")
    .description("Remove a module and undo all auto-wiring (destructive)")
    .argument("[name]", "Module name to remove (e.g., Products)")
    .option("--last", "Auto-detect and remove the last created module")
    .option("--backend-only", "Only remove backend module")
    .option("--frontend-only", "Only remove frontend module")
    .option("--dry-run", "Preview what will be removed without making changes")
    .option("--confirm", "Skip confirmation prompt")
    .action(async (name: string | undefined, rawOpts: Record<string, unknown>, command: Command) => {
      const opts = mergeCommandOptions(rawOpts, command);
      await removeModuleCommand(name, {
        dryRun: opts.dryRun as boolean | undefined,
        confirm: opts.confirm as boolean | undefined,
        last: opts.last as boolean | undefined,
        backendOnly: opts.backendOnly as boolean | undefined,
        frontendOnly: opts.frontendOnly as boolean | undefined,
      });
    });

  program.command("remove-feature")
    .description("Remove a CRUD entity from an existing module (destructive)")
    .argument("<module>", "Module name")
    .argument("<entity>", "Entity name")
    .option("--backend-only", "Only remove backend files")
    .option("--frontend-only", "Only remove frontend files")
    .option("--dry-run", "Preview what will be removed")
    .option("--confirm", "Skip confirmation prompt")
    .action(async (module: string, entity: string, rawOpts: Record<string, unknown>, command: Command) => {
      await removeFeatureCommand(module, entity, mergeCommandOptions(rawOpts, command));
    });

  program.command("add-bg-service")
    .description("Add soft-delete cleanup background job to a module")
    .argument("<module>", "Module name")
    .option("--dry-run", "Preview files")
    .action(async (module: string, opts: Record<string, unknown>) => {
      await addBgServiceCommand(module, opts);
    });

  program.command("remove-bg-service")
    .description("Remove soft-delete cleanup background job from a module")
    .argument("<module>", "Module name")
    .option("--confirm", "Skip confirmation prompt")
    .option("--dry-run", "Preview")
    .action(async (module: string, rawOpts: Record<string, unknown>, command: Command) => {
      await removeBgServiceCommand(module, mergeCommandOptions(rawOpts, command));
    });

  program.command("rebrand")
 .description("Rebrand the entire platform -- find-and-replace SCRIPE across all files")
    .requiredOption("-n, --name <name>", "New brand name (e.g., ACME)")
    .option("--prefix <prefix>", "Cookie/storage prefix (default: lowercase name)")
    .option("--domain <domain>", "Platform domain (default: <name>.com)")
    .option("--skip-rename", "Skip directory/file renaming")
    .option("--dry-run", "Preview changes without applying them")
    .option("--confirm", "Skip confirmation prompt")
    .action(async (rawOpts: Record<string, unknown>, command: Command) => {
      const opts = mergeCommandOptions(rawOpts, command);
      await rebrandCommand({
        name: opts.name as string,
        prefix: opts.prefix as string | undefined,
        domain: opts.domain as string | undefined,
        dryRun: opts.dryRun as boolean | undefined,
        skipRename: opts.skipRename as boolean | undefined,
        confirm: opts.confirm as boolean | undefined,
      });
    });

  program.command("scaffold")
    .description("Full entity scaffold; review docs/shared-foundations-generation.md for conditional capability choices")
    .command("full")
    .description("Generate a full entity scaffold; review docs/shared-foundations-generation.md for conditional capability choices")
    .argument("<module>", "Module name")
    .argument("<entity>", "Entity name")
    .option("-p, --properties <props>", "Comma-separated Name:Type pairs")
    .option("--idempotent", "Require durable idempotency; currently fails closed until module receipt/fingerprint and transaction policies are defined")
    .option("--dry-run", "Preview files")
    .action((mod: string, entity: string, opts: Record<string, unknown>) => scaffoldFullCommand(mod, entity, opts));

  const bp = program.command("blueprint").description("Manage and validate SCRIPE blueprints; capability ownership guidance: docs/shared-foundations-generation.md");

  bp.command("validate")
    .description("Validate a blueprint file against schema and architectural rules")
    .argument("[file]", "Path to blueprint JSON file")
    .option("--all", "Validate all blueprints in .scripe/blueprints/")
    .action(async (file?: string, opts: Record<string, unknown> = {}) => {
      const { blueprintValidateCommand } = await import("../commands/blueprint-command.js");
      await blueprintValidateCommand(file, { all: opts.all as boolean | undefined });
    });

  bp.command("init")
    .description("Reverse-engineer an existing backend module into a .blueprint.json file")
    .requiredOption("-m, --module <module>", "Module name (e.g. Products)")
    .action(async (opts: Record<string, unknown>) => {
      const { blueprintInitCommand } = await import("../commands/blueprint-command.js");
      await blueprintInitCommand(opts.module as string);
    });

  program.command("verify-codegen")
    .description("Three-layer verification gate for code generation and canonical blueprints")
    .option("--quick", "Skip full compilation checks (in-memory validation & rendering only)")
    .action(async (opts: Record<string, unknown> = {}) => {
      const { verifyCodegenCommand } = await import("../commands/verify-codegen.js");
      await verifyCodegenCommand({ quick: opts.quick as boolean | undefined });
    });
}


