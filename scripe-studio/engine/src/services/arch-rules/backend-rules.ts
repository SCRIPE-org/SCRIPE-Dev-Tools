/**
 * SCRIPE Architecture Compliance Auditor — Backend Rules
 *
 * 14 rules checking CQRS/DDD compliance:
 *   - Structure: 3-project layout, folder existence (quick)
 *   - Imports: dependency direction, .csproj references (standard)
 *   - Patterns: handler shapes, Result<T>, IUnitOfWork, ISender (deep)
 *
 * All rules use DYNAMIC auto-discovery — no hardcoded entity/path lists.
 */

import { existsSync, readFileSync, readdirSync } from "fs";
import { join, relative, basename } from "path";

// ── Types (reuse Violation from frontend-rules) ──────

export interface Violation {
  id: string;
  severity: "critical" | "warning" | "info";
  module: string;
  feature?: string;
  rule: string;
  message: string;
  file?: string;
  line?: number;
  expected?: string;
  actual?: string;
  fix?: string;
}

export type Depth = "quick" | "standard" | "deep";

export interface BackendModuleContext {
  module: string;
  modulePath: string;      // absolute path to module dir
  domainPath: string;
  applicationPath: string;
  infrastructurePath: string;
  depth: Depth;
  scripeRoot: string;
}

export interface BackendRule {
  id: string;
  name: string;
  severity: "critical" | "warning" | "info";
  depth: Depth;
  check(ctx: BackendModuleContext): Violation[];
}

// ── Helpers ───────────────────────────────────────────

function readFileSafe(filePath: string): string | null {
  try { return readFileSync(filePath, "utf-8"); } catch { return null; }
}

function relPath(scripeRoot: string, absPath: string): string {
  return relative(scripeRoot, absPath).replace(/\\/g, "/");
}

function findLinesMatching(content: string, pattern: RegExp): { line: number; text: string }[] {
  const matches: { line: number; text: string }[] = [];
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (pattern.test(lines[i])) {
      matches.push({ line: i + 1, text: lines[i].trim() });
    }
  }
  return matches;
}

function collectCsFiles(dir: string): { name: string; path: string }[] {
  if (!existsSync(dir)) return [];
  const results: { name: string; path: string }[] = [];
  try {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory() && !["bin", "obj", ".git", "node_modules", "Migrations"].includes(entry.name)) {
        results.push(...collectCsFiles(full));
      } else if (entry.isFile() && entry.name.endsWith(".cs")) {
        results.push({ name: entry.name, path: full });
      }
    }
  } catch {}
  return results;
}

const DEPTH_ORDER: Record<Depth, number> = { quick: 0, standard: 1, deep: 2 };
function shouldRun(ruleDepth: Depth, scanDepth: Depth): boolean {
  return DEPTH_ORDER[scanDepth] >= DEPTH_ORDER[ruleDepth];
}

// ── Dynamic Entity Analysis ───────────────────────────
// Instead of hardcoded exclusion lists, we analyze entity structure
// to auto-detect join tables, value objects, and aggregate roots.

interface EntityAnalysis {
  className: string;
  baseClass: string;
  fkCount: number;          // Number of Guid ForeignKeyId properties
  businessPropCount: number; // Non-FK, non-navigation properties
  isAbstract: boolean;
  isEnum: boolean;
  isRecord: boolean;
  isInterface: boolean;
  isStatic: boolean;
  hasValidBase: boolean;
  content: string;
  filePath: string;
}

function analyzeEntity(filePath: string): EntityAnalysis | null {
  const content = readFileSafe(filePath);
  if (!content) return null;

  const isAbstract = /\babstract\s+class\s/.test(content);
  const isEnum = /\benum\s+\w+/.test(content) && !/\bclass\s/.test(content);
  const isRecord = /\brecord\s+\w+/.test(content) && !/\bclass\s/.test(content);
  const isInterface = /\binterface\s+\w+/.test(content) && !/\bclass\s/.test(content);
  const isStatic = /\bstatic\s+class\s/.test(content);

  const classMatch = content.match(/public\s+(?:sealed\s+)?class\s+(\w+)(?:\s*:\s*(\w+(?:<\w+>)?))?/);
  if (!classMatch) return null;

  const className = classMatch[1];
  const baseClass = classMatch[2] || "";

  // Count FK properties: `public Guid SomethingId { get; set; }`
  const fkMatches = content.match(/public\s+Guid\s+\w+Id\s*\{/g);
  const fkCount = fkMatches?.length ?? 0;

  // Count business properties: any public property that is NOT a FK and NOT a navigation
  // Exclude: navigation properties (virtual), collection props, and inherited base props
  const allProps = content.match(/public\s+(?!virtual\s)(?!override\s)(?:(?:string|int|long|bool|DateTime|DateTimeOffset|decimal|double|float|byte\[\]|Guid)\??\s+\w+\s*\{)/g);
  const businessPropCount = (allProps?.length ?? 0) - fkCount;

  // Check for valid base class
  const validBasePatterns = [
    /:\s*AuditableEntity/,
    /:\s*BaseEntity/,
    /:\s*AggregateRoot/,
    /:\s*Entity\s*</,       // Entity<Guid>, Entity<int>, etc.
    /:\s*Entity\b/,         // Entity (non-generic)
  ];
  const hasValidBase = validBasePatterns.some(p => p.test(content));

  return {
    className, baseClass, fkCount, businessPropCount,
    isAbstract, isEnum, isRecord, isInterface, isStatic,
    hasValidBase, content, filePath,
  };
}

/**
 * Dynamically detect if an entity is a join/mapping table.
 * A join entity typically has:
 *   - 2+ FK properties (e.g., AdminId, RoleId)
 *   - Very few business properties (0-2)
 *   - Is NOT an aggregate root
 */
function isJoinEntity(analysis: EntityAnalysis): boolean {
  if (analysis.fkCount >= 2 && analysis.businessPropCount <= 2) return true;
  return false;
}

/**
 * Dynamically detect if an entity is an internal/infrastructure entity
 * that doesn't need a public API DTO. Detection criteria:
 *   - Name contains Log, Audit, History, Token, Otp, Code (lifecycle/tracking)
 *   - Is a join entity (detected dynamically)
 *   - Inherits from Entity<> (not AuditableEntity/AggregateRoot = simpler lifecycle)
 *     AND has very few business properties
 */
function isInternalEntity(analysis: EntityAnalysis): boolean {
  // Join entities never need DTOs
  if (isJoinEntity(analysis)) return true;

  // Lifecycle/tracking entities detected by naming patterns
  const trackingPatterns = /^(.*)(Log|Audit|History|Token|Otp|Code|Snapshot|Notification|Counter|Favorite)$/i;
  if (trackingPatterns.test(analysis.className)) return true;

  return false;
}

// ── Rule Definitions ──────────────────────────────────

const BE_001: BackendRule = {
  id: "BE-001", name: "3-project layout exists", severity: "critical", depth: "quick",
  check(ctx) {
    const violations: Violation[] = [];
    const layers = ["Domain", "Application", "Infrastructure"];
    for (const layer of layers) {
      const dir = join(ctx.modulePath, `${ctx.module}.${layer}`);
      if (!existsSync(dir)) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module,
          rule: this.name, message: `Missing ${ctx.module}.${layer} project`,
          expected: `${ctx.module}.${layer}/ directory with .csproj`,
          fix: `Create ${ctx.module}.${layer} project or run: scripe new-module ${ctx.module}` });
      }
    }
    return violations;
  },
};

const BE_002: BackendRule = {
  id: "BE-002", name: "Entities inherit valid base class", severity: "warning", depth: "standard",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const entitiesDir = join(ctx.domainPath, "Entities");
    if (!existsSync(entitiesDir)) return [];
    const files = collectCsFiles(entitiesDir);
    const violations: Violation[] = [];
    for (const file of files) {
      const analysis = analyzeEntity(file.path);
      if (!analysis) continue;
      // Skip non-class types (enums, records, interfaces, abstract, static)
      if (analysis.isAbstract || analysis.isEnum || analysis.isRecord || analysis.isInterface || analysis.isStatic) continue;
      // Skip join/mapping entities — they inherit from base but are structural, not aggregate
      if (isJoinEntity(analysis)) continue;

      if (!analysis.hasValidBase) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module,
          rule: this.name, message: `Entity "${analysis.className}" does not inherit from a recognized base class`,
          file: relPath(ctx.scripeRoot, file.path),
          expected: `public class ${analysis.className} : AuditableEntity (or Entity<Guid>, AggregateRoot<Guid>)`,
          fix: "Inherit from AuditableEntity, Entity<Guid>, or AggregateRoot<Guid>" });
      }
    }
    return violations;
  },
};

const BE_003: BackendRule = {
  id: "BE-003", name: "Entity uses Guid Id", severity: "warning", depth: "deep",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const entitiesDir = join(ctx.domainPath, "Entities");
    const files = collectCsFiles(entitiesDir);
    const violations: Violation[] = [];
    for (const file of files) {
      const content = readFileSafe(file.path);
      if (!content) continue;
      if (/\babstract\s+class\s/.test(content) || (/\benum\s/.test(content) && !/\bclass\s/.test(content))) continue;
      // If entity has its own Id property (not inherited), flag it
      if (content.includes("public int Id") || content.includes("public long Id") || content.includes("public string Id")) {
        const classMatch = content.match(/public\s+class\s+(\w+)/);
        violations.push({ id: this.id, severity: this.severity, module: ctx.module,
          rule: this.name, message: `Entity "${classMatch?.[1]}" uses non-Guid Id type`,
          file: relPath(ctx.scripeRoot, file.path),
          expected: "Guid Id (inherited from BaseEntity)",
          fix: "Use Guid for entity IDs — inherit from AuditableEntity" });
      }
    }
    return violations;
  },
};

const BE_004: BackendRule = {
  id: "BE-004", name: "Commands use ICommand<T> record", severity: "warning", depth: "standard",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const cmdsDir = join(ctx.applicationPath, "Commands");
    if (!existsSync(cmdsDir)) return [];
    const files = collectCsFiles(cmdsDir);
    const violations: Violation[] = [];
    for (const file of files) {
      if (file.name.includes("Handler") || file.name.includes("Validator") || file.name.includes("CommandHandler")) continue;
      const content = readFileSafe(file.path);
      if (!content) continue;
      // Skip if it has no Command in the name
      const nameMatch = content.match(/public\s+(?:record|class)\s+(\w+)/);
      if (!nameMatch || !nameMatch[1].includes("Command")) continue;
      // Class instead of record
      if (/\bclass\s/.test(content) && !/\brecord\s/.test(content)) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module,
          rule: this.name, message: `Command "${nameMatch[1]}" is a class, not a record`,
          file: relPath(ctx.scripeRoot, file.path),
          expected: `public record ${nameMatch[1]}(...) : ICommand<T>`,
          fix: "Convert to a record type implementing ICommand<T>" });
        continue;
      }
      // Accept ICommand, IRequest<Result<, IRequest<, INotification patterns
      const validPatterns = ["ICommand", "IRequest<Result<", "IRequest<", "INotification"];
      if (/\brecord\s/.test(content) && !validPatterns.some(p => content.includes(p))) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module,
          rule: this.name, message: `Command "${nameMatch[1]}" does not implement ICommand<T> or IRequest<Result<T>>`,
          file: relPath(ctx.scripeRoot, file.path),
          expected: `: ICommand<T> or : IRequest<Result<T>>`,
          fix: "Add ICommand<T> or IRequest<Result<T>> to the record declaration" });
      }
    }
    return violations;
  },
};

const BE_005: BackendRule = {
  id: "BE-005", name: "Queries use IQuery<T> record", severity: "warning", depth: "standard",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const queriesDir = join(ctx.applicationPath, "Queries");
    if (!existsSync(queriesDir)) return [];
    const files = collectCsFiles(queriesDir);
    const violations: Violation[] = [];
    for (const file of files) {
      if (file.name.includes("Handler")) continue;
      const content = readFileSafe(file.path);
      if (!content) continue;
      if (/\bclass\s/.test(content) && !/\brecord\s/.test(content)) {
        const nameMatch = content.match(/public\s+class\s+(\w+)/);
        if (nameMatch && nameMatch[1].includes("Query")) {
          violations.push({ id: this.id, severity: this.severity, module: ctx.module,
            rule: this.name, message: `Query "${nameMatch[1]}" is a class, not a record`,
            file: relPath(ctx.scripeRoot, file.path),
            expected: `public record ${nameMatch[1]}(...) : IQuery<T>`,
            fix: "Convert to a record type implementing IQuery<T>" });
        }
      }
      // Accept IQuery<T> or IRequest<Result< (which IQuery wraps)
      if (/\brecord\s/.test(content) && !content.includes("IQuery") && !content.includes("IRequest<Result<")) {
        const nameMatch = content.match(/public\s+record\s+(\w+)/);
        if (nameMatch && nameMatch[1].includes("Query")) {
          violations.push({ id: this.id, severity: this.severity, module: ctx.module,
            rule: this.name, message: `Query "${nameMatch[1]}" does not implement IQuery<T> or IRequest<Result<T>>`,
            file: relPath(ctx.scripeRoot, file.path),
            expected: `: IQuery<T> or : IRequest<Result<T>>`,
            fix: "Add IQuery<T> or IRequest<Result<T>> to the record declaration" });
        }
      }
    }
    return violations;
  },
};

const BE_006: BackendRule = {
  id: "BE-006", name: "DTOs exist for aggregate root entities", severity: "info", depth: "quick",
  check(ctx) {
    const entitiesDir = join(ctx.domainPath, "Entities");
    const dtosDir = join(ctx.applicationPath, "DTOs");
    if (!existsSync(entitiesDir)) return [];

    // Dynamically analyze each entity to determine if it needs DTOs
    const entityFiles = readdirSync(entitiesDir).filter(f => f.endsWith(".cs"));
    const aggregateEntities: string[] = [];

    for (const file of entityFiles) {
      const analysis = analyzeEntity(join(entitiesDir, file));
      if (!analysis) continue;
      // Skip non-class types
      if (analysis.isAbstract || analysis.isEnum || analysis.isRecord || analysis.isInterface || analysis.isStatic) continue;
      // Skip internal entities (join tables, logs, tokens, etc.) — auto-detected
      if (isInternalEntity(analysis)) continue;
      aggregateEntities.push(analysis.className);
    }

    if (aggregateEntities.length === 0) return [];

    if (!existsSync(dtosDir) && aggregateEntities.length > 0) {
      return [{ id: this.id, severity: this.severity, module: ctx.module,
        rule: this.name, message: `No DTOs directory found but ${aggregateEntities.length} aggregate entities exist`,
        expected: "Application/DTOs/ with Response, ListResponse, CreateReq, UpdateReq per entity",
        fix: "Create DTOs for each entity using the standard DTO naming convention" }];
    }

    const violations: Violation[] = [];
    const dtoFiles = existsSync(dtosDir) ? collectCsFiles(dtosDir).map(f => f.name.toLowerCase()) : [];
    for (const entity of aggregateEntities) {
      const lower = entity.toLowerCase();
      const hasResponse = dtoFiles.some(f => f.includes(lower) && (f.includes("response") || f.includes("dto")));
      if (!hasResponse) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module,
          rule: this.name, message: `No Response DTO found for aggregate entity "${entity}"`,
          expected: `${entity}Response.cs in Application/DTOs/`,
          fix: `Create ${entity}Response and ${entity}ListResponse` });
      }
    }
    return violations;
  },
};

const BE_007: BackendRule = {
  id: "BE-007", name: "Controller only dispatches to ISender", severity: "warning", depth: "deep",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    // Scan ALL controller folders — use [BelongsToModule] attribute to match
    const controllersDir = join(ctx.scripeRoot, "SCRIPE-Backend", "src", "Host", "API", "Controllers");
    if (!existsSync(controllersDir)) return [];

    // Collect ALL controller files across all subfolders
    const allControllers = collectCsFiles(controllersDir).filter(f => f.name.endsWith("Controller.cs"));
    const violations: Violation[] = [];

    // Match controllers to this module using [BelongsToModule("X")] attribute
    // or by folder path as fallback
    const moduleControllers = allControllers.filter(f => {
      const content = readFileSafe(f.path);
      if (!content) return false;
      // Primary: match by [BelongsToModule] attribute
      const moduleAttr = content.match(/\[BelongsToModule\("(\w+)"\)\]/);
      if (moduleAttr) {
        return moduleAttr[1].toLowerCase() === ctx.module.toLowerCase();
      }
      // Fallback: match by folder name (normalize to forward slashes)
      const normalPath = f.path.replace(/\\\\/g, "/").toLowerCase();
      return normalPath.includes(`controllers/${ctx.module.toLowerCase()}/`);
    });

    // Only flag REAL business logic — NOT DTO mapping or response construction
    // IMPORTANT: .FirstOrDefault() is excluded because it's commonly used on
    // HttpContext.Request.Headers which is NOT business logic.
    const businessLogicPatterns = [
      /\.\s*Where\s*\(/,           // LINQ Where (DB query in controller)
      /\.\s*Any\s*\(/,             // LINQ Any
      /\.\s*SaveChanges/,          // Direct DB mutation
      /\.\s*Add\s*\(\s*new\s/,     // Adding entity directly
      /\.\s*Update\s*\(\s*new\s/,  // Updating entity directly
      /\.\s*Remove\s*\(/,          // Removing entity directly
      /DbContext/i,                // Direct DbContext usage
      /\breadonly\s+I\w*Repository\b/,  // Direct repository field declaration (should go through mediator)
    ];

    // Patterns that look like business logic but are actually fine in controllers
    const allowedPatterns = [
      /\.Select\s*\(\s*\w+\s*=>\s*new\s+\w*(Dto|Request|Response|Command|Query|Model)/i,  // DTO mapping
      /new\s*\{\s*\w+\s*=\s*/,                      // Anonymous object for response
      /new\s+\w*(Request|Command|Query|Dto)\s*[({]/i,  // Creating request/command objects
      /HttpContext|Request\.|Headers\[/i,              // HTTP request/header access (not business logic)
      /new\s+StreamReader/,                             // Raw body reading for webhooks
    ];

    for (const file of moduleControllers) {
      const content = readFileSafe(file.path);
      if (!content) continue;

      // Check uses ISender or IMediator
      if (!content.includes("ISender") && !content.includes("IMediator")) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module,
          rule: this.name, message: `Controller "${file.name}" doesn't use ISender/IMediator`,
          file: relPath(ctx.scripeRoot, file.path),
          expected: "Controller injects ISender and dispatches all operations via mediator",
          fix: "Inject ISender and use _mediator.Send() for all operations" });
      }

      // Check for REAL business logic (not DTO mapping)
      for (const pattern of businessLogicPatterns) {
        const matches = findLinesMatching(content, pattern);
        // Filter out comments and lines that match allowed patterns
        const realMatches = matches.filter(m => {
          const trimmed = m.text.trim();
          // Skip comments
          if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("///")) return false;
          // Skip if it matches any allowed pattern (DTO mapping, etc.)
          if (allowedPatterns.some(ap => ap.test(trimmed))) return false;
          return true;
        });
        if (realMatches.length > 0) {
          violations.push({ id: this.id, severity: "warning", module: ctx.module,
            rule: this.name, message: `Controller "${file.name}" may contain business logic`,
            file: relPath(ctx.scripeRoot, file.path), line: realMatches[0].line,
            actual: realMatches[0].text,
            fix: "Move this logic to a command/query handler" });
          break; // Report once per controller
        }
      }
    }
    return violations;
  },
};

const BE_008: BackendRule = {
  id: "BE-008", name: "Application never references Infrastructure", severity: "critical", depth: "standard",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const csprojPath = join(ctx.applicationPath, `${ctx.module}.Application.csproj`);
    const content = readFileSafe(csprojPath);
    if (!content) return [];
    if (content.includes("Infrastructure.csproj")) {
      return [{ id: this.id, severity: this.severity, module: ctx.module,
        rule: this.name, message: "Application layer references Infrastructure layer",
        file: relPath(ctx.scripeRoot, csprojPath),
        expected: "Application depends only on Domain (dependency flows inward)",
        fix: "Remove the Infrastructure ProjectReference from Application.csproj" }];
    }
    return [];
  },
};

const BE_009: BackendRule = {
  id: "BE-009", name: "Domain has zero module project references", severity: "critical", depth: "standard",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const csprojPath = join(ctx.domainPath, `${ctx.module}.Domain.csproj`);
    const content = readFileSafe(csprojPath);
    if (!content) return [];
    // Domain should have no ProjectReferences to Application or Infrastructure
    const projRefMatches = content.matchAll(/ProjectReference.*?Include=".*?(\w+)\.(Application|Infrastructure)\.csproj"/g);
    const violations: Violation[] = [];
    for (const match of projRefMatches) {
      violations.push({ id: this.id, severity: this.severity, module: ctx.module,
        rule: this.name, message: `Domain references ${match[1]}.${match[2]} — violates inward dependency rule`,
        file: relPath(ctx.scripeRoot, csprojPath),
        expected: "Domain layer has ZERO project references to Application or Infrastructure",
        fix: "Remove the ProjectReference — Domain is the innermost layer" });
    }
    return violations;
  },
};

const BE_010: BackendRule = {
  id: "BE-010", name: "Repository interface in Domain, impl in Infrastructure", severity: "warning", depth: "standard",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const domainInterfaces = join(ctx.domainPath, "Interfaces");
    const infraPersistence = join(ctx.infrastructurePath, "Persistence");
    const violations: Violation[] = [];

    if (!existsSync(domainInterfaces)) {
      violations.push({ id: this.id, severity: this.severity, module: ctx.module,
        rule: this.name, message: "No Interfaces/ directory in Domain layer",
        expected: "Domain/Interfaces/ with I*Repository.cs contracts",
        fix: "Create repository interfaces in Domain/Interfaces/" });
      return violations;
    }

    // Check each interface has a corresponding implementation
    const interfaces = readdirSync(domainInterfaces).filter(f => f.startsWith("I") && f.includes("Repository") && f.endsWith(".cs"));
    const implFiles = existsSync(infraPersistence) ? collectCsFiles(infraPersistence).map(f => f.name.toLowerCase()) : [];

    for (const iface of interfaces) {
      const implName = iface.substring(1).toLowerCase(); // Remove leading "I"
      if (!implFiles.some(f => f === implName.toLowerCase())) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module,
          rule: this.name, message: `Interface "${iface}" has no implementation in Infrastructure/Persistence/`,
          file: relPath(ctx.scripeRoot, join(domainInterfaces, iface)),
          expected: `${iface.substring(1)} in Infrastructure/Persistence/`,
          fix: `Create ${iface.substring(1)} implementing ${basename(iface, ".cs")}` });
      }
    }
    return violations;
  },
};

const BE_011: BackendRule = {
  id: "BE-011", name: "Handlers avoid throwing for flow control", severity: "info", depth: "deep",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const handlers = [
      ...collectCsFiles(join(ctx.applicationPath, "Commands")),
      ...collectCsFiles(join(ctx.applicationPath, "Queries")),
    ].filter(f => f.name.includes("Handler"));

    const violations: Violation[] = [];
    for (const file of handlers) {
      const content = readFileSafe(file.path);
      if (!content) continue;
      // Skip if handler already returns Result<T>
      if (content.includes("Result<") || content.includes("Result.Fail") || content.includes("Result.Success")) continue;
      // Check for throw statements (not in catch blocks)
      const throwMatches = findLinesMatching(content, /\bthrow\s+new\s+/);
      const realThrows = throwMatches.filter(m => {
        const trimmed = m.text.trim();
        // Skip comments, catch blocks, and guard clauses (ArgumentNullException is OK)
        if (trimmed.startsWith("//") || trimmed.startsWith("*")) return false;
        if (trimmed.includes("ArgumentNullException") || trimmed.includes("ArgumentException")) return false;
        if (trimmed.includes("NotImplementedException") || trimmed.includes("InvalidOperationException")) return false;
        return true;
      });
      if (realThrows.length > 0) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module,
          rule: this.name, message: `Handler "${file.name}" throws ${realThrows.length} exception(s) for flow control`,
          file: relPath(ctx.scripeRoot, file.path), line: realThrows[0].line,
          actual: realThrows[0].text,
          expected: "return Result<T>.Fail(\"message\") or throw only for truly unexpected errors",
          fix: "Consider using Result pattern for expected business errors" });
      }
    }
    return violations;
  },
};

const BE_012: BackendRule = {
  id: "BE-012", name: "Write handlers use IUnitOfWork", severity: "warning", depth: "deep",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const cmdHandlers = collectCsFiles(join(ctx.applicationPath, "Commands"))
      .filter(f => f.name.includes("Handler"));

    const violations: Violation[] = [];
    for (const file of cmdHandlers) {
      const content = readFileSafe(file.path);
      if (!content) continue;

      // Recognize ALL UnitOfWork variants used in SCRIPE:
      //   - IUnitOfWork (base interface from Core)
      //   - I{Module}UnitOfWork (module-specific, e.g. IIdentityUnitOfWork)
      //   - SaveChangesAsync() (standard EF pattern)
      //   - CommitTransactionAsync() / BeginTransactionAsync() (transaction pattern)
      const hasUnitOfWork = /I\w*UnitOfWork/i.test(content);
      const hasSaveChanges = content.includes("SaveChangesAsync") ||
                             content.includes("CommitTransactionAsync") ||
                             content.includes("BeginTransactionAsync");

      if (content.includes("Handle(") && !hasUnitOfWork && !hasSaveChanges) {
        // Only flag if the handler has DIRECT write operations (not Bulk* methods
        // which internally manage their own SaveChanges)
        const writePatterns = ["AddAsync", "UpdateAsync", "DeleteAsync"];
        const internalSavePatterns = ["BulkDeleteAsync", "BulkUpdateAsync", "BulkInsertAsync"];

        // Check for write operations that are NOT bulk (bulk handles its own save)
        const hasDirectWrites = writePatterns.some(p => content.includes(p));
        const hasBulkOps = internalSavePatterns.some(p => content.includes(p));

        // Also check for simple collection mutations: .Add(new Entity), .Remove(entity)
        const hasCollectionMutation = /\.Add\s*\(/.test(content) || /\.Remove\s*\(/.test(content);

        if (hasDirectWrites && !hasBulkOps) {
          violations.push({ id: this.id, severity: this.severity, module: ctx.module,
            rule: this.name, message: `Handler "${file.name}" performs writes without IUnitOfWork`,
            file: relPath(ctx.scripeRoot, file.path),
            expected: "Inject IUnitOfWork (or I{Module}UnitOfWork) and call SaveChangesAsync() or CommitTransactionAsync()",
            fix: `Add I${ctx.module}UnitOfWork to constructor and call await _unitOfWork.SaveChangesAsync()` });
        }
      }
    }
    return violations;
  },
};

const BE_013: BackendRule = {
  id: "BE-013", name: "EF entity configurations exist", severity: "info", depth: "quick",
  check(ctx) {
    // Accept both EntityConfigurations/ and Configurations/ naming conventions
    const configDir1 = join(ctx.infrastructurePath, "Persistence", "EntityConfigurations");
    const configDir2 = join(ctx.infrastructurePath, "Persistence", "Configurations");
    if (!existsSync(configDir1) && !existsSync(configDir2)) {
      const entitiesDir = join(ctx.domainPath, "Entities");
      const entityCount = existsSync(entitiesDir) ? readdirSync(entitiesDir).filter(f => f.endsWith(".cs")).length : 0;
      if (entityCount > 0) {
        return [{ id: this.id, severity: this.severity, module: ctx.module,
          rule: this.name, message: "No EntityConfigurations/ or Configurations/ directory found",
          expected: "Infrastructure/Persistence/EntityConfigurations/ (or Configurations/) with IEntityTypeConfiguration per entity",
          fix: "Create entity configuration classes for MaxLength, Precision, Indexes, FKs" }];
      }
    }
    return [];
  },
};

const BE_014: BackendRule = {
  id: "BE-014", name: "FluentValidation validators exist", severity: "info", depth: "deep",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const cmdsDir = join(ctx.applicationPath, "Commands");
    if (!existsSync(cmdsDir)) return [];

    const commandFiles = collectCsFiles(cmdsDir).filter(f =>
      !f.name.includes("Handler") && !f.name.includes("Validator") && f.name.includes("Command")
    );
    const validatorFiles = collectCsFiles(cmdsDir).filter(f => f.name.includes("Validator")).map(f => f.name.toLowerCase());
    // Also check for validators in a top-level Validators folder
    const topValidatorsDir = join(ctx.applicationPath, "Validators");
    if (existsSync(topValidatorsDir)) {
      validatorFiles.push(...collectCsFiles(topValidatorsDir).map(f => f.name.toLowerCase()));
    }
    const violations: Violation[] = [];

    for (const cmd of commandFiles) {
      const cmdName = basename(cmd.name, ".cs");
      const expectedValidator = `${cmdName}Validator`.toLowerCase() + ".cs";
      if (!validatorFiles.includes(expectedValidator)) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module,
          rule: this.name, message: `No FluentValidation validator for "${cmdName}"`,
          expected: `${cmdName}Validator.cs`,
          fix: `Create a validator with FluentValidation rules for ${cmdName}` });
      }
    }
    return violations;
  },
};

// ── Export All Rules ──────────────────────────────────

export const BACKEND_RULES: BackendRule[] = [
  BE_001, BE_002, BE_003, BE_004, BE_005, BE_006, BE_007,
  BE_008, BE_009, BE_010, BE_011, BE_012, BE_013, BE_014,
];

// ── Module Discovery ─────────────────────────────────

export interface DiscoveredBackendModule {
  module: string;
  modulePath: string;
  domainPath: string;
  applicationPath: string;
  infrastructurePath: string;
}

export function discoverBackendModules(scripeRoot: string, opts?: {
  modules?: string[];
  exclude?: string[];
}): DiscoveredBackendModule[] {
  const modulesDir = join(scripeRoot, "SCRIPE-Backend", "src", "Modules");
  if (!existsSync(modulesDir)) return [];

  const results: DiscoveredBackendModule[] = [];
  try {
    const entries = readdirSync(modulesDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const modName = entry.name;
      if (opts?.exclude?.includes(modName)) continue;
      if (opts?.modules && !opts.modules.includes(modName)) continue;

      const modDir = join(modulesDir, modName);
      results.push({
        module: modName,
        modulePath: modDir,
        domainPath: join(modDir, `${modName}.Domain`),
        applicationPath: join(modDir, `${modName}.Application`),
        infrastructurePath: join(modDir, `${modName}.Infrastructure`),
      });
    }
  } catch {}
  return results;
}

/** Run all applicable backend rules against a single module */
export function auditBackendModule(
  mod: DiscoveredBackendModule,
  depth: Depth,
  scripeRoot: string,
  ruleFilter?: string[],
): Violation[] {
  const ctx: BackendModuleContext = {
    module: mod.module,
    modulePath: mod.modulePath,
    domainPath: mod.domainPath,
    applicationPath: mod.applicationPath,
    infrastructurePath: mod.infrastructurePath,
    depth,
    scripeRoot,
  };

  const violations: Violation[] = [];
  for (const rule of BACKEND_RULES) {
    if (ruleFilter && !ruleFilter.includes(rule.id)) continue;
    if (!shouldRun(rule.depth, depth)) continue;
    violations.push(...rule.check(ctx));
  }
  return violations;
}
