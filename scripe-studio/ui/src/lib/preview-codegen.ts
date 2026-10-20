// Pure code generation for LiveIdePreview 3.0 — mirrors what `scripe new-feature` produces,
// honoring PropertyBuilder 3.0 field options, composite indexes, custom endpoints, RBAC, locales, state machines and enterprise toggles.
import { inferArabicLabel, type PropertyItem } from "@/components/PropertyBuilder/PropertyBuilder";
import type {
  CompositeIndexDef,
  CustomEndpointDef,
  EnterpriseToggles,
  EntityUiConfigDef,
  SecurityGovernanceDef,
  StateMachineDef,
} from "@/lib/blueprint";

export interface PreviewEntity {
  name: string;
  properties: PropertyItem[];
  paradigm: "ddd" | "standard";
  enterprise: EnterpriseToggles;
  stateMachine?: StateMachineDef;
  compositeIndexes?: CompositeIndexDef[];
  customEndpoints?: CustomEndpointDef[];
  securityPolicy?: SecurityGovernanceDef;
  uiConfig?: EntityUiConfigDef;
}

export interface VirtualFile {
  id: string;
  path: string;
  name: string;
  language: "csharp" | "typescript" | "json" | "diff";
  status: "NEW" | "MODIFIED";
  content: string;
}

export const camel = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
export const plural = (s: string) =>
  /(s|x|ch|sh)$/i.test(s) ? `${s}es` : /[^aeiou]y$/i.test(s) ? `${s.slice(0, -1)}ies` : `${s}s`;

const valid = (e: PreviewEntity) => e.properties.filter((p) => p.name.trim().length > 0);

export function csType(entity: string, p: PropertyItem): string {
  switch (p.type) {
    case "enum": return `${entity}${p.name}`;
    case "FK": return p.relationshipType === "one-to-many-collection" ? `IReadOnlyCollection<${p.fkEntity || "Entity"}>` : "Guid";
    case "datetime": return "DateTime";
    case "decimal": return p.format === "money" ? "decimal" : "decimal";
    default: return p.type;
  }
}

function nullable(entity: string, p: PropertyItem): string {
  const t = csType(entity, p);
  return !p.isRequired && t !== "string" && p.relationshipType !== "one-to-many-collection" ? `${t}?` : t;
}

const scalarProps = (e: PreviewEntity) =>
  valid(e).filter((p) => p.relationshipType !== "one-to-many-collection" && !p.isComputed);

export function tsType(p: PropertyItem): string {
  if (p.type === "int" || p.type === "decimal") return "number";
  if (p.type === "bool") return "boolean";
  if (p.type === "enum") return (p.enumValues?.length ? p.enumValues : ["Default"]).map((v) => `"${v}"`).join(" | ");
  if (p.relationshipType === "one-to-many-collection") return "string[]";
  return "string";
}

function zodExpr(p: PropertyItem): string {
  let z: string;
  switch (p.type) {
    case "int": z = "z.number().int()"; break;
    case "decimal": z = "z.number()"; break;
    case "bool": z = "z.boolean()"; break;
    case "enum": z = `z.enum([${(p.enumValues?.length ? p.enumValues : ["Default"]).map((v) => `"${v}"`).join(", ")}])`; break;
    case "guid": case "FK": z = p.relationshipType === "one-to-many-collection" ? "z.array(z.string().uuid())" : "z.string().uuid()"; break;
    case "datetime": z = "z.string().datetime()"; break;
    default: {
      z = "z.string()";
      if (p.format === "email") z += ".email()";
      if (p.format === "url") z += ".url()";
      if (p.minLength) z += `.min(${p.minLength})`;
      if (p.maxLength) z += `.max(${p.maxLength})`;
      if (p.regexPattern) z += `.regex(/${p.regexPattern}/)`;
    }
  }
  if (p.type === "int" || p.type === "decimal") {
    if (p.minValue !== undefined) z += `.min(${p.minValue})`;
    if (p.maxValue !== undefined) z += `.max(${p.maxValue})`;
  }
  return p.isRequired ? z : `${z}.optional()`;
}

// ── Domain entity ────────────────────────────────────────────────
function entityCs(mod: string, e: PreviewEntity): string {
  const props = scalarProps(e);
  const computedProps = valid(e).filter((p) => p.isComputed && p.computedExpression);
  const collections = valid(e).filter((p) => p.relationshipType === "one-to-many-collection");
  const base = e.paradigm === "ddd" ? "AggregateRoot<Guid>" : e.enterprise.auditTrail ? "AuditableEntity" : "BaseEntity";
  const attrs = (p: PropertyItem) => {
    const a: string[] = [];
    if (p.isEncryptedPii) a.push("    /// <remarks>PII - excluded from list responses; mask in logs and UI.</remarks>");
    if (p.autoSequencePattern) a.push(`    /// <remarks>Auto-sequence pattern: ${p.autoSequencePattern}</remarks>`);
    return a;
  };
  const decls = props.map((p) => {
    const t = nullable(e.name, p);
    const init = t === "string" ? " = string.Empty;" : "";
    const setter = e.paradigm === "ddd" ? "private set" : "set";
    return [...attrs(p), `    public ${t} ${p.name} { get; ${setter}; }${init}`].join("\n");
  }).join("\n");
  const computedDecls = computedProps.map((p) =>
    `    /// <summary>Computed formula property</summary>\n    public ${csType(e.name, p)} ${p.name} => ${p.computedExpression};`
  ).join("\n");
  const colDecls = collections.map((p) => {
    const f = `_${camel(p.name)}`;
    return `    private readonly List<${p.fkEntity || "Entity"}> ${f} = new();\n    public IReadOnlyCollection<${p.fkEntity || "Entity"}> ${p.name} => ${f}.AsReadOnly();`;
  }).join("\n");
  const createProps = props.filter((p) => !p.autoSequencePattern);
  const params = createProps.map((p) => `${nullable(e.name, p)} ${camel(p.name)}`).join(", ");
  const assigns = props.map((p) =>
    p.autoSequencePattern
      ? `            ${p.name} = $"${p.autoSequencePattern.replace("{YYYY}", "{DateTime.UtcNow:yyyy}").replace(/\{SEQ:\d+\}/, "{Guid.NewGuid().ToString(\"N\")[..6].ToUpperInvariant()}")}",`
      : `            ${p.name} = ${camel(p.name)},`
  ).join("\n");
  const evt = e.enterprise.outbox;

  const sm = e.stateMachine;
  const smField = sm && props.find((p) => p.name === sm.field);
  const smMethods = sm && smField ? sm.transitions.filter((t) => t.action && t.to).map((t) => {
    const stateType = `${e.name}${smField.name}`;
    const froms = t.from.map((f) => `${stateType}.${f}`).join(" or ");
    return `
    public Result ${t.action}()
    {
        if (${smField.name} is not (${froms || `${stateType}.${t.to}`}))
            return Result.Fail($"Cannot ${t.action} from {${smField.name}}");

        ${smField.name} = ${stateType}.${t.to};${e.enterprise.auditTrail ? "\n        UpdatedAt = DateTime.UtcNow;" : ""}${evt ? `\n        AddDomainEvent(new ${e.name}${t.action}dEvent(Id));` : ""}
        return Result.Ok();
    }`;
  }).join("\n") : "";

  return `namespace SCRIPE.Modules.${mod}.Domain.Entities;

using SCRIPE.Core.Domain.Entities;
using SCRIPE.Core.Common.Results;
using SCRIPE.Modules.${mod}.Domain.Enums;${evt ? `\nusing SCRIPE.Modules.${mod}.Domain.Events;` : ""}

/// <summary>${e.name} — ${e.paradigm === "ddd" ? "DDD aggregate root (private setters)" : "standard entity"}${e.enterprise.multiTenant ? ", tenant-scoped" : ""}${e.enterprise.softDelete ? ", soft-deletable" : ""}.</summary>
public class ${e.name} : ${base}${e.enterprise.multiTenant ? ", ITenantScoped" : ""}
{
${decls}${computedDecls ? `\n${computedDecls}` : ""}
${colDecls ? `\n${colDecls}\n` : ""}
    private ${e.name}() { }

    public static ${e.name} Create(${params})
    {
        var instance = new ${e.name}
        {
            Id = Guid.NewGuid(),
${assigns}
        };
${evt ? `        instance.AddDomainEvent(new ${e.name}CreatedEvent(instance.Id));\n` : ""}        return instance;
    }

    public void UpdateDetails(${params})
    {
${createProps.map((p) => `        ${p.name} = ${camel(p.name)};`).join("\n")}${evt ? `\n        AddDomainEvent(new ${e.name}UpdatedEvent(Id));` : ""}
    }
${smMethods}
}
`;
}

function enumsCs(mod: string, e: PreviewEntity): string | null {
  const enums = valid(e).filter((p) => p.type === "enum");
  if (enums.length === 0) return null;
  return `namespace SCRIPE.Modules.${mod}.Domain.Enums;\n\n${enums.map((p) =>
    `public enum ${e.name}${p.name}\n{\n${(p.enumValues?.length ? p.enumValues : ["Default"]).map((v, i) => `    ${v} = ${i}`).join(",\n")}\n}`).join("\n\n")}\n`;
}

function eventsCs(mod: string, e: PreviewEntity): string {
  const names = [
    "Created",
    "Updated",
    ...(e.stateMachine?.transitions.filter((t) => t.action && t.to).map((t) => `${t.action}d`) ?? []),
  ];
  const customEvts = (e.customEndpoints ?? [])
    .map((ep) => ep.emitsEvent)
    .filter((x): x is string => Boolean(x));
  return `namespace SCRIPE.Modules.${mod}.Domain.Events;\n\nusing SCRIPE.Core.Domain.Events;\n\n${names.map((n) => `public record ${e.name}${n}Event(Guid ${e.name}Id) : DomainEvent;`).join("\n")}${customEvts.length ? "\n" + customEvts.map((ev) => `public record ${ev}(Guid ${e.name}Id) : DomainEvent;`).join("\n") : ""}\n`;
}

function efConfigCs(mod: string, e: PreviewEntity): string {
  const lines: string[] = [];
  for (const p of valid(e)) {
    if (p.isComputed) {
      lines.push(`        builder.Ignore(x => x.${p.name}); // Computed property`);
      continue;
    }
    if (p.relationshipType === "one-to-many-collection") {
      lines.push(`        builder.HasMany(x => x.${p.name}).WithOne().HasForeignKey("${e.name}Id");`);
      continue;
    }
    const chain: string[] = [`        builder.Property(x => x.${p.name})`];
    if (p.type === "string") { if (p.maxLength) chain.push(`.HasMaxLength(${p.maxLength})`); }
    if (p.type === "decimal") chain.push(`.HasPrecision(${p.precision ?? 18}, ${p.scale ?? 2})`);
    if (p.type === "enum") chain.push(".HasConversion<string>()", ".HasMaxLength(50)");
    if (p.isRequired && p.type !== "enum") chain.push(".IsRequired()");
    lines.push(chain.join("\n            ") + ";");
    if (p.isUnique) lines.push(`        builder.HasIndex(x => x.${p.name}).IsUnique();`);
    else if (p.isIndexed) lines.push(`        builder.HasIndex(x => x.${p.name});`);
    if (p.type === "FK") {
      if (p.relationshipType === "cross-module-guid") {
        lines.push(`        // ${p.name}: cross-module logical Guid (${p.fkModule ? `${p.fkModule}.` : ""}${p.fkEntity}) — NO physical FK constraint`);
      } else {
        const del = p.onDelete ?? "Restrict";
        const relMethod = p.cardinality === "OneToOne" ? "WithOne()" : "WithMany()";
        lines.push(`        builder.HasOne<${p.fkEntity || "Entity"}>().${relMethod}.HasForeignKey${p.cardinality === "OneToOne" ? `<${e.name}>` : ""}(x => x.${p.name}).OnDelete(DeleteBehavior.${del});`);
      }
    }
  }
  for (const ix of e.compositeIndexes ?? []) {
    if (ix.columns.length === 0) continue;
    const expr = ix.columns.length === 1 ? `x => x.${ix.columns[0]}` : `x => new { ${ix.columns.map((c) => `x.${c}`).join(", ")} }`;
    const uq = ix.isUnique ? ".IsUnique()" : "";
    const flt = ix.filterSql ? `.HasFilter("${ix.filterSql.replace(/"/g, '\\"')}")` : "";
    lines.push(`        builder.HasIndex(${expr}).HasDatabaseName("${ix.name}")${uq}${flt};`);
  }
  if (e.enterprise.optimisticConcurrency !== false) lines.push("        builder.Property(x => x.RowVersion).IsRowVersion();");
  if (e.enterprise.softDelete) lines.push("        builder.HasQueryFilter(x => !x.IsDeleted);");
  if (e.enterprise.multiTenant) lines.push("        builder.HasQueryFilter(x => x.TenantId == _tenant.TenantId);");
  return `namespace SCRIPE.Modules.${mod}.Infrastructure.Persistence.EntityConfigurations;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using SCRIPE.Modules.${mod}.Domain.Entities;

public class ${e.name}Configuration : IEntityTypeConfiguration<${e.name}>
{
    public void Configure(EntityTypeBuilder<${e.name}> builder)
    {
        builder.ToTable("${plural(e.name)}");
        builder.HasKey(x => x.Id);
${e.paradigm === "ddd" ? "        builder.Ignore(x => x.DomainEvents);\n" : ""}
${lines.join("\n")}
    }
}
`;
}

function specCs(mod: string, e: PreviewEntity): string {
  const search = valid(e).filter((p) => p.isSearchable && p.type === "string");
  const filters = valid(e).filter((p) => p.isFilterable && p.relationshipType !== "one-to-many-collection");
  const sorts = valid(e).filter((p) => p.isSortable !== false && p.relationshipType !== "one-to-many-collection");
  const ctorParams = ["string? search", ...filters.map((p) => `${csType(e.name, p)}? ${camel(p.name)}`), "string? sortBy", "bool sortDesc"].join(", ");
  return `namespace SCRIPE.Modules.${mod}.Domain.Specifications;

using Ardalis.Specification;
using SCRIPE.Modules.${mod}.Domain.Entities;

public class ${e.name}SearchSpec : Specification<${e.name}>
{
    public ${e.name}SearchSpec(${ctorParams})
    {
${search.length ? `        if (!string.IsNullOrWhiteSpace(search))
            Query.Where(x => ${search.map((p) => `x.${p.name}.Contains(search)`).join(" || ")});\n` : ""}${filters.map((p) =>
    `        if (${camel(p.name)} is not null) Query.Where(x => x.${p.name} == ${camel(p.name)});`).join("\n")}
        switch (sortBy)
        {
${sorts.map((p) => `            case "${camel(p.name)}": if (sortDesc) Query.OrderByDescending(x => x.${p.name}); else Query.OrderBy(x => x.${p.name}); break;`).join("\n")}
            default: Query.OrderByDescending(x => x.CreatedAt); break;
        }
    }
}
`;
}

function commandCs(mod: string, e: PreviewEntity): string {
  const props = scalarProps(e).filter((p) => !p.autoSequencePattern);
  const lock = e.enterprise.distributedLock;
  return `namespace SCRIPE.Modules.${mod}.Application.Commands.${e.name};

using AstraFlow;
using SCRIPE.Core.Common.Results;
using SCRIPE.Modules.${mod}.Domain.Entities;
using SCRIPE.Modules.${mod}.Domain.Interfaces;

public record Create${e.name}Command(
${props.map((p) => `    ${nullable(e.name, p)} ${p.name}`).join(",\n")}
) : ICommand<Result<Guid>>${e.enterprise.cache ? ", IInvalidatesCache" : ""}${e.enterprise.cache ? `
{
    public string[] CachePrefixesToInvalidate => ["${e.name}:"];
}` : ";"}

public class Create${e.name}CommandHandler(I${e.name}Repository repository, IUnitOfWork unitOfWork${e.enterprise.webhooks ? ", IWebhookEmitter webhooks" : ""}${lock ? ", IDistributedLockProvider lockProvider" : ""})
    : ICommandHandler<Create${e.name}Command, Result<Guid>>
{
    public async Task<Result<Guid>> Handle(Create${e.name}Command request, CancellationToken ct)
    {${lock ? `\n        await using var @lock = await lockProvider.AcquireAsync("${e.name.toLowerCase()}:create", TimeSpan.FromSeconds(15), ct);\n        if (@lock is null) return Result<Guid>.Fail("Resource is busy");\n` : ""}
        var entity = ${e.name}.Create(
${props.map((p) => `            request.${p.name}`).join(",\n")});

        await repository.AddAsync(entity, ct);
        await unitOfWork.SaveChangesAsync(ct);${e.enterprise.webhooks ? `\n        await webhooks.EmitAsync(WebhookEventType.${e.name}Created, new { entity.Id }, ct);` : ""}
        return Result<Guid>.Success(entity.Id);
    }
}
`;
}

function controllerCs(mod: string, e: PreviewEntity): string {
  const pl = plural(e.name);
  const ratePolicy = e.securityPolicy?.rateLimitPolicy ?? "per-user";
  const customActions = (e.customEndpoints ?? []).map((ep) => {
    const verbAttr = ep.httpMethod === "GET" ? "HttpGet" : ep.httpMethod === "PATCH" ? "HttpPatch" : ep.httpMethod === "PUT" ? "HttpPut" : "HttpPost";
    const perm = ep.permission || `${mod}.${pl}.${ep.name}`;
    return `
    [${verbAttr}("${ep.route}")]
    [PermissionRequired("${perm}")]
    public async Task<IActionResult> ${ep.name}(string id, CancellationToken ct)
    {
        var result = await _mediator.Send(new ${ep.name}${e.name}Command(id), ct);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(result.Error);
    }`;
  }).join("\n");

  return `namespace SCRIPE.Host.API.Controllers.${mod};

using AstraFlow;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SCRIPE.Core.Infrastructure.Attributes;
using SCRIPE.Modules.${mod}.Application.Commands.${e.name};

[ApiController]
[Route("api/[controller]")]
[Authorize]
[EnableRateLimiting("${ratePolicy}")]
[BelongsToModule("${mod}")]
public class ${pl}Controller(ISender _mediator) : ControllerBase
{
    [HttpGet]
    [PermissionRequired("${mod}.${pl}.View")]
    public async Task<IActionResult> GetAll(int page = 1, int pageSize = 20, string? search = null, string? sortBy = null, bool sortDesc = false, CancellationToken ct = default)
    {
        pageSize = Math.Min(pageSize, 100);
        return Ok(await _mediator.Send(new Get${pl}Query(page, pageSize, search, sortBy, sortDesc), ct));
    }

    [HttpPost]${e.enterprise.idempotencyKey ? "\n    [IdempotentEndpoint]" : ""}
    [PermissionRequired("${mod}.${pl}.Create")]
    public async Task<IActionResult> Create([FromBody] Create${e.name}Command command, CancellationToken ct)
    {
        var result = await _mediator.Send(command, ct);
        return result.IsSuccess ? CreatedAtAction(nameof(GetAll), new { id = result.Value }, result.Value) : BadRequest(result.Error);
    }${customActions}
}
`;
}

function tsEntity(e: PreviewEntity): string {
  const props = valid(e);
  return `export interface ${e.name}Data {
  id: string;
${props.map((p) => `  ${camel(p.name)}${p.isRequired ? "" : "?"}: ${tsType(p)};`).join("\n")}
  createdAt: string;
  updatedAt?: string;
}

export class ${e.name} {
  constructor(private readonly data: ${e.name}Data) {}

  get id(): string { return this.data.id; }
${props.map((p) => `  get ${camel(p.name)}() { return this.data.${camel(p.name)}; }`).join("\n")}

  get displayName(): string {
    return ${props[0] ? `String(this.data.${camel(props[0].name)} || "Unnamed")` : '"Unnamed"'};
  }

  copyWith(updates: Partial<${e.name}Data>): ${e.name} {
    return new ${e.name}({ ...this.data, ...updates });
  }
}
`;
}

function zodSchemaTs(e: PreviewEntity): string {
  const props = valid(e).filter((p) => p.showInForm !== false && !p.isReadOnly && !p.isComputed && !p.autoSequencePattern);
  return `import { z } from "zod";\n\nexport const ${camel(e.name)}Schema = z.object({\n${props.map((p) => `  ${camel(p.name)}: ${zodExpr(p)},`).join("\n")}\n});\n\nexport type ${e.name}FormValues = z.infer<typeof ${camel(e.name)}Schema>;\n`;
}

function crudConfigTs(e: PreviewEntity): string {
  const cols = valid(e).filter((p) => p.showInList !== false);
  const views = e.uiConfig?.viewModes ?? ["Table", "Kanban"];
  const surface = e.uiConfig?.formSurface ?? "SlideOverDrawer";
  return `export const ${camel(e.name)}CrudConfig = {
  title: "${plural(e.name)}",
  viewModes: [${views.map((v) => `"${v}"`).join(", ")}],
  formSurface: "${surface}",
  bulkActions: {
    csvExport: ${e.uiConfig?.enableCsvExport ?? true},
    csvImport: ${e.uiConfig?.enableCsvImport ?? true},
    bulkDelete: ${e.uiConfig?.enableBulkDelete ?? true},
  },
  columns: [
${cols.map((p) => `    { key: "${camel(p.name)}", header: "${p.labelEn || p.name}", sortable: ${p.isSortable !== false}, widget: "${p.uiWidget && p.uiWidget !== "auto" ? p.uiWidget : defaultWidget(p)}"${p.pinColumn && p.pinColumn !== "none" ? `, pin: "${p.pinColumn}"` : ""}${p.isEncryptedPii ? ", masked: true" : ""}${p.type === "FK" && p.fkDisplayField ? `, displayField: "${camel(p.fkDisplayField)}"` : ""} },`).join("\n")}
  ],
  filters: [${valid(e).filter((p) => p.isFilterable).map((p) => `"${camel(p.name)}"`).join(", ")}],
  search: [${valid(e).filter((p) => p.isSearchable).map((p) => `"${camel(p.name)}"`).join(", ")}],
};
`;
}

function localesTs(e: PreviewEntity): string {
  const props = valid(e);
  const titleEn = e.uiConfig?.titleEn || e.name;
  const titleAr = e.uiConfig?.titleAr || inferArabicLabel(e.name);
  return `// Auto-generated Bilingual Sub-Module Locales (EN LTR + AR RTL Parity)
export const ${camel(e.name)}En = {
  title: "${titleEn}",
  pluralTitle: "${plural(titleEn)}",
  fields: {
${props.map((p) => `    ${camel(p.name)}: "${p.labelEn || p.name.replace(/([a-z])([A-Z])/g, "$1 $2")}",`).join("\n")}
  },
} as const;

export const ${camel(e.name)}Ar = {
  title: "${titleAr}",
  pluralTitle: "${titleAr}",
  fields: {
${props.map((p) => `    ${camel(p.name)}: "${p.labelAr || inferArabicLabel(p.name)}",`).join("\n")}
  },
} as const;
`;
}

export function defaultWidget(p: PropertyItem): string {
  if (p.uiWidget && p.uiWidget !== "auto") return p.uiWidget;
  switch (p.type) {
    case "bool": return "Switch";
    case "enum": return "Select";
    case "FK": return "Combobox";
    case "datetime": return "DatePicker";
    case "decimal": return p.format === "money" ? "CurrencyInput" : "Input";
    default: return p.format === "richtext" ? "RichText" : "Input";
  }
}

// ── Multi-entity generation ──────────────────────────────────────
export function generateFiles(mod: string, entities: PreviewEntity[]): VirtualFile[] {
  const files: VirtualFile[] = [];
  const M = mod.toLowerCase();
  for (const e of entities) {
    const n = e.name;
    const add = (id: string, path: string, language: VirtualFile["language"], content: string) =>
      files.push({ id: `${n}:${id}`, path, name: path.split("/").pop()!, language, status: "NEW", content });
    add("entity-cs", `src/Modules/${mod}/${mod}.Domain/Entities/${n}.cs`, "csharp", entityCs(mod, e));
    const enums = enumsCs(mod, e);
    if (enums) add("enums-cs", `src/Modules/${mod}/${mod}.Domain/Enums/${n}Enums.cs`, "csharp", enums);
    if (e.enterprise.outbox) add("events-cs", `src/Modules/${mod}/${mod}.Domain/Events/${n}Events.cs`, "csharp", eventsCs(mod, e));
    add("spec-cs", `src/Modules/${mod}/${mod}.Domain/Specifications/${n}SearchSpec.cs`, "csharp", specCs(mod, e));
    add("config-cs", `src/Modules/${mod}/${mod}.Infrastructure/Persistence/EntityConfigurations/${n}Configuration.cs`, "csharp", efConfigCs(mod, e));
    add("command-cs", `src/Modules/${mod}/${mod}.Application/Commands/${n}/Create${n}Command.cs`, "csharp", commandCs(mod, e));
    add("controller-cs", `src/Host/API/Controllers/${mod}/${plural(n)}Controller.cs`, "csharp", controllerCs(mod, e));
    add("entity-ts", `src/modules/${M}/${n.toLowerCase()}/src/domain/entities/${n}.ts`, "typescript", tsEntity(e));
    add("schema-ts", `src/modules/${M}/${n.toLowerCase()}/src/presentation/schemas/${camel(n)}.schema.ts`, "typescript", zodSchemaTs(e));
    add("crud-ts", `src/modules/${M}/${n.toLowerCase()}/src/presentation/${camel(n)}.crud-config.ts`, "typescript", crudConfigTs(e));
    add("locales-ts", `src/modules/${M}/${n.toLowerCase()}/locales/index.ts`, "typescript", localesTs(e));
  }
  const dbSets = entities.map((e) => `+    public DbSet<${e.name}> ${plural(e.name)} => Set<${e.name}>();`).join("\n");
  files.push({
    id: "dbcontext-diff", path: `src/Modules/${mod}/${mod}.Infrastructure/Persistence/${mod}DbContext.cs`,
    name: `${mod}DbContext.cs`, language: "diff", status: "MODIFIED",
    content: `@@ -15,4 +15,${4 + entities.length} @@ public class ${mod}DbContext : BaseDbContext\n     protected override string? ModuleName => "${mod}";\n     protected override string? Schema => base.Schema ?? "${M}";\n \n${dbSets}\n+\n     protected override void OnModelCreating(ModelBuilder modelBuilder)\n`,
  });
  files.push({
    id: "di-diff", path: `src/modules/${M}/di.ts`, name: "di.ts", language: "diff", status: "MODIFIED",
    content: `@@ -8,4 +8,${4 + entities.length * 2} @@ export interface ${mod}Container {\n${entities.map((e) => `+  ${camel(e.name)}Repository: I${e.name}Repository;`).join("\n")}\n }\n \n export function get${mod}Container(): ${mod}Container {\n${entities.map((e) => `+  const ${camel(e.name)}Repository = new ${e.name}Repository(new ${e.name}Service(apiService));`).join("\n")}\n`,
  });
  return files;
}

// ── Mermaid diagrams ─────────────────────────────────────────────
const mermaidType = (p: PropertyItem) =>
  p.type === "FK" ? (p.relationshipType === "one-to-many-collection" ? "collection" : "guid") : p.type === "enum" ? "enum" : p.type;

export function generateErDiagram(entities: PreviewEntity[]): string {
  const names = new Set(entities.map((e) => e.name));
  const out = ["erDiagram"];
  for (const e of entities) {
    out.push(`  ${e.name} {`);
    out.push("    guid Id PK");
    for (const p of valid(e)) {
      if (p.relationshipType === "one-to-many-collection") continue;
      const keys = [p.type === "FK" && p.relationshipType !== "cross-module-guid" ? "FK" : "", p.isUnique ? "UK" : ""].filter(Boolean).join(",");
      out.push(`    ${mermaidType(p)} ${p.name}${keys ? ` ${keys}` : ""}`);
    }
    out.push("  }");
  }
  for (const e of entities) {
    for (const p of valid(e)) {
      if (p.type !== "FK" || !p.fkEntity) continue;
      if (p.relationshipType === "one-to-many-collection" && names.has(p.fkEntity)) out.push(`  ${e.name} ||--o{ ${p.fkEntity} : "has many"`);
      else if (p.relationshipType === "intra-module-fk" && names.has(p.fkEntity)) out.push(`  ${p.fkEntity} ||--o{ ${e.name} : "${p.name}"`);
    }
  }
  return out.join("\n");
}

export function generateCqrsDiagram(entities: PreviewEntity[]): string {
  const out = ["flowchart LR"];
  for (const e of entities) {
    const n = e.name;
    out.push(`  ${n}Ctl["${plural(n)}Controller"] --> ${n}Cmd["Create/Update/Delete ${n}Command"]`);
    out.push(`  ${n}Ctl --> ${n}Qry["Get${plural(n)}Query"]`);
    out.push(`  ${n}Cmd --> ${n}H["Handler"] --> ${n}Repo[("I${n}Repository")]`);
    out.push(`  ${n}Qry --> ${n}Spec["${n}SearchSpec"] --> ${n}Repo`);
    if (e.enterprise.outbox) out.push(`  ${n}H -. domain events .-> ${n}Out["Outbox"]`);
    if (e.enterprise.webhooks) out.push(`  ${n}Out -.-> ${n}Wh["Webhook dispatcher"]`);
    if (e.stateMachine) for (const t of e.stateMachine.transitions.filter((x) => x.action)) out.push(`  ${n}Ctl --> ${n}${t.action}["${t.action} (${t.from.join("|")} → ${t.to})"] --> ${n}H`);
    if (e.customEndpoints) for (const ep of e.customEndpoints.filter((x) => x.name)) out.push(`  ${n}Ctl --> ${n}Ep${ep.name}["${ep.httpMethod} ${ep.route} (${ep.name})"] --> ${n}H`);
  }
  return out.join("\n");
}
