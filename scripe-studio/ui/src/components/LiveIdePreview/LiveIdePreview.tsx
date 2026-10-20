"use client";

import { useState, useMemo } from "react";
import {
  FileCode,
  FolderTree,
  Copy,
  Check,
  Code2,
  GitCommit,
  Layers,
  Sparkles,
  Eye,
  FilePlus,
  FileEdit,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { PropertyItem } from "../PropertyBuilder/PropertyBuilder";

export interface LiveIdePreviewProps {
  moduleName: string;
  entityName: string;
  properties: PropertyItem[];
  paradigm?: "ddd" | "standard";
}

interface VirtualFile {
  id: string;
  path: string;
  name: string;
  language: "csharp" | "typescript" | "json" | "diff";
  status: "NEW" | "MODIFIED";
  content: string;
  originalContent?: string;
}

export function LiveIdePreview({
  moduleName,
  entityName,
  properties,
  paradigm = "ddd",
}: LiveIdePreviewProps) {
  const [activeTab, setActiveTab] = useState<"code" | "diff">("code");
  const [selectedFileId, setSelectedFileId] = useState<string>("entity-cs");
  const [copied, setCopied] = useState(false);

  const mod = moduleName.trim() || "Inventory";
  const entity = entityName.trim() || "Item";
  const entityPlural = `${entity}s`;

  // Generate virtual files based on current module, entity, and properties
  const virtualFiles: VirtualFile[] = useMemo(() => {
    const validProps = properties.filter((p) => p.name.trim().length > 0);

    // 1. C# Domain Entity
    const entityPropsCode = validProps
      .map((p) => {
        let csType = p.type as string;
        if (p.type === "enum") csType = `${entity}${p.name}`;
        if (p.type === "FK") csType = "Guid";
        if (p.type === "datetime") csType = "DateTime";
        const nullability = !p.isRequired && csType !== "string" ? "?" : "";
        const defaultVal =
          csType === "string" ? ' = string.Empty;' : "";
        return `    public ${csType}${nullability} ${p.name} { get; private set; }${defaultVal ? ` ${defaultVal}` : ""}`;
      })
      .join("\n");

    const factoryParams = validProps
      .map((p) => {
        let csType = p.type as string;
        if (p.type === "enum") csType = `${entity}${p.name}`;
        if (p.type === "FK") csType = "Guid";
        if (p.type === "datetime") csType = "DateTime";
        const nullability = !p.isRequired && csType !== "string" ? "?" : "";
        const paramName = p.name.charAt(0).toLowerCase() + p.name.slice(1);
        return `${csType}${nullability} ${paramName}`;
      })
      .join(", ");

    const factoryAssignments = validProps
      .map((p) => {
        const paramName = p.name.charAt(0).toLowerCase() + p.name.slice(1);
        return `            ${p.name} = ${paramName},`;
      })
      .join("\n");

    const entityContent = `namespace SCRIPE.Modules.${mod}.Domain.Entities;

using SCRIPE.Core.Domain.Entities;
using SCRIPE.Modules.${mod}.Domain.Events;
using SCRIPE.Modules.${mod}.Domain.Enums;

/// <summary>
/// Domain Entity representing a ${entity}.
/// Encapsulated DDD AggregateRoot with private setters and domain events.
/// </summary>
public class ${entity} : AggregateRoot<Guid>
{
${entityPropsCode}

    // EF Core private constructor
    private ${entity}() { }

    /// <summary>
    /// Factory method for creating a valid ${entity} instance.
    /// </summary>
    public static ${entity} Create(${factoryParams})
    {
        var instance = new ${entity}
        {
            Id = Guid.NewGuid(),
${factoryAssignments}
            CreatedAt = DateTime.UtcNow
        };

        instance.AddDomainEvent(new ${entity}CreatedEvent(instance.Id));
        return instance;
    }

    /// <summary>
    /// Updates details of the ${entity} with domain event notification.
    /// </summary>
    public void UpdateDetails(${factoryParams})
    {
${validProps
  .map((p) => {
    const paramName = p.name.charAt(0).toLowerCase() + p.name.slice(1);
    return `        ${p.name} = ${paramName};`;
  })
  .join("\n")}
        UpdatedAt = DateTime.UtcNow;

        AddDomainEvent(new ${entity}UpdatedEvent(Id));
    }
}
`;

    // 2. Domain Events
    const eventsContent = `namespace SCRIPE.Modules.${mod}.Domain.Events;

using SCRIPE.Core.Domain.Events;

public record ${entity}CreatedEvent(Guid ${entity}Id) : DomainEvent;
public record ${entity}UpdatedEvent(Guid ${entity}Id) : DomainEvent;
`;

    // 3. EF Core Configuration
    const efConfigContent = `namespace SCRIPE.Modules.${mod}.Infrastructure.Persistence.EntityConfigurations;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using SCRIPE.Modules.${mod}.Domain.Entities;

public class ${entity}Configuration : IEntityTypeConfiguration<${entity}>
{
    public void Configure(EntityTypeBuilder<${entity}> builder)
    {
        builder.ToTable("${entityPlural}");
        builder.HasKey(x => x.Id);

        // Ignore domain events collection from physical mapping
        builder.Ignore(x => x.DomainEvents);

${validProps
  .map((p) => {
    const lines: string[] = [];
    if (p.type === "string") {
      lines.push(`        builder.Property(x => x.${p.name})`);
      if (p.maxLength) lines.push(`            .HasMaxLength(${p.maxLength})`);
      if (p.isRequired) lines.push(`            .IsRequired();`);
      else lines.push(`            ;`);
    } else if (p.type === "decimal") {
      lines.push(`        builder.Property(x => x.${p.name})`);
      lines.push(`            .HasPrecision(18, 2)`);
      if (p.isRequired) lines.push(`            .IsRequired();`);
      else lines.push(`            ;`);
    } else if (p.type === "enum") {
      lines.push(`        builder.Property(x => x.${p.name})`);
      lines.push(`            .HasConversion<string>()`);
      lines.push(`            .HasMaxLength(50);`);
    } else if (p.type === "FK") {
      lines.push(`        builder.Property(x => x.${p.name})`);
      lines.push(`            .IsRequired(); // Logical cross-module ID reference`);
    }
    return lines.join("\n");
  })
  .filter(Boolean)
  .join("\n\n")}
    }
}
`;

    // 4. CQRS Command & Handler
    const cqrsCommandContent = `namespace SCRIPE.Modules.${mod}.Application.Commands.${entity};

using AstraFlow;
using SCRIPE.Core.Common.Results;
using SCRIPE.Modules.${mod}.Domain.Entities;
using SCRIPE.Modules.${mod}.Domain.Interfaces;

public record Create${entity}Command(
${validProps
  .map((p) => {
    let csType = p.type as string;
    if (p.type === "enum") csType = `${entity}${p.name}`;
    if (p.type === "FK") csType = "Guid";
    if (p.type === "datetime") csType = "DateTime";
    const nullability = !p.isRequired && csType !== "string" ? "?" : "";
    return `    ${csType}${nullability} ${p.name}`;
  })
  .join(",\n")}
) : ICommand<Result<Guid>>;

public class Create${entity}CommandHandler : ICommandHandler<Create${entity}Command, Result<Guid>>
{
    private readonly I${entity}Repository _repository;
    private readonly IUnitOfWork _unitOfWork;

    public Create${entity}CommandHandler(I${entity}Repository repository, IUnitOfWork unitOfWork)
    {
        _repository = repository;
        _unitOfWork = unitOfWork;
    }

    public async Task<Result<Guid>> Handle(Create${entity}Command request, CancellationToken ct)
    {
        var entity = ${entity}.Create(
${validProps
  .map((p) => `            request.${p.name}`)
  .join(",\n")}
        );

        await _repository.AddAsync(entity, ct);
        await _unitOfWork.SaveChangesAsync(ct);

        return Result<Guid>.Success(entity.Id);
    }
}
`;

    // 5. Frontend Domain Entity (TypeScript)
    const frontendEntityContent = `export interface ${entity}Data {
  id: string;
${validProps
  .map((p) => {
    let tsType = "string";
    if (p.type === "int" || p.type === "decimal") tsType = "number";
    if (p.type === "bool") tsType = "boolean";
    if (p.type === "enum") tsType = (p.enumValues || ["Default"]).map((v) => `"${v}"`).join(" | ");
    const optional = !p.isRequired ? "?" : "";
    return `  ${p.name.charAt(0).toLowerCase() + p.name.slice(1)}${optional}: ${tsType};`;
  })
  .join("\n")}
  createdAt: string;
  updatedAt?: string;
}

export class ${entity} {
  constructor(private readonly data: ${entity}Data) {}

  get id(): string { return this.data.id; }
${validProps
  .map((p) => {
    const propName = p.name.charAt(0).toLowerCase() + p.name.slice(1);
    return `  get ${propName}() { return this.data.${propName}; }`;
  })
  .join("\n")}

  get displayName(): string {
    return ${validProps.length > 0 ? `String(this.data.${validProps[0].name.charAt(0).toLowerCase() + validProps[0].name.slice(1)} || "Unnamed")` : '"Unnamed"'};
  }

  copyWith(updates: Partial<${entity}Data>): ${entity} {
    return new ${entity}({ ...this.data, ...updates });
  }
}
`;

    // 6. Modified DbContext.cs Diff
    const dbContextDiff = `@@ -15,4 +15,6 @@ public class ${mod}DbContext : BaseDbContext
     protected override string? ModuleName => "${mod}";
     protected override string? Schema => base.Schema ?? "${mod.toLowerCase()}";
 
+    public DbSet<${entity}> ${entityPlural} => Set<${entity}>();
+
     protected override void OnModelCreating(ModelBuilder modelBuilder)
`;

    // 7. Modified Frontend di.ts Diff
    const diDiff = `@@ -8,4 +8,7 @@ export interface SystemContainer {
+  ${entity.charAt(0).toLowerCase() + entity.slice(1)}Repository: I${entity}Repository;
 }
 
 export function getSystemContainer(): SystemContainer {
+  const ${entity.charAt(0).toLowerCase() + entity.slice(1)}Service = new ${entity}Service(apiService);
+  const ${entity.charAt(0).toLowerCase() + entity.slice(1)}Repository = new ${entity}Repository(${entity.charAt(0).toLowerCase() + entity.slice(1)}Service);
`;

    return [
      {
        id: "entity-cs",
        path: `src/Modules/${mod}/${mod}.Domain/Entities/${entity}.cs`,
        name: `${entity}.cs`,
        language: "csharp",
        status: "NEW",
        content: entityContent,
      },
      {
        id: "events-cs",
        path: `src/Modules/${mod}/${mod}.Domain/Events/${entity}Events.cs`,
        name: `${entity}Events.cs`,
        language: "csharp",
        status: "NEW",
        content: eventsContent,
      },
      {
        id: "config-cs",
        path: `src/Modules/${mod}/${mod}.Infrastructure/Persistence/EntityConfigurations/${entity}Configuration.cs`,
        name: `${entity}Configuration.cs`,
        language: "csharp",
        status: "NEW",
        content: efConfigContent,
      },
      {
        id: "command-cs",
        path: `src/Modules/${mod}/${mod}.Application/Commands/${entity}/Create${entity}Command.cs`,
        name: `Create${entity}Command.cs`,
        language: "csharp",
        status: "NEW",
        content: cqrsCommandContent,
      },
      {
        id: "entity-ts",
        path: `src/modules/${mod.toLowerCase()}/${entity.toLowerCase()}/src/domain/entities/${entity}.ts`,
        name: `${entity}.ts`,
        language: "typescript",
        status: "NEW",
        content: frontendEntityContent,
      },
      {
        id: "dbcontext-diff",
        path: `src/Modules/${mod}/${mod}.Infrastructure/Persistence/${mod}DbContext.cs`,
        name: `${mod}DbContext.cs`,
        language: "diff",
        status: "MODIFIED",
        content: dbContextDiff,
      },
      {
        id: "di-diff",
        path: `src/modules/${mod.toLowerCase()}/di.ts`,
        name: `di.ts`,
        language: "diff",
        status: "MODIFIED",
        content: diDiff,
      },
    ];
  }, [mod, entity, entityPlural, properties, paradigm]);

  const selectedFile =
    virtualFiles.find((f) => f.id === selectedFileId) || virtualFiles[0];

  const handleCopy = () => {
    if (!selectedFile) return;
    navigator.clipboard.writeText(selectedFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-base))] overflow-hidden flex flex-col h-[520px]">
      {/* ── Header with Mode Switcher & File Metadata ─────────────── */}
      <div className="p-3 border-b border-[rgb(var(--border-subtle))] bg-black/20 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Code2 className="w-4 h-4 text-violet-400" />
          <span className="text-xs font-bold text-[rgb(var(--text-primary))]">
            Live IDE Scaffold Preview
          </span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/10 border border-violet-500/20 text-violet-300 font-mono">
            {virtualFiles.length} files modeled
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Code vs Diff Mode Toggle */}
          <div className="flex items-center p-0.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs">
            <button
              type="button"
              onClick={() => setActiveTab("code")}
              className={cn(
                "px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1",
                activeTab === "code"
                  ? "bg-violet-500 text-white"
                  : "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
              )}
            >
              <Eye className="w-3 h-3" /> Code Preview
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("diff")}
              className={cn(
                "px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1",
                activeTab === "diff"
                  ? "bg-violet-500 text-white"
                  : "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
              )}
            >
              <GitCommit className="w-3 h-3" /> Diff Viewer
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="p-1.5 rounded-lg border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))] hover:bg-[rgb(var(--surface-hover))] text-xs text-[rgb(var(--text-secondary))] flex items-center gap-1 cursor-pointer transition-colors"
            title="Copy code to clipboard"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span className="text-[10px] hidden sm:inline">{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>

      {/* ── Main Split View (File Tree | Code Editor) ─────────────── */}
      <div className="flex-1 flex overflow-hidden">
        {/* Virtual File Tree Sidebar */}
        <div className="w-64 border-r border-[rgb(var(--border-subtle))] bg-black/10 overflow-y-auto p-2 space-y-1">
          <div className="text-[10px] font-mono text-[rgb(var(--text-muted))] uppercase tracking-wider px-2 py-1 flex items-center justify-between">
            <span className="flex items-center gap-1">
              <FolderTree className="w-3 h-3 text-violet-400" /> Planned Changes
            </span>
          </div>

          {virtualFiles
            .filter((f) => (activeTab === "diff" ? f.status === "MODIFIED" : f.status === "NEW"))
            .map((file) => {
              const isSelected = selectedFile?.id === file.id;
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => setSelectedFileId(file.id)}
                  className={cn(
                    "w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-center gap-2 transition-all cursor-pointer group",
                    isSelected
                      ? "bg-violet-500/15 border border-violet-500/30 text-violet-200"
                      : "hover:bg-[rgb(var(--surface-elevated))] text-[rgb(var(--text-secondary))]"
                  )}
                >
                  {file.status === "NEW" ? (
                    <FilePlus className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <FileEdit className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  )}
                  <div className="truncate flex-1">
                    <div className="font-mono text-[11px] font-medium truncate">{file.name}</div>
                    <div className="text-[9px] text-[rgb(var(--text-muted))] truncate">{file.path}</div>
                  </div>
                  <span
                    className={cn(
                      "text-[9px] px-1 py-0.2 rounded font-mono font-semibold shrink-0",
                      file.status === "NEW"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-amber-500/20 text-amber-300"
                    )}
                  >
                    {file.status}
                  </span>
                </button>
              );
            })}
        </div>

        {/* Syntax-Highlighted Code View */}
        <div className="flex-1 flex flex-col bg-[rgb(var(--surface-base))] overflow-hidden">
          {/* File path banner */}
          <div className="px-4 py-2 border-b border-[rgb(var(--border-subtle))] bg-black/5 flex items-center justify-between text-xs font-mono text-[rgb(var(--text-muted))]">
            <span className="text-[rgb(var(--text-secondary))] truncate">{selectedFile.path}</span>
            <span className="text-[10px] text-violet-400 bg-violet-500/10 px-2 py-0.5 rounded uppercase">
              {selectedFile.language}
            </span>
          </div>

          {/* Formatted Code Lines */}
          <div className="flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed">
            <pre className="text-[rgb(var(--text-primary))]">
              {selectedFile.content.split("\n").map((line, idx) => {
                const isDiffAdd = line.startsWith("+");
                const isDiffDel = line.startsWith("-");
                const isDiffHdr = line.startsWith("@");

                return (
                  <div
                    key={idx}
                    className={cn(
                      "flex gap-3 px-1 py-0.5 rounded",
                      isDiffAdd && "bg-emerald-500/15 text-emerald-300",
                      isDiffDel && "bg-red-500/15 text-red-300",
                      isDiffHdr && "text-cyan-400 font-bold"
                    )}
                  >
                    <span className="w-8 select-none text-[rgb(var(--text-muted))] text-right opacity-50 shrink-0">
                      {idx + 1}
                    </span>
                    <span className="flex-1 whitespace-pre">{line || " "}</span>
                  </div>
                );
              })}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
