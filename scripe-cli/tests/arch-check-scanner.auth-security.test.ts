import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import {
  calculateScore,
  scanBackendModule,
  scanFrontendFeature,
} from "../src/commands/arch-check-scanner.js";

describe("arch-check-scanner: Auth Utility Removal & Identity Security Invariants (BE-037..BE-039)", () => {
  let tempRoot: string;

  beforeEach(() => {
    tempRoot = mkdtempSync(join(tmpdir(), "scripe-arch-auth-sec-"));
  });

  afterEach(() => {
    try {
      rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }
  });

  describe('Frontend UTILITY_CATEGORIES removal of "auth"', () => {
    it('enforces full 5-layer MVVM + DI rules on shared/auth features (no longer exempted as utility)', () => {
      const frontendRoot = join(tempRoot, "frontend");
      const modRoot = join(frontendRoot, "src", "modules", "shared", "auth");
      const srcPath = join(modRoot, "signin", "src");
      mkdirSync(join(srcPath, "data", "models"), { recursive: true });
      mkdirSync(join(srcPath, "presentation", "viewmodels"), { recursive: true });
      mkdirSync(join(srcPath, "presentation", "views"), { recursive: true });
      writeFileSync(join(modRoot, "index.ts"), "export {};\n", "utf-8");
      writeFileSync(join(srcPath, "data", "models", "AuthModel.ts"), "export interface AuthModel { ok: boolean; }\n", "utf-8");
      writeFileSync(
        join(srcPath, "presentation", "viewmodels", "useSignInViewModel.ts"),
        'import { useState } from "react";\nimport { getModuleApiService } from "@core/api-factory";\nexport function useSignInViewModel() { void getModuleApiService; return useState(false); }\n',
        "utf-8"
      );
      writeFileSync(
        join(srcPath, "presentation", "views", "SignInView.tsx"),
        "export function SignInView() { return null; }\n",
        "utf-8"
      );

      const violations = scanFrontendFeature(srcPath, "signin", "shared/auth", "deep", modRoot);
      const rules = violations.map((v) => v.rule);

      expect(rules).toContain("FE-001: Entity");
      expect(rules).toContain("FE-002: IService");
      expect(rules).toContain("FE-003: IRepository");
      expect(rules).toContain("FE-006: Service");
      expect(rules).toContain("FE-007: Repository");
      expect(rules).toContain("FE-011: VM→ApiService");
      expect(rules).toContain("FE-016: DI Container");
    });

    it('still treats "docs" without domain/entities as a utility category', () => {
      const frontendRoot = join(tempRoot, "frontend");
      const modRoot = join(frontendRoot, "src", "modules", "shared", "docs");
      const srcPath = join(modRoot, "src");
      mkdirSync(join(srcPath, "data", "models"), { recursive: true });
      writeFileSync(join(modRoot, "index.ts"), "export {};\n", "utf-8");

      const violations = scanFrontendFeature(srcPath, "docs", "shared/docs", "deep", modRoot);
      expect(violations.filter((v) => v.rule.startsWith("FE-001"))).toHaveLength(0);
      expect(violations.filter((v) => v.rule.startsWith("FE-016"))).toHaveLength(0);
    });
  });

  describe("Backend Identity Auth Security Invariants (BE-037, BE-038, BE-039)", () => {
    function setupIdentityFixture() {
      const backendRoot = join(tempRoot, "backend");
      const modulesDir = join(backendRoot, "src", "Modules");
      const identityRoot = join(modulesDir, "Identity");
      const domainEntities = join(identityRoot, "Identity.Domain", "Entities");
      const appCommands = join(identityRoot, "Identity.Application", "Commands");
      const appQueries = join(identityRoot, "Identity.Application", "Queries");
      const infraRepos = join(identityRoot, "Identity.Infrastructure", "Persistence", "Repositories");
      const authControllers = join(backendRoot, "src", "Host", "API", "Controllers", "Auth");
      const apiServices = join(backendRoot, "src", "Host", "API", "Services");

      for (const dir of [domainEntities, appCommands, appQueries, infraRepos, authControllers, apiServices]) {
        mkdirSync(dir, { recursive: true });
      }

      writeFileSync(
        join(domainEntities, "User.cs"),
        `namespace Identity.Domain.Entities;
public class User : AggregateRoot<Guid> {
    public Guid? TenantId { get; set; }
    public string Email { get; set; } = string.Empty;
    public bool IsDeleted { get; set; }
}
`,
        "utf-8"
      );

      writeFileSync(
        join(domainEntities, "OtpCode.cs"),
        `namespace Identity.Domain.Entities;
public class OtpCode : AuditableEntity<Guid> {
    public string Email { get; set; } = string.Empty;
}
`,
        "utf-8"
      );

      return { backendRoot, modulesDir, domainEntities, appCommands, appQueries, infraRepos, authControllers, apiServices };
    }

    it("checks renamed controller parameters and session payloads without ignoring internal ID exceptions", () => {
      const { modulesDir, authControllers } = setupIdentityFixture();
      writeFileSync(join(authControllers, "WorkspaceAuthController.cs"), `
public sealed class WorkspaceAuthController {
    public object Create(string operatorId, string correlationId) {
        Guid.TryParse(operatorId, out var actor);
        Guid.TryParse(correlationId, out var trace);
        return new OperatorTokenData("jwt", "refresh", DateTime.UtcNow.AddHours(1));
    }
}
`, "utf-8");
      const findings = scanBackendModule(modulesDir, "Identity", "deep", tempRoot)
        .filter((v) => v.file?.endsWith("WorkspaceAuthController.cs"));
      expect(findings.filter((v) => v.rule.startsWith("BE-037")).map((v) => v.line)).toEqual([4]);
      expect(findings.filter((v) => v.rule.startsWith("BE-038")).map((v) => v.line)).toEqual([6]);
    });

    it("BE-037: flags Auth/Session Guid.TryParse as critical, emits warning for legacy RBAC Role/UserGroup/Permission handlers, and permits internal claims", () => {
      const { modulesDir, appCommands, appQueries, authControllers } = setupIdentityFixture();
      const tenantQueries = join(appQueries, "Tenant");
      const roleCommands = join(appCommands, "Role");
      mkdirSync(tenantQueries, { recursive: true });
      mkdirSync(roleCommands, { recursive: true });

      writeFileSync(
        join(appCommands, "BadPasskeyCommandHandler.cs"),
        `namespace Identity.Application.Commands;
public sealed class BadPasskeyCommandHandler {
    public void Handle(BeginPasskeyCommand request) {
        if (Guid.TryParse(request.TenantId, out var parsed)) { }
    }
}
`,
        "utf-8"
      );

      writeFileSync(
        join(roleCommands, "BulkAllRolesCommandHandlers.cs"),
        `namespace Identity.Application.Commands.Role;
public sealed class BulkAllRolesCommandHandlers {
    public void Handle(BulkRolesCommand request) {
        if (Guid.TryParse(request.Filter.TenantId, out var tenantId)) { }
    }
}
`,
        "utf-8"
      );

      writeFileSync(
        join(tenantQueries, "GetTenantPermissionsQueryHandler.cs"),
        `namespace Identity.Application.Queries.Tenant;
public sealed class GetTenantPermissionsQueryHandler {
    public void Handle(GetTenantPermissionsQuery query) {
        if (Guid.TryParse(query.TenantId, out var tenantId)) { }
    }
}
`,
        "utf-8"
      );

      writeFileSync(
        join(authControllers, "ExternalAuthController.cs"),
        `namespace API.Controllers;
public sealed class ExternalAuthController {
    public void Callback(string tenantId) {
        if (Guid.TryParse(tenantId, out var parsedTenant)) { }
    }

    public void ClaimRead() {
        var userId = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (string.IsNullOrEmpty(userId) || !Guid.TryParse(userId, out var id)) { }
    }
}
`,
        "utf-8"
      );

      writeFileSync(
        join(appCommands, "GoodEncryptedCommandHandler.cs"),
        `namespace Identity.Application.Commands;
public sealed class GoodEncryptedCommandHandler {
    public Guid? Handle(BeginPasskeyCommand request) => _idEncryption.TryDecrypt(request.TenantId);
}
`,
        "utf-8"
      );

      const violations = scanBackendModule(modulesDir, "Identity", "deep", tempRoot);
      const be037 = violations.filter((v) => v.rule.startsWith("BE-037"));

      expect(be037).toHaveLength(4);
      const criticalFiles = be037.filter((v) => v.severity === "critical").map((v) => basename(v.file || "")).sort();
      const warningFiles = be037.filter((v) => v.severity === "warning").map((v) => basename(v.file || "")).sort();
      expect(criticalFiles).toEqual(["BadPasskeyCommandHandler.cs", "ExternalAuthController.cs"]);
      expect(warningFiles).toEqual(["BulkAllRolesCommandHandlers.cs", "GetTenantPermissionsQueryHandler.cs"]);
      expect(be037.some((v) => v.file?.endsWith("ExternalAuthController.cs") && v.line === 9)).toBe(false);
    });

    it("BE-038: flags hardcoded DateTime.UtcNow.AddHours(1) JWT/session lifetimes in Identity & API while permitting policy lifetimes", () => {
      const { modulesDir, appCommands, apiServices } = setupIdentityFixture();

      writeFileSync(
        join(appCommands, "LegacyLoginCommandHandler.cs"),
        `namespace Identity.Application.Commands;
public sealed class LegacyLoginCommandHandler {
    public object Issue(DateTime now) {
        return new TokenResponse(
            "jwt",
            "refresh",
            now.AddHours(1)
        );
    }
}
`,
        "utf-8"
      );

      writeFileSync(
        join(apiServices, "HostTokenFallbackService.cs"),
        `namespace API.Services;
public sealed class HostTokenFallbackService {
    public object CreateSession() {
        return new { ExpiresAt = DateTime.UtcNow.AddHours(1) };
    }
}
`,
        "utf-8"
      );

      writeFileSync(
        join(appCommands, "PolicyLoginCommandHandler.cs"),
        `namespace Identity.Application.Commands;
public sealed class PolicyLoginCommandHandler {
    public object Issue(DateTime issuedAt, int accessMinutes) {
        return new TokenResponse("jwt", "refresh", _jwtService.GetAccessTokenExpiresAtUtc(issuedAt, accessMinutes));
    }
    public DateTime ComputeNonSessionWindow() => DateTime.UtcNow.AddHours(1);
}
`,
        "utf-8"
      );

      const violations = scanBackendModule(modulesDir, "Identity", "deep", tempRoot);
      const be038 = violations.filter((v) => v.rule.startsWith("BE-038"));

      expect(be038).toHaveLength(2);
      expect(be038.every((v) => v.severity === "critical")).toBe(true);
      expect(be038.map((v) => v.file).sort()).toEqual([
        join(apiServices, "HostTokenFallbackService.cs"),
        join(appCommands, "LegacyLoginCommandHandler.cs"),
      ]);
    });

    it("BE-039: flags pre-auth repository queries on tenant-filtered entities lacking IgnoreQueryFilters while exempting OtpCode & proper bypasses", () => {
      const { modulesDir, infraRepos } = setupIdentityFixture();

      writeFileSync(
        join(infraRepos, "UserRepository.cs"),
        `namespace Identity.Infrastructure.Persistence.Repositories;
public class UserRepository : Repository<User, Guid> {
    public async Task<User?> GetByEmailForPasswordResetAsync(string email, CancellationToken ct) {
        return await AsQueryable().FirstOrDefaultAsync(u => u.Email == email && !u.IsDeleted, ct);
    }

    public async Task<User?> GetByIdentifierForLoginAsync(string identifier, CancellationToken ct) {
        return await AsQueryable().IgnoreQueryFilters().FirstOrDefaultAsync(u => u.Email == identifier && !u.IsDeleted, ct);
    }
}
`,
        "utf-8"
      );

      writeFileSync(
        join(infraRepos, "OtpCodeRepository.cs"),
        `namespace Identity.Infrastructure.Persistence.Repositories;
public class OtpCodeRepository : Repository<OtpCode, Guid> {
    public async Task<OtpCode?> GetLatestValidByEmailAsync(string email, CancellationToken ct) {
        return await AsQueryable().FirstOrDefaultAsync(o => o.Email == email, ct);
    }
}
`,
        "utf-8"
      );

      const violations = scanBackendModule(modulesDir, "Identity", "deep", tempRoot);
      const be039 = violations.filter((v) => v.rule.startsWith("BE-039"));

      expect(be039).toHaveLength(1);
      expect(be039[0].severity).toBe("critical");
      expect(be039[0].message).toContain("GetByEmailForPasswordResetAsync");
    });

    it("maps BE-037, BE-038, and BE-039 into archRules scoring cleanly", () => {
      for (const rule of [
        "BE-037: Encrypted ID Parsing Invariant",
        "BE-038: Hardcoded Session Lifetime Prohibited",
        "BE-039: Pre-Auth Query Filter Bypass",
      ]) {
        const score = calculateScore([
          { id: "1", severity: "critical", module: "Identity", rule, message: "x" },
        ]);
        expect(score).toBe(93);
      }
    });
  });
});
