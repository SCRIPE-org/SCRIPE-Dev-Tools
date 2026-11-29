/**
 * CQRS Command & Query Generator for SCRIPE
 * Generates AstraFlow ICommand/IQuery, Handler returning Result<T>, and FluentValidation validator.
 */

import chalk from "chalk";
import { loadConfig, type ResolvedConfig } from "../config/scripe-config.js";
import { emitFile } from "../utils/emit.js";
import { join } from "path";
import * as print from "../utils/printer.js";
import { ensureDir, parseSimpleProperties } from "./codegen-helpers.js";

export interface NewCqrsOptions {
  type?: string;              // "command" | "cmd" | "query"
  properties?: string;        // "CourtId:Guid,Notes:string?"
  returns?: string;           // Return type inside Result<T>, default Guid or specified DTO
  feature?: string;           // Optional feature sub-folder under Commands/Queries
  rowVersion?: boolean;       // Include byte[] RowVersion (auto-enabled for Update*/Delete* commands)
  cacheInvalidate?: boolean;  // Implement IInvalidatesCache (auto-enabled for Create*/Update*/Delete* commands)
  idempotent?: boolean;       // Implement IIdempotentCommand with ambient key resolution
  naturallyIdempotent?: string; // Reason argument for [NaturallyIdempotent("reason")]
  exempt?: string;            // Reason argument for [IdempotencyExempt("reason")]
  featureFlag?: string;       // IRequireFeature gate key (defaults to "<Module>.Enabled")
  noFeatureGate?: boolean;    // Skip IRequireFeature (e.g. Core/public pre-auth ops)
  dryRun?: boolean;
  configOverride?: ResolvedConfig;
}

export interface NewCqrsResult {
  commandFile: string;
  handlerFile: string;
  validatorFile?: string;
  requestContent: string;
  handlerContent: string;
  validatorContent?: string;
}

export async function newCqrsCommand(
  module: string,
  name: string,
  opts: NewCqrsOptions = {}
): Promise<NewCqrsResult> {
  const config = opts.configOverride ?? loadConfig();
  const isQuery = opts.type?.toLowerCase() === "query";
  const typeLabel = isQuery ? "Query" : "Command";

  // Normalize operation name
  let cleanName = name.trim();
  if (isQuery && !cleanName.endsWith("Query")) {
    cleanName = `${cleanName}Query`;
  } else if (!isQuery && !cleanName.endsWith("Command")) {
    cleanName = `${cleanName}Command`;
  }

  const props = parseSimpleProperties(opts.properties);
  const isUpdateOrDelete = !isQuery && /^(Update|Delete)[A-Z]/.test(cleanName);
  const needsRowVersion = !isQuery && (Boolean(opts.rowVersion) || isUpdateOrDelete);
  if (needsRowVersion && !props.some((p) => p.name.toLowerCase() === "rowversion")) {
    props.push({ name: "RowVersion", type: "byte[]", required: true });
  }

  // Idempotency Policy classification
  const isExempt = opts.exempt !== undefined;
  const isNatural = opts.naturallyIdempotent !== undefined;
  if (opts.idempotent && (isExempt || isNatural)) {
    throw new Error("Cannot combine --idempotent with --naturally-idempotent or --exempt.");
  }
  const isIdempotent = !isQuery && !isExempt && !isNatural;
  const enforceFeatureGate = opts.noFeatureGate !== true;
  const resolvedFeatureFlag = (opts.featureFlag ?? `${module}.Enabled`).trim();
  if (enforceFeatureGate && !/^[A-Za-z0-9._-]+$/.test(resolvedFeatureFlag)) {
    throw new Error(
      `Invalid --feature-flag '${resolvedFeatureFlag}'. Feature gate names may only contain letters, digits, '.', '_', and '-'.`
    );
  }

  if (isIdempotent && !props.some((p) => p.name.toLowerCase() === "idempotencykey")) {
    props.push({ name: "IdempotencyKey", type: "string?", required: false });
  }

  const paramList = props
    .map((p) => {
      if (p.name === "IdempotencyKey") return "string? IdempotencyKey = null";
      if (p.name === "RowVersion" && p.type === "byte[]") return "byte[] RowVersion";
      if (p.type.endsWith("?")) return `${p.type} ${p.name} = null`;
      return `${p.type} ${p.name}`;
    })
    .join(", ");

  // Return type calculation
  let returnType = opts.returns?.trim();
  if (!returnType) {
    returnType = isQuery ? "object" : "Guid";
  }
  const isVoidResult = returnType.toLowerCase() === "void";

  const subDir = isQuery ? "Queries" : "Commands";
  const featureFolder = opts.feature?.trim();
  const appDir = featureFolder
    ? join(config.paths.backend.modulesDir, module, `${module}.Application`, subDir, featureFolder)
    : join(config.paths.backend.modulesDir, module, `${module}.Application`, subDir);
  const ns = featureFolder
    ? `${module}.Application.${subDir}.${featureFolder}`
    : `${module}.Application.${subDir}`;

  const requestFile = join(appDir, `${cleanName}.cs`);
  const handlerFile = join(appDir, `${cleanName}Handler.cs`);
  const validatorFile = isQuery ? undefined : join(appDir, `${cleanName}Validator.cs`);

  const isCrudMutation = !isQuery && /^(Create|Update|Delete)[A-Z]/.test(cleanName);
  const needsCacheInvalidation = !isQuery && (opts.cacheInvalidate ?? isCrudMutation);

  // 1. Command / Query Definition
  let requestContent = "";
  if (isQuery) {
    const queryInterfaces = enforceFeatureGate
      ? `IQuery<Result<${returnType}>>, IRequireFeature`
      : `IQuery<Result<${returnType}>>`;
    const queryBody = enforceFeatureGate
      ? `\n{\n    public string RequiredFeatureName => "${resolvedFeatureFlag}";\n}\n`
      : ";\n";
    requestContent = `using System;
using System.Collections.Generic;
using AstraFlow.Mediator;
using Core.Application.Abstractions;
using Core.Application.Common;

namespace ${ns};

/// <summary>
/// ${cleanName} query.
/// </summary>
public sealed record ${cleanName}(${paramList}) : ${queryInterfaces}${queryBody}`;
  } else {
    let attribute = "";
    if (opts.exempt !== undefined) {
      const reason = (opts.exempt || "").trim();
      if (reason.length < 10) {
        throw new Error("A concrete architectural justification reason (at least 10 characters) is required for --exempt.");
      }
      attribute = `[IdempotencyExempt("${reason}")]\n`;
    } else if (opts.naturallyIdempotent !== undefined) {
      const reason = (opts.naturallyIdempotent || "").trim();
      if (reason.length < 10) {
        throw new Error("A concrete architectural justification reason (at least 10 characters) is required for --naturally-idempotent.");
      }
      attribute = `[NaturallyIdempotent("${reason}")]\n`;
    }

    const baseInterface = isVoidResult ? "ICommand" : `ICommand<${returnType}>`;
    let interfaces = baseInterface;
    if (enforceFeatureGate) interfaces += ", IRequireFeature";
    if (needsCacheInvalidation) interfaces += ", IInvalidatesCache";
    if (isIdempotent) interfaces += ", IIdempotentCommand";

    const bodyMembers: string[] = [];
    if (isIdempotent) {
      bodyMembers.push("    public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey(IdempotencyKey);");
    }
    if (enforceFeatureGate) {
      bodyMembers.push(`    public string RequiredFeatureName => "${resolvedFeatureFlag}";`);
    }
    if (needsCacheInvalidation) {
      bodyMembers.push(`    /// <summary>\n    /// Cache key prefixes invalidated when <see cref="${cleanName}"/> succeeds.\n    /// </summary>\n    public string[] CachePrefixesToInvalidate => ["${module.toLowerCase()}:"];`);
    }

    const recordBody = bodyMembers.length > 0
      ? `\n{\n${bodyMembers.join("\n\n")}\n}\n`
      : ";\n";

    const cacheUsing = needsCacheInvalidation ? "\nusing Core.Application.Caching;" : "";
    requestContent = `using System;
using System.Collections.Generic;
using AstraFlow.Mediator;
using Core.Application.Abstractions;
using Core.Application.Common;
using Core.Application.Idempotency;${cacheUsing}

namespace ${ns};

/// <summary>
/// ${cleanName} command.
/// </summary>
${attribute}public sealed record ${cleanName}(${paramList}) : ${interfaces}${recordBody}`;
  }

  // 2. Handler Implementation
  const handlerResultType = isVoidResult ? "Result" : `Result<${returnType}>`;
  const successExpr = isVoidResult ? "Result.Success()" : `Result.Success(default(${returnType})!)`;

  const handlerContent = `using System;
using System.Threading;
using System.Threading.Tasks;
using AstraFlow.Mediator;
using Core.Application.Common;
using Microsoft.Extensions.Logging;

namespace ${ns};

/// <summary>
/// Handler for <see cref="${cleanName}"/>.
/// </summary>
public sealed class ${cleanName}Handler : IRequestHandler<${cleanName}, ${handlerResultType}>
{
    private readonly ILogger<${cleanName}Handler> _logger;

    /// <summary>
    /// Initializes a new instance of the <see cref="${cleanName}Handler"/> class.
    /// </summary>
    public ${cleanName}Handler(ILogger<${cleanName}Handler> logger)
    {
        _logger = logger;
    }

    /// <summary>
    /// Executes the <see cref="${cleanName}"/> request and returns a typed <see cref="Result"/>.
    /// </summary>
    public async Task<${handlerResultType}> Handle(${cleanName} request, CancellationToken cancellationToken)
    {
        _logger.LogInformation("Executing ${cleanName} for module ${module}");

        // TODO: Implement domain operation
        await Task.CompletedTask;

        return ${successExpr};
    }
}
`;

  // 3. Validator Implementation (for Commands)
  let validatorContent = "";
  if (validatorFile) {
    const propertyRules = props
      .filter((p) => !p.type.endsWith("?") && p.name !== "IdempotencyKey")
      .map((p) => `        RuleFor(x => x.${p.name})\n            .NotEmpty().WithMessage("${p.name} is required.");`);

    if (isIdempotent) {
      propertyRules.push(
        `        When(x => !string.IsNullOrEmpty(x.IdempotencyKey), () =>\n        {\n            RuleFor(x => x.IdempotencyKey)\n                .MaximumLength(IdempotencyConstants.MaxKeyLength);\n        });`
      );
    }

    const rules = propertyRules.join("\n\n");

    validatorContent = `using System;
using Core.Application.Idempotency;
using FluentValidation;

namespace ${ns};

/// <summary>
/// Validator for <see cref="${cleanName}"/>.
/// </summary>
public sealed class ${cleanName}Validator : AbstractValidator<${cleanName}>
{
    /// <summary>
    /// Initializes validation rules for <see cref="${cleanName}"/>.
    /// </summary>
    public ${cleanName}Validator()
    {
${rules || "        // Add validation rules here"}
    }
}
`;
  }

  if (opts.dryRun) {
    print.dryRunBanner();
    print.fileAction("CREATE", requestFile);
    print.fileAction("CREATE", handlerFile);
    if (validatorFile) print.fileAction("CREATE", validatorFile);
    return {
      commandFile: requestFile,
      handlerFile,
      validatorFile,
      requestContent,
      handlerContent,
      validatorContent: validatorContent || undefined,
    };
  }

  ensureDir(requestFile);
  emitFile(requestFile, requestContent, "utf-8");
  print.fileAction("CREATE", requestFile);

  ensureDir(handlerFile);
  emitFile(handlerFile, handlerContent, "utf-8");
  print.fileAction("CREATE", handlerFile);

  if (validatorFile && validatorContent) {
    ensureDir(validatorFile);
    emitFile(validatorFile, validatorContent, "utf-8");
    print.fileAction("CREATE", validatorFile);
  }

  print.success(`Generated ${typeLabel} ${cleanName} in ${module}.Application`);
  return {
    commandFile: requestFile,
    handlerFile,
    validatorFile,
    requestContent,
    handlerContent,
    validatorContent: validatorContent || undefined,
  };
}
