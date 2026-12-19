/**
 * Code generation commands:
 * scripe new-event / new-spec / new-validator / new-enum / new-middleware / new-hook / new-component / new-page
 */

import { assertNewPageAvailable } from "../utils/frontend-routes.js";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { emitFile, isCapturing } from "../utils/emit.js";
import { join } from "path";
import * as print from "../utils/printer.js";
import { ensureDir, parseSimpleProperties as parseProperties, parseValidationProps } from "./codegen-helpers.js";
import { resolveFrontendSubmoduleTarget } from "../utils/scanner.js";

// ── Event Generator ──

export interface EventGenerationResult {
      eventFile: string;
      handlerFile: string;
      eventContent: string;
      handlerContent: string;
}

export async function newEventCommand(
      module: string, eventName: string,
      opts: { properties?: string; dryRun?: boolean } = {}
): Promise<EventGenerationResult> {
      const config = loadConfig();
      const props = parseProperties(opts.properties);

      const eventFile = join(config.paths.backend.modulesDir, module, `${module}.Domain`, "Events", `${eventName}Event.cs`);
      const handlerFile = join(config.paths.backend.modulesDir, module, `${module}.Application`, "EventHandlers", `${eventName}EventHandler.cs`);

      const eventContent = `using AstraFlow.Contracts;

namespace ${module}.Domain.Events;

public record ${eventName}Event(${props.map((p) => `${p.type} ${p.name}`).join(", ")}) : INotification;
`;

      const handlerContent = `using AstraFlow.Mediator;
using Microsoft.Extensions.Logging;
using ${module}.Domain.Events;

namespace ${module}.Application.EventHandlers;

public class ${eventName}EventHandler : INotificationHandler<${eventName}Event>
{
    private readonly ILogger<${eventName}EventHandler> _logger;

    public ${eventName}EventHandler(ILogger<${eventName}EventHandler> logger)
    {
        _logger = logger;
    }

    public Task Handle(${eventName}Event notification, CancellationToken cancellationToken)
    {
        _logger.LogInformation("Handling ${eventName} event");
        _logger.LogDebug("{EventName} payload: {@Notification}", nameof(${eventName}Event), notification);
        return Task.CompletedTask;
    }
}
`;

      if (opts.dryRun) {
            print.dryRunBanner();
            print.fileAction("CREATE", eventFile);
            print.fileAction("CREATE", handlerFile);
            return { eventFile, handlerFile, eventContent, handlerContent };
      }

      ensureDir(eventFile);
      ensureDir(handlerFile);
      emitFile(eventFile, eventContent, "utf-8");
      emitFile(handlerFile, handlerContent, "utf-8");

      print.done(`Created ${eventName} event + handler`);
      print.fileAction("CREATE", eventFile);
      print.fileAction("CREATE", handlerFile);

      return { eventFile, handlerFile, eventContent, handlerContent };
}

// ── Specification Generator ──

export async function newSpecCommand(
      module: string, entity: string,
      opts: { filter?: string; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const filters = opts.filter?.split(",") ?? ["search"];

      const specFile = join(config.paths.backend.modulesDir, module, `${module}.Domain`, "Specifications", `${entity}SearchSpec.cs`);

      const names = filters.map((f) => f.trim()).filter(Boolean);
      const specParams: string[] = [];
      const filterBlocks: string[] = [];
      for (const f of names) {
            switch (f) {
                  case "search":
                        specParams.push("string? search = null");
                        filterBlocks.push(`        if (!string.IsNullOrWhiteSpace(search))\n        {\n            Query.Where(x => x.Name.Contains(search));\n        }`);
                        break;
                  case "status":
                        specParams.push("string? status = null");
                        filterBlocks.push(`        if (!string.IsNullOrWhiteSpace(status))\n        {\n            Query.Where(x => x.Status.ToString() == status);\n        }`);
                        break;
                  case "dateRange":
                        specParams.push("DateTime? from = null", "DateTime? to = null");
                        filterBlocks.push(`        if (from.HasValue)\n        {\n            Query.Where(x => x.CreatedAt >= from.Value);\n        }\n\n        if (to.HasValue)\n        {\n            Query.Where(x => x.CreatedAt <= to.Value);\n        }`);
                        break;
                  default: {
                        const prop = f.charAt(0).toUpperCase() + f.slice(1);
                        const arg = f.charAt(0).toLowerCase() + f.slice(1);
                        specParams.push(`string? ${arg} = null`);
                        filterBlocks.push(`        if (!string.IsNullOrWhiteSpace(${arg}))\n        {\n            Query.Where(x => x.${prop}.ToString() == ${arg});\n        }`);
                  }
            }
      }
      const filterLogic = filterBlocks.join("\n\n");

      const content = `using Core.Domain.Specifications;
using ${module}.Domain.Entities;

namespace ${module}.Domain.Specifications;

public class ${entity}SearchSpec : QuerySpecification<${entity}>
{
    public ${entity}SearchSpec(${specParams.join(", ")})
    {
${filterLogic}

        Query.OrderByDescending(x => x.CreatedAt);
    }
}
`;

      if (opts.dryRun) { print.dryRunBanner(); print.fileAction("CREATE", specFile); return; }

      ensureDir(specFile);
      emitFile(specFile, content, "utf-8");
      print.done(`Created ${entity}SearchSpec`);
      print.fileAction("CREATE", specFile);
}

// ── Validator Generator ──

export async function newValidatorCommand(
      module: string, command: string,
      opts: { properties?: string; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const props = parseValidationProps(opts.properties);

      const validatorFile = join(config.paths.backend.modulesDir, module, `${module}.Application`, "Validators", `${command}CommandValidator.cs`);

      const rules = props.map((p) => {
            let rule = `        RuleFor(x => x.${p.name})`;
            if (p.required) rule += `.NotEmpty().WithMessage("${p.name} is required")`;
            if (p.maxLength) rule += `.MaximumLength(${p.maxLength}).WithMessage("${p.name} must not exceed ${p.maxLength} characters")`;
            if (p.min !== undefined) rule += `.GreaterThanOrEqualTo(${p.min})`;
            return `${rule};`;
      }).join("\n");

      const content = `using FluentValidation;
using ${module}.Application.Commands;

namespace ${module}.Application.Validators;

public class ${command}CommandValidator : AbstractValidator<${command}Command>
{
    public ${command}CommandValidator()
    {
${rules}
    }
}
`;

      if (opts.dryRun) { print.dryRunBanner(); print.fileAction("CREATE", validatorFile); return; }

      ensureDir(validatorFile);
      emitFile(validatorFile, content, "utf-8");
      print.done(`Created ${command}CommandValidator`);
      print.fileAction("CREATE", validatorFile);
}

// ── Enum Generator ──

export async function newEnumCommand(
      module: string, enumName: string, valuesStr: string,
      opts: { dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const values = valuesStr.split(",").map((v) => v.trim());

      const enumFile = join(config.paths.backend.modulesDir, module, `${module}.Domain`, "Enums", `${enumName}.cs`);

      const members = values.map((v, i) => `    ${v} = ${i}`).join(",\n");
      const content = `namespace ${module}.Domain.Enums;\n\npublic enum ${enumName}\n{\n${members}\n}\n`;

      if (opts.dryRun) { print.dryRunBanner(); print.fileAction("CREATE", enumFile); return; }

      ensureDir(enumFile);
      emitFile(enumFile, content, "utf-8");
      print.done(`Created ${enumName} enum with ${values.length} values`);
      print.fileAction("CREATE", enumFile);
}

// ── Middleware Generator ──

export async function newMiddlewareCommand(
      name: string,
      opts: { wire?: boolean; stage?: string; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const middlewareFile = join(config.paths.backend.hostDir, "Middleware", `${name}Middleware.cs`);

      const content = `using System.Net;

namespace API.Middleware;

public class ${name}Middleware
{
    private readonly RequestDelegate _next;
    private readonly ILogger<${name}Middleware> _logger;

    public ${name}Middleware(RequestDelegate next, ILogger<${name}Middleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        // Pre-processing runs before the rest of the pipeline.
        _logger.LogDebug("${name}Middleware executing");

        await _next(context);
    }
}

public static class ${name}MiddlewareExtensions
{
    public static IApplicationBuilder Use${name}(this IApplicationBuilder builder)
    {
        return builder.UseMiddleware<${name}Middleware>();
    }
}
`;

      if (opts.dryRun) {
            print.dryRunBanner();
            print.fileAction("CREATE", middlewareFile);
            if (opts.wire) print.fileAction("MODIFY", join(config.paths.backend.hostDir, "Extensions", "MiddlewarePipeline.cs"), "add middleware to pipeline");
            return;
      }

      ensureDir(middlewareFile);
      emitFile(middlewareFile, content, "utf-8");
      print.done(`Created ${name}Middleware`);
      print.fileAction("CREATE", middlewareFile);

      if (opts.wire) {
            const pipelinePath = join(config.paths.backend.hostDir, "Extensions", "MiddlewarePipeline.cs");
            if (existsSync(pipelinePath)) {
                  let pipelineContent = readFileSync(pipelinePath, "utf-8");
                  if (pipelineContent.includes(`app.Use${name}()`)) {
                        print.info(`app.Use${name}() is already registered in MiddlewarePipeline.cs`);
                        return;
                  }

                  const stage = (opts.stage || "routing").toLowerCase();
                  let stageRegex: RegExp;
                  switch (stage) {
                        case "early":
                              stageRegex = /(\r?\n\s*app\.UseForwardedHeadersConfiguration\(\);)/;
                              break;
                        case "security":
                              stageRegex = /(\r?\n\s*app\.UseSecurityConfiguration\([^)]*\);)/;
                              break;
                        case "tenant":
                        case "auth":
                              stageRegex = /(\r?\n\s*app\.UseAuthorization\(\);)/;
                              break;
                        case "ratelimiting":
                        case "ratelimit":
                              stageRegex = /(\r?\n\s*app\.UseRateLimiter\(\);|\r?\n\s*app\.UseRateLimiting\(\);)/;
                              break;
                        case "routing":
                        default:
                              stageRegex = /(\r?\n\s*app\.MapControllers\(\);)/;
                              break;
                  }

                  const insertion = `\r\n        app.Use${name}();`;
                  if (stageRegex.test(pipelineContent)) {
                        pipelineContent = pipelineContent.replace(stageRegex, `${insertion}$1`);
                        emitFile(pipelinePath, pipelineContent, "utf-8");
                        print.fileAction("MODIFY", pipelinePath, `added middleware to pipeline (${stage} stage)`);
                  } else {
                        // Fallback to MapControllers
                        const fallbackRegex = /(\r?\n\s*app\.MapControllers\(\);)/;
                        if (fallbackRegex.test(pipelineContent)) {
                              pipelineContent = pipelineContent.replace(fallbackRegex, `${insertion}$1`);
                              emitFile(pipelinePath, pipelineContent, "utf-8");
                              print.fileAction("MODIFY", pipelinePath, "added middleware before MapControllers()");
                        } else {
                              print.warn("Could not find pipeline hook in MiddlewarePipeline.cs. Please wire manually.");
                        }
                  }
            } else {
                  print.warn("MiddlewarePipeline.cs not found. Auto-wiring skipped.");
            }
      }
}

// ── React Hook Generator ──

export async function newHookCommand(
      module: string, hookName: string,
      opts: { dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();

      // Determine if system submodule or standalone module (sub-module isolation safe)
      const hookDir = module === "system"
            ? join(config.paths.frontend.root, "src", "core", "hooks")
            : join(resolveFrontendSubmoduleTarget(config.paths.frontend.modulesDir, module), "src", "presentation", "viewmodels");

      const hookFile = join(hookDir, `${hookName}.ts`);

      const content = `"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEnhancedToast } from "@core/hooks/use-enhanced-toast";
import { useCurrentTenantId } from "@core/providers/tenant-context-provider";

const BASE_QUERY_KEY = "${hookName.replace(/^use/i, "").toLowerCase()}";

export function ${hookName}<T = unknown>(fetcher: () => Promise<T[]>) {
  const queryClient = useQueryClient();
  const tenantId = useCurrentTenantId();
  const { operationSuccess, operationError } = useEnhancedToast();
  const queryKey = [BASE_QUERY_KEY, tenantId] as const;

  const query = useQuery({
    queryKey,
    queryFn: fetcher,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey });
  };

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
    invalidate,
    notifySuccess: operationSuccess,
    notifyError: operationError,
  };
}
`;

      if (opts.dryRun) { print.dryRunBanner(); print.fileAction("CREATE", hookFile); return; }

      ensureDir(hookFile);
      emitFile(hookFile, content, "utf-8");
      print.done(`Created ${hookName}`);
      print.fileAction("CREATE", hookFile);
}

// ── React Component Generator ──

type ComponentType = "ui" | "view" | "form" | "card" | "list" | "dialog";

export async function newComponentCommand(
      module: string, componentName: string,
      opts: { type?: ComponentType; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const type = opts.type ?? "ui";

      const targetSubmodule = resolveFrontendSubmoduleTarget(config.paths.frontend.modulesDir, module);
      const compDir = type === "view"
            ? join(targetSubmodule, "src", "presentation", "views")
            : join(targetSubmodule, "src", "presentation", "components");

      const compFile = join(compDir, `${componentName}.tsx`);
      const content = componentTemplate(type, componentName);

      if (opts.dryRun) { print.dryRunBanner(); print.fileAction("CREATE", compFile); return; }

      ensureDir(compFile);
      emitFile(compFile, content, "utf-8");
      print.done(`Created ${componentName} (${type})`);
      print.fileAction("CREATE", compFile);
}

function componentTemplate(type: ComponentType, componentName: string): string {
      switch (type) {
            case "form":
                  return `"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@core/ui/button";
import { Card } from "@core/ui/card";
import { Input } from "@core/ui/input";
import { Label } from "@core/ui/label";
import { useEnhancedToast } from "@core/hooks/use-enhanced-toast";

type ${componentName}Values = Record<string, string>;

interface FieldDef {
  name: string;
  label: string;
  type?: "text" | "number" | "email" | "password";
  required?: boolean;
}

interface ${componentName}Props {
  fields: FieldDef[];
  initialValues?: ${componentName}Values;
  onSubmit?: (values: ${componentName}Values) => Promise<void> | void;
}

export function ${componentName}({ fields, initialValues = {}, onSubmit }: ${componentName}Props) {
  const [values, setValues] = useState<${componentName}Values>(initialValues);
  const { operationSuccess, operationError } = useEnhancedToast();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await onSubmit?.(values);
      operationSuccess("Save", "${componentName} saved");
    } catch (err) {
      operationError("Save", undefined, err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <Card className="border-nx-line bg-nx-surface p-4 text-nx-ink rounded-nx-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        {fields.map((field) => (
          <div key={field.name} className="space-y-1.5">
            <Label htmlFor={field.name} className="text-xs text-nx-ink-2">
              {field.label}
            </Label>
            <Input
              id={field.name}
              type={field.type ?? "text"}
              required={field.required}
              value={values[field.name] ?? ""}
              onChange={(e) => setValues((prev) => ({ ...prev, [field.name]: e.target.value }))}
              className="w-full"
            />
          </div>
        ))}
        <Button type="submit" variant="default">
          Submit
        </Button>
      </form>
    </Card>
  );
}
`;
            case "card":
                  return `"use client";

import type { ReactNode } from "react";
import { Card } from "@core/ui/card";

interface ${componentName}Props {
  title?: string;
  children?: ReactNode;
}

export function ${componentName}({ title = "${componentName}", children }: ${componentName}Props) {
  return (
    <Card className="border-nx-line bg-nx-surface hover:border-nx-line-hi p-4 text-nx-ink rounded-nx-md">
      <h3 className="text-sm font-semibold text-nx-ink">{title}</h3>
      <div className="mt-2 text-sm text-nx-ink-2">{children}</div>
    </Card>
  );
}
`;
            case "list":
                  return `"use client";

import type { ReactNode } from "react";
import { Card } from "@core/ui/card";

interface ${componentName}Props<T> {
  items: T[];
  renderItem: (item: T, index: number) => ReactNode;
  emptyText?: string;
}

export function ${componentName}<T>({ items, renderItem, emptyText = "No items" }: ${componentName}Props<T>) {
  if (items.length === 0) {
    return <p className="text-xs text-nx-ink-3">{emptyText}</p>;
  }

  return (
    <div className="space-y-2">
      {items.map((item, i) => (
        <Card key={i} className="border-nx-line bg-nx-surface hover:border-nx-line-hi p-3 text-nx-ink rounded-nx-md">
          {renderItem(item, i)}
        </Card>
      ))}
    </div>
  );
}
`;
            case "dialog":
                  return `"use client";

import type { ReactNode } from "react";
import { Dialog } from "@core/ui/dialog";
import { Button } from "@core/ui/button";

interface ${componentName}Props {
  open: boolean;
  onClose: () => void;
  title?: string;
  children?: ReactNode;
}

export function ${componentName}({ open, onClose, title, children }: ${componentName}Props) {
  if (!open) return null;

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <div className="border border-nx-line bg-nx-surface p-6 max-w-md w-full rounded-nx-lg text-nx-ink">
        {title && <h3 className="text-sm font-semibold text-nx-ink mb-2">{title}</h3>}
        <div className="text-sm text-nx-ink-2">{children}</div>
        <div className="mt-4 flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
`;
            case "ui":
            case "view":
            default:
                  return `"use client";

import type { ReactNode } from "react";
import { Card } from "@core/ui/card";

interface ${componentName}Props {
  className?: string;
  children?: ReactNode;
}

export function ${componentName}({ className, children }: ${componentName}Props) {
  return (
    <Card className={className ?? "border-nx-line bg-nx-surface p-6 text-nx-ink rounded-nx-md"}>
      <h2 className="text-base font-semibold text-nx-ink">${componentName}</h2>
      <div className="mt-3 text-sm text-nx-ink-2">{children}</div>
    </Card>
  );
}
`;
      }
}

// ── TanStack Page Generator ──

export async function newPageCommand(
      route: string,
      opts: { permission?: string; dryRun?: boolean },
      root = loadConfig().paths.frontend.root,
): Promise<void> {
      const native = assertNewPageAvailable(root, route);
      const pageFile = join(root, "src", "routes", "_modules", native, "index.tsx");
      const permission = opts.permission;
      if (permission !== undefined && !/^[\w.:-]+$/.test(permission)) throw new Error("Invalid permission key");
      const content = `import { createFileRoute } from "@tanstack/react-router";
import { ModuleErrorBoundary } from "@core/ui/module-error-boundary";
${permission ? 'import { PermissionGate } from "@core/components/permission-gate";\n' : ''}
export const Route = createFileRoute("/_modules/${native}/")({
  component: Page,
});

function Page() {
  return (
    <ModuleErrorBoundary moduleName="${native.split("/")[0]}">
      ${permission ? `<PermissionGate permission="${permission}">` : ""}
      {/* Replace the placeholder with the module's localized View. */}
      <main className="min-h-screen bg-nx-ground p-6 text-nx-ink" />
      ${permission ? "</PermissionGate>" : ""}
    </ModuleErrorBoundary>
  );
}
`;

      if (opts.dryRun) {
            print.dryRunBanner();
            print.fileAction("CREATE", pageFile);
            if (opts.permission) {
                  print.warn(`Register ${opts.permission} manually in permissions.ts and PAGE_PERMISSIONS`);
            }
            return;
      }

      if (isCapturing()) {
            emitFile(pageFile, content);
            return;
      }

      ensureDir(pageFile);
      writeFileSync(pageFile, content, { encoding: "utf8", flag: "wx" });
      print.info("Run pnpm build before pnpm typecheck in SCRIPE-Frontend to refresh the typed route tree.");
      print.done(`Created page: /${route}`);
      print.fileAction("CREATE", pageFile);

      if (opts.permission) {
            print.warn(`Remember to add "${opts.permission}" to permissions.ts and PAGE_PERMISSIONS`);
      }
}
