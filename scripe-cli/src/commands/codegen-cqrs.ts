/**
 * CQRS Command & Query Generator for SCRIPE
 * Generates AstraFlow ICommand/IQuery, Handler returning Result<T>, and FluentValidation validator.
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { emitFile } from "../utils/emit.js";
import { join } from "path";
import * as print from "../utils/printer.js";
import { ensureDir, parseSimpleProperties } from "./codegen-helpers.js";

export interface NewCqrsOptions {
  type?: string;          // "command" | "cmd" | "query"
  properties?: string;    // "CourtId:Guid,Notes:string?"
  returns?: string;       // Return type inside Result<T>, default Guid or specified DTO
  feature?: string;       // Feature sub-folder, defaults to derived name
  dryRun?: boolean;
}

export async function newCqrsCommand(
  module: string,
  name: string,
  opts: NewCqrsOptions = {}
): Promise<{ commandFile: string; handlerFile: string; validatorFile?: string }> {
  const config = loadConfig();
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
  const paramList = props.map((p) => `${p.type} ${p.name}`).join(", ");
  
  // Return type calculation
  let returnType = opts.returns?.trim();
  if (!returnType) {
    returnType = isQuery ? "object" : "Guid";
  }
  const isVoidResult = returnType.toLowerCase() === "void";
  const resultInterface = isVoidResult
    ? (isQuery ? "IQuery<Result>" : "ICommand<Result>")
    : (isQuery ? `IQuery<Result<${returnType}>>` : `ICommand<Result<${returnType}>>`);
  const handlerResultType = isVoidResult ? "Result" : `Result<${returnType}>`;

  const subDir = isQuery ? "Queries" : "Commands";
  const appDir = join(config.paths.backend.modulesDir, module, `${module}.Application`, subDir);

  const requestFile = join(appDir, `${cleanName}.cs`);
  const handlerFile = join(appDir, `${cleanName}Handler.cs`);
  const validatorFile = isQuery ? undefined : join(appDir, `${cleanName}Validator.cs`);

  // 1. Command / Query Definition
  const requestContent = `using AstraFlow.Mediator;
using Core.Domain.Results;

namespace ${module}.Application.${subDir};

/// <summary>
/// ${cleanName} CQRS ${typeLabel.toLowerCase()}.
/// </summary>
public sealed record ${cleanName}(${paramList}) : ${resultInterface};
`;

  // 2. Handler Implementation
  const handlerContent = `using AstraFlow.Mediator;
using Core.Domain.Results;
using Microsoft.Extensions.Logging;

namespace ${module}.Application.${subDir};

/// <summary>
/// Handler for <see cref="${cleanName}"/>.
/// Returns <see cref="${handlerResultType}"/>.
/// </summary>
public sealed class ${cleanName}Handler : I${typeLabel}Handler<${cleanName}, ${handlerResultType}>
{
    private readonly ILogger<${cleanName}Handler> _logger;

    public ${cleanName}Handler(ILogger<${cleanName}Handler> logger)
    {
        _logger = logger;
    }

    public async Task<${handlerResultType}> Handle(${cleanName} request, CancellationToken cancellationToken)
    {
        _logger.LogInformation("Executing ${cleanName} for module ${module}");

        // TODO: Implement domain operation
        await Task.CompletedTask;

        ${isVoidResult ? "return Result.Success();" : `return Result.Success(default(${returnType})!);`}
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

    validatorContent = `using FluentValidation;

namespace ${module}.Application.${subDir};

/// <summary>
/// Validator for <see cref="${cleanName}"/>.
/// </summary>
public sealed class ${cleanName}Validator : AbstractValidator<${cleanName}>
{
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
    return { commandFile: requestFile, handlerFile, validatorFile };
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

  print.done(`Generated ${typeLabel} ${cleanName} in ${module}.Application.${subDir}`);
  return { commandFile: requestFile, handlerFile, validatorFile };
}
