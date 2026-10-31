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

  const paramList = props.map((p) => `${p.type} ${p.name}`).join(", ");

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
    requestContent = `using System;
using System.Collections.Generic;
using AstraFlow.Mediator;
using Core.Application.Abstractions;
using Core.Application.Common;

namespace ${ns};

/// <summary>
/// ${cleanName} query.
/// </summary>
public sealed record ${cleanName}(${paramList}) : IQuery<Result<${returnType}>>;
`;
  } else {
    const baseInterface = isVoidResult ? "ICommand" : `ICommand<${returnType}>`;
    const interfaces = needsCacheInvalidation ? `${baseInterface}, IInvalidatesCache` : baseInterface;
    const recordBody = needsCacheInvalidation
      ? `\n{\n    /// <summary>\n    /// Cache key prefixes invalidated when <see cref="${cleanName}"/> succeeds.\n    /// </summary>\n    public string[] CachePrefixesToInvalidate => ["${module.toLowerCase()}:"];\n}\n`
      : ";\n";

    requestContent = `using System;
using System.Collections.Generic;
using AstraFlow.Mediator;
using Core.Application.Abstractions;
using Core.Application.Common;

namespace ${ns};

/// <summary>
/// ${cleanName} command.
/// </summary>
public sealed record ${cleanName}(${paramList}) : ${interfaces}${recordBody}`;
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
    const rules = props
      .filter((p) => !p.type.endsWith("?"))
      .map((p) => `        RuleFor(x => x.${p.name})\n            .NotEmpty().WithMessage("${p.name} is required.");`)
      .join("\n\n");

    validatorContent = `using System;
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

