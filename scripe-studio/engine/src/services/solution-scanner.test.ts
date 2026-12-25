import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanFeatures, scanPermissions } from "./solution-scanner.js";

test("scanPermissions discovers partial *PermissionProvider.*.cs files including customer-accounts permissions", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "scripe-studio-scanner-perms-"));
  try {
    const providersDir = join(
      tempRoot,
      "src",
      "Modules",
      "Identity",
      "Identity.Infrastructure",
      "Providers"
    );
    mkdirSync(providersDir, { recursive: true });

    writeFileSync(
      join(providersDir, "IdentityPermissionProvider.cs"),
      `public sealed partial class IdentityPermissionProvider : IModulePermissionProvider {
        public IReadOnlyList<PermissionDefinition> GetPermissions() =>
          [ .. GetUserAndContextPermissions() ];
      }`,
      "utf-8"
    );
    writeFileSync(
      join(providersDir, "IdentityPermissionProvider.UserAndContextPermissions.cs"),
      `public sealed partial class IdentityPermissionProvider {
        private static IReadOnlyList<PermissionDefinition> GetUserAndContextPermissions() => [
          new PermissionDefinition(
            "customer-accounts",
            "view",
            "View customer accounts.",
            "عرض حسابات العملاء.",
            "View Customer Accounts",
            "عرض حسابات العملاء",
            "Customer Account Management",
            RequiredFeature: "Identity.CustomerAccounts.Enabled"
          ),
          new PermissionDefinition(
            "customer-accounts",
            "unlock",
            "Unlock customer accounts.",
            "فك قفل حسابات العملاء.",
            "Unlock Customer Account",
            "فك قفل حساب العميل",
            "Customer Account Management"
          )
        ];
      }`,
      "utf-8"
    );
    // Unrelated *Permissions.cs file with target-typed new(...) must not be scanned as PermissionDefinition
    writeFileSync(
      join(providersDir, "UnrelatedPermissions.cs"),
      `public static class UnrelatedPermissions {
        public static readonly object[] Items = [ new("noise", "entry") ];
      }`,
      "utf-8"
    );

    const permissions = scanPermissions(tempRoot);
    assert.deepEqual(
      permissions.map((p) => p.key),
      ["customer-accounts.unlock", "customer-accounts.view"]
    );
    assert.equal(permissions[1].category, "Customer Account Management");
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("scanFeatures discovers partial *FeatureProvider.*.cs files and PlatformCoreFeatureProvider.cs", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "scripe-studio-scanner-feats-"));
  try {
    const identityProvidersDir = join(
      tempRoot,
      "src",
      "Modules",
      "Identity",
      "Identity.Infrastructure",
      "Providers"
    );
    const entProvidersDir = join(
      tempRoot,
      "src",
      "Modules",
      "Entitlements",
      "Entitlements.Infrastructure",
      "Providers"
    );
    mkdirSync(identityProvidersDir, { recursive: true });
    mkdirSync(entProvidersDir, { recursive: true });

    writeFileSync(
      join(identityProvidersDir, "IdentityFeatureProvider.cs"),
      `public sealed partial class IdentityFeatureProvider : IModuleFeatureProvider {
        public IReadOnlyList<FeatureDefinition> GetFeatures() => [ .. GetCoreFeatures() ];
      }`,
      "utf-8"
    );
    writeFileSync(
      join(identityProvidersDir, "IdentityFeatureProvider.CoreFeatures.cs"),
      `public sealed partial class IdentityFeatureProvider {
        private static IReadOnlyList<FeatureDefinition> GetCoreFeatures() => [
          new FeatureDefinition(
            "Identity.CustomerAccounts.Enabled",
            "Customer Accounts",
            "حسابات العملاء",
            "Enable customer accounts",
            "تفعيل حسابات العملاء",
            "Boolean",
            "true",
            "Modules",
            10
          )
        ];
      }`,
      "utf-8"
    );
    writeFileSync(
      join(entProvidersDir, "PlatformCoreFeatureProvider.cs"),
      `public sealed class PlatformCoreFeatureProvider {
        public static readonly FeatureDefinition[] All = [
          new FeatureDefinition("Platform.Audit.Enabled", "Audit", "التدقيق")
        ];
      }`,
      "utf-8"
    );

    const features = scanFeatures(tempRoot);
    assert.deepEqual(
      features.map((f) => f.key),
      ["Identity.CustomerAccounts.Enabled", "Platform.Audit.Enabled"]
    );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
