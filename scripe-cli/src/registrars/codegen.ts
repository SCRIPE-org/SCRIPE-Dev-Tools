// ─── Code Generation Command Registrar ───────────────────────────
// Registers all new-* generators (event, spec, validator, enum, middleware,
//   hook, component, page, dto, mapper, repository, service, seeder,
//   test, controller, job, integration-test)

import type { Command } from "commander";
import { newEventCommand, newSpecCommand, newValidatorCommand, newEnumCommand, newMiddlewareCommand, newHookCommand, newComponentCommand, newPageCommand } from "../commands/codegen.js";
import { newDtoCommand, newMapperCommand, newRepositoryCommand, newServiceCommand, newSeederCommand, newTestCommand, newControllerCommand, newJobCommand, newIntegrationTestCommand } from "../commands/codegen-extended.js";
import {
  newZodSchemaCommand, newZustandStoreCommand, newContractCommand, newStateMachineCommand,
  newStorybookCommand, newE2eSpecCommand, evolveEntityCommand, genPreviewCommand,
} from "../commands/codegen-advanced.js";
import { newCqrsCommand } from "../commands/codegen-cqrs.js";

export function registerCodegenCommands(program: Command): void {
  program.command("new-cqrs").description("Generate AstraFlow CQRS command/query + handler pair returning Result<T>")
    .argument("<module>", "Module name (e.g., Venue, Academy)")
    .argument("<name>", "Operation name (e.g., ApproveBooking, GetAvailableCourts)")
    .option("-t, --type <type>", "Operation type: command | query (default: command)", "command")
    .option("-p, --properties <props>", "Properties (e.g., 'CourtId:Guid,Notes:string?')")
    .option("-r, --returns <type>", "Return type for Result<T> (default: Guid for command, object for query)")
    .option("-f, --feature <feature>", "Feature sub-folder under Commands/Queries")
    .option("--row-version", "Include byte[] RowVersion concurrency token on command")
    .option("--cache-invalidate", "Implement IInvalidatesCache on command")
    .option("--idempotent", "Implement IIdempotentCommand with ambient key resolution")
    .option("--naturally-idempotent <reason>", "Annotate command with [NaturallyIdempotent(reason)]")
    .option("--exempt <reason>", "Annotate command with [IdempotencyExempt(reason)]")
    .option("--feature-flag <flag>", "IRequireFeature gate key (defaults to <Module>.Enabled)")
    .option("--no-feature-gate", "Skip IRequireFeature gate generation")
    .option("--dry-run", "Preview files without writing to disk")
    .action(async (m, n, o) => { await newCqrsCommand(m, n, o); });
  program.command("new-event").description("Generate an event contract + logging handler only. Producer transaction and consequential consumer Inbox dedup are module-owned; see docs/shared-foundations-generation.md.")
    .argument("<module>", "Module name").argument("<event>", "Event name (e.g., UserCreated)")
    .option("-p, --properties <props>", 'Properties (e.g., "UserId:Guid,Email:string")')
    .option("--dry-run", "Preview files")
    .action(async (m, e, o) => { await newEventCommand(m, e, o); });

  program.command("new-spec").description("Generate a basic Ardalis Specification. This does not imply a multilingual/fuzzy index or lookup security policy; see docs/shared-foundations-generation.md.")
    .argument("<module>", "Module name").argument("<entity>", "Entity name")
    .option("--filter <filters>", 'Filters (e.g., "search,status,dateRange")')
    .option("--dry-run", "Preview files")
    .action((m, e, o) => newSpecCommand(m, e, o));

  program.command("new-validator").description("Generate FluentValidation validator")
    .argument("<module>", "Module name").argument("<command>", "Command name (e.g., CreateInvoice)")
    .option("-p, --properties <props>", 'Props (e.g., "Title:required:maxLength(200)")')
    .option("--dry-run", "Preview files")
    .action((m, c, o) => newValidatorCommand(m, c, o));

  program.command("new-enum").description("Generate domain enum")
    .argument("<module>", "Module name").argument("<name>", "Enum name (e.g., InvoiceStatus)")
    .argument("<values>", 'Values (e.g., "Draft,Sent,Paid,Cancelled")')
    .option("--dry-run", "Preview files")
    .action((m, n, v, o) => newEnumCommand(m, n, v, o));

  program.command("new-middleware").description("Generate ASP.NET Core middleware")
    .argument("<name>", "Middleware name (e.g., IpWhitelist)")
    .option("--wire", "Auto-add to MiddlewarePipeline.cs")
    .option("--stage <stage>", "Pipeline stage: early | security | tenant | ratelimiting | routing (default: routing)")
    .option("--dry-run", "Preview files")
    .action((n, o) => newMiddlewareCommand(n, o));

  program.command("new-hook").description("Generate React custom hook with TanStack Query. Write retries require a server-declared safe operation and stable intent key; see docs/shared-foundations-generation.md.")
    .argument("<module>", "Module name").argument("<name>", "Hook name (e.g., useAnalytics)")
    .option("--dry-run", "Preview files")
    .action((m, n, o) => newHookCommand(m, n, o));

  program.command("new-component").description("Generate React component")
    .argument("<module>", "Module name").argument("<name>", "Component name (e.g., StatsCard)")
    .option("-t, --type <type>", "ui | view | form | card | list | dialog (default: ui)")
    .option("--dry-run", "Preview files")
    .action((m, n, o) => newComponentCommand(m, n, o));

  program.command("new-page").description("Generate TanStack Router page")
    .argument("<route>", "Route path (e.g., reports, settings/billing, invoices/[id])")
    .option("--permission <perm>", "Permission to register manually in PAGE_PERMISSIONS")
    .option("--dry-run", "Preview files")
    .action((r, o) => newPageCommand(r, o));

  program.command("new-dto").description("Generate Request/Response DTOs for an entity")
    .argument("<module>", "Module name").argument("<entity>", "Entity name")
    .option("-p, --properties <props>", "Comma-separated Name:Type pairs")
    .option("--dry-run", "Preview files")
    .action((m, e, o) => newDtoCommand(m, e, o));

  program.command("new-mapper").description("Generate mapping strategy for an entity (Roslyn [AstraGenerateMapping] or ConventionMappingProfile)")
    .argument("<module>", "Module name").argument("<entity>", "Entity name")
    .option("--generated", "Generate compile-time static partial mapper with [AstraGenerateMapping] (default)")
    .option("--convention", "Generate AstraFlow ConventionMappingProfile subclass")
    .option("--dry-run", "Preview files")
    .action(async (m, e, o) => { await newMapperCommand(m, e, o); });

  program.command("new-repository").description("Generate repository interface + implementation. Tenant scope, searchable-field FLS and bounded lookup policy stay with the module; see docs/shared-foundations-generation.md.")
    .argument("<module>", "Module name").argument("<entity>", "Entity name")
    .option("--dry-run", "Preview files")
    .action((m, e, o) => newRepositoryCommand(m, e, o));

  program.command("new-service").description("Generate application service class")
    .argument("<module>", "Module name").argument("<name>", "Service name")
    .option("--dry-run", "Preview files")
    .action((m, n, o) => newServiceCommand(m, n, o));

  program.command("new-seeder").description("Generate database seeder class")
    .argument("<module>", "Module name").argument("<name>", "Seeder name")
    .option("--dry-run", "Preview files")
    .action((m, n, o) => newSeederCommand(m, n, o));

  program.command("new-test").description("Generate unit test class with xUnit + Moq")
    .argument("<module>", "Module name").argument("<entity>", "Entity name")
    .option("-t, --type <type>", "Test type: unit | integration", "unit")
    .option("--dry-run", "Preview files")
    .action((m, e, o) => newTestCommand(m, e, o));

  program.command("new-controller").description("Generate CRUD controller. Do not infer durable idempotency from a POST or add blanket retry; see docs/shared-foundations-generation.md.")
    .argument("<module>", "Module name").argument("<entity>", "Entity name")
    .option("--dry-run", "Preview files")
    .action((m, e, o) => newControllerCommand(m, e, o));

  program.command("new-job").description("Generate background job class")
    .argument("<module>", "Module name").argument("<name>", "Job name")
    .option("-s, --schedule <cron>", "Cron schedule", "0 3 * * *")
    .option("--cron <cron>", "Cron schedule alias (matches cli-tools.md)")
    .option("--dry-run", "Preview files")
    .action((m, n, o) => newJobCommand(m, n, { ...o, schedule: o.cron || o.schedule }));

  program.command("new-integration-test").description("Generate integration test project")
    .argument("<module>", "Module name")
    .option("--dry-run", "Preview files")
    .action((m, o) => newIntegrationTestCommand(m, o));

  program.command("new-zod-schema").description("Generate create/update Zod schemas from the property DSL")
    .argument("<module>", "Module name").argument("<entity>", "Entity name")
    .requiredOption("-p, --properties <props>", "Property definitions")
    .option("--dry-run", "Preview files")
    .action((m, e, o) => newZodSchemaCommand(m, e, o));

  program.command("new-zustand-store").description("Generate a Zustand UI store (selection, search, filters)")
    .argument("<module>", "Module name").argument("<name>", "Store name (e.g., Invoice -> useInvoiceStore)")
    .option("--dry-run", "Preview files")
    .action((m, n, o) => newZustandStoreCommand(m, n, o));

  program.command("new-contract").description("Generate a cross-module read contract (interface + summary record)")
    .argument("<module>", "Owning module").argument("<name>", "Contract name (e.g., Customer or ICustomerContract)")
    .option("-p, --properties <props>", "Optional summary record properties")
    .option("--dry-run", "Preview files")
    .action((m, n, o) => newContractCommand(m, n, o));

  program.command("new-state-machine").description("Generate a declarative state machine + xUnit tests for an enum field")
    .argument("<module>", "Module name").argument("<entity>", "Entity name")
    .requiredOption("--spec <spec>", 'Transitions, e.g. "Status:Send=Draft~Sent/MarkPaid=Sent|Overdue~Paid"')
    .option("-p, --properties <props>", "Validate states against the entity's property DSL")
    .option("--dry-run", "Preview files")
    .action((m, e, o) => newStateMachineCommand(m, e, o));

  program.command("new-storybook").description("Generate a Storybook (CSF3) story for a component")
    .argument("<module>", "Module name").argument("<component>", "Component name")
    .option("--dry-run", "Preview files")
    .action((m, c, o) => newStorybookCommand(m, c, o));

  program.command("new-e2e-spec").description("Generate a Playwright CRUD spec for an entity page")
    .argument("<module>", "Module name").argument("<entity>", "Entity name")
    .option("--route <route>", "Page route (default: {module}/{entity-kebab})")
    .option("--dry-run", "Preview files")
    .action((m, e, o) => newE2eSpecCommand(m, e, o));

  program.command("evolve-entity").description("Add properties to an existing entity and EF configuration; run required schema changes through scripe db. Search-index/backfill policy is module-owned; see docs/shared-foundations-generation.md.")
    .argument("<module>", "Module name").argument("<entity>", "Entity name")
    .requiredOption("-p, --properties <props>", "New property definitions")
    .option("--migrate", "Prepare migration command hint after evolving entity")
    .option("--dry-run", "Preview changes")
    .action((m, e, o) => evolveEntityCommand(m, e, o));

  program.command("gen-preview").description("Studio helper: print the generator catalog or the exact files a generator would write")
    .argument("[generator]", "Generator id (see --catalog)")
    .option("--catalog", "Print the generator catalog as JSON")
    .option("--args <json>", "Generator arguments as JSON")
    .option("--args-b64 <base64>", "Generator arguments as base64-encoded JSON (shell-safe)")
    .action((g, o) => genPreviewCommand(g, o));
}
