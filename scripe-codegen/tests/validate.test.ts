import { describe, it, expect } from "vitest";
import { validateBlueprint } from "../src/validate.js";
import { normalizeManyToMany } from "../src/blueprint-ops.js";
import { renderFeature } from "../src/renderers/render-feature.js";
import type { BlueprintV1 } from "../src/types.js";

describe("validateBlueprint", () => {
  it("passes validation for a valid minimal blueprint", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: {
        name: "Catalog",
        stack: "full",
      },
      entities: [
        {
          name: "Category",
          paradigm: "ddd",
          properties: [
            { name: "Name", type: "string", required: true, maxLength: 100 },
            { name: "Code", type: "string", required: true, unique: true },
          ],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors).toHaveLength(0);
  });

  it("rejects unimplemented capability selections instead of stripping them from blueprints", () => {
    const unsupported = [
      { owner: "enterprise", key: "searchProfile" },
      { owner: "enterprise", key: "contactSearch" },
      { owner: "enterprise", key: "eventProducer" },
      { owner: "enterprise", key: "eventConsumer" },
      { owner: "security", key: "auditMode" },
    ];

    for (const { owner, key } of unsupported) {
      const diagnostics = validateBlueprint({
        version: 1,
        module: { name: "Catalog" },
        entities: [{
          name: "Record",
          properties: [{ name: "Name", type: "string" }],
          [owner]: { [key]: true },
        }],
      });

      expect(diagnostics.some((diagnostic) =>
        diagnostic.code === "SCHEMA_VALIDATION_ERROR" &&
        diagnostic.path?.includes(`entities.0.${owner}`) &&
        diagnostic.message.includes(key)
      )).toBe(true);
    }
  });

  it("fails validation for an invalid entity name (not PascalCase)", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Catalog" },
      entities: [
        {
          name: "invalid_entity",
          properties: [{ name: "Title", type: "string" }],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((d) => d.path?.includes("name"))).toBe(true);
  });

  it("fails validation when entity has no properties", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Catalog" },
      entities: [
        {
          name: "EmptyEntity",
          properties: [],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((d) => d.message.toLowerCase().includes("at least one property"))).toBe(true);
  });

  it("fails validation when relation targets a non-existent intra-module entity", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Catalog" },
      entities: [
        {
          name: "Product",
          properties: [{ name: "Name", type: "string" }],
          relations: [
            {
              name: "Category",
              target: { entity: "NonExistentCategory" },
              kind: "ManyToOne",
              onDelete: "Cascade",
            },
          ],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((d) => d.message.includes("NonExistentCategory"))).toBe(true);
  });

  it("flags cross-module relation with Cascade delete as error", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Billing" },
      entities: [
        {
          name: "Invoice",
          properties: [{ name: "Amount", type: "decimal" }],
          relations: [
            {
              name: "Customer",
              target: { module: "Identity", entity: "CustomerAccount" },
              kind: "ManyToOne",
              onDelete: "Cascade", // Forbidden by SCRIPE architecture
            },
          ],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((d) => d.message.includes("Cross-module") || d.message.includes("Cascade"))).toBe(true);
  });

  it("rejects cross-module relation with onDelete clause", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Billing" },
      entities: [
        {
          name: "Invoice",
          properties: [{ name: "Amount", type: "decimal" }],
          relations: [
            {
              name: "Customer",
              target: { module: "Identity", entity: "CustomerAccount" },
              kind: "ManyToOne",
              onDelete: "Restrict",
            },
          ],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((d) => d.code === "CROSS_MODULE_CASCADE_FORBIDDEN" || d.code === "CROSS_MODULE_NO_ON_DELETE")).toBe(true);
  });

  it("allows valid cross-module relation without physical onDelete", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Billing" },
      entities: [
        {
          name: "Invoice",
          properties: [{ name: "Amount", type: "decimal" }],
          relations: [
            {
              name: "Customer",
              target: { module: "Identity", entity: "CustomerAccount" },
              kind: "ManyToOne",
            },
          ],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors).toHaveLength(0);
  });

  it("correctly normalizes self-referential many-to-many relations without duplicate names", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Organization" },
      entities: [
        {
          name: "Employee",
          properties: [{ name: "Name", type: "string" }],
        },
      ],
    };

    const normalized = normalizeManyToMany(bp, "Employee", "Employee");
    const joinEntity = normalized.entities.find((e) => e.name === "EmployeeHierarchy");
    expect(joinEntity).toBeDefined();
    expect(joinEntity?.relations.map((r) => r.name)).toEqual(["SourceEmployee", "TargetEmployee"]);

    const diagnostics = validateBlueprint(normalized);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors).toHaveLength(0);
  });

  it("keeps capability support claims consistent with current generator contracts", async () => {
    const { PLATFORM_CAPABILITIES } = await import("../src/capabilities.js");
    const inconsistent = Object.values(PLATFORM_CAPABILITIES).filter(
      (c) => c.supported !== (c.status === "supported")
    );
    expect(inconsistent).toHaveLength(0);
    expect(PLATFORM_CAPABILITIES["concurrency.idempotentCommand"]).toMatchObject({
      supported: true,
      status: "supported",
    });
  });

  it("accepts blueprints that request durable idempotency", () => {
    const diagnostics = validateBlueprint({
      version: 1,
      module: { name: "Bookings" },
      entities: [{
        name: "Booking",
        properties: [{ name: "Name", type: "string" }],
        security: { idempotent: true },
      }],
    });
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors).toHaveLength(0);
  });

  it("round-trips Studio ModuleDraft through toModuleBlueprint and fromModuleBlueprint losslessly", async () => {
    const {
      toModuleBlueprint,
      fromModuleBlueprint,
      makeEntity,
      prop,
      DEFAULT_ENTERPRISE,
      DEFAULT_SECURITY_POLICY,
      DEFAULT_UI_CONFIG,
    } = await import("../../scripe-studio/ui/src/lib/blueprint.js");

    const draft = {
      module: "Billing",
      workspaceType: "Module" as const,
      contextScope: "TenantOnly" as const,
      featureFlag: "BILLING_V2",
      colorHue: 210,
      icon: "Receipt",
      entities: [
        makeEntity(
          "Invoice",
          [
            prop("InvoiceNumber", "string", {
              isRequired: true,
              isUnique: true,
              isIndexed: true,
              autoSequencePattern: "INV-{YYYY}-{SEQ:5}",
              pinColumn: "left",
              isReadOnly: true,
            }),
            prop("Status", "enum", {
              enumValues: ["Draft", "Issued", "Paid"],
              isRequired: true,
              isFilterable: true,
            }),
            prop("DueDate", "datetime", {
              isRequired: true,
              pinColumn: "right",
            }),
          ],
          {
            icon: "Receipt",
            enterprise: {
              ...DEFAULT_ENTERPRISE,
              optimisticConcurrency: true,
              distributedLock: true,
            },
            securityPolicy: {
              ...DEFAULT_SECURITY_POLICY,
              rowOwnership: "DepartmentScoped",
              retentionDays: 365,
              gdprAnonymizePii: true,
              rbacMatrix: {
                User: ["View", "Create", "Update", "Delete"],
                Manager: ["View", "Create"],
              },
            },
            uiConfig: {
              ...DEFAULT_UI_CONFIG,
              viewModes: ["Table", "Kanban", "Calendar"],
              formSurface: "SlideOverDrawer",
              kanbanGroupByField: "Status",
              calendarDateField: "DueDate",
              enableCsvExport: true,
              enableCsvImport: true,
              enablePdfPrint: true,
            },
          }
        ),
      ],
    };

    const bp = toModuleBlueprint(draft);
    const diags = validateBlueprint(bp);
    expect(diags.filter((d) => d.severity === "error")).toHaveLength(0);

    const restored = fromModuleBlueprint(bp);
    expect(restored.module).toBe("Billing");
    const entity = restored.entities[0];
    expect(entity.name).toBe("Invoice");
    expect(entity.enterprise.optimisticConcurrency).toBe(true);
    expect(entity.enterprise.distributedLock).toBe(true);
    expect(entity.enterprise.idempotencyKey).toBe(false);
    expect(entity.securityPolicy?.rowOwnership).toBe("DepartmentScoped");
    expect(entity.securityPolicy?.retentionDays).toBe(365);
    expect(entity.securityPolicy?.rbacMatrix.User).toEqual(["View", "Create", "Update", "Delete"]);
    expect(entity.securityPolicy?.rbacMatrix.Manager).toEqual(["View", "Create"]);
    expect(entity.uiConfig?.formSurface).toBe("SlideOverDrawer");
    expect(entity.uiConfig?.viewModes).toEqual(["Table", "Kanban", "Calendar"]);
    expect(entity.uiConfig?.enableCsvExport).toBe(true);
    expect(entity.uiConfig?.enableCsvImport).toBe(true);
    expect(entity.uiConfig?.enablePdfPrint).toBe(true);
    expect(entity.properties[0].autoSequencePattern).toBe("INV-{YYYY}-{SEQ:5}");
    expect(entity.properties[0].pinColumn).toBe("left");
    expect(entity.properties[2].pinColumn).toBe("right");
  });

  it("rejects PII properties exposed in list or searchable fields", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "HR" },
      entities: [
        {
          name: "Candidate",
          properties: [
            { name: "Name", type: "string", required: true },
            { name: "NationalId", type: "string", isPii: true, ui: { list: true, searchable: true } },
          ],
        },
      ],
    };

    const diags = validateBlueprint(bp);
    expect(diags.some((d) => d.code === "PII_LIST_EXPOSURE_FORBIDDEN" && d.severity === "error")).toBe(true);
    expect(diags.some((d) => d.code === "PII_SEARCHABLE_FORBIDDEN" && d.severity === "error")).toBe(true);
  });

  it("does not fall back to a PII field in the direct feature renderer", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "HR" },
      entities: [{
        name: "Candidate",
        properties: [
          { name: "NationalId", type: "string", isPii: true },
          { name: "Name", type: "string", required: true },
        ],
      }],
    };
    const output = renderFeature(bp, "Candidate");
    const spec = output.files.find((file) => file.path.endsWith("CandidateSearchSpec.cs"))?.content;
    expect(spec).toContain("e.Name.ToLower().Contains(_search)");
    expect(spec).not.toContain("NationalId");
  });

  it("fails closed when the entity has no non-PII search field", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "HR" },
      entities: [{ name: "Candidate", properties: [{ name: "NationalId", type: "string", isPii: true }] }],
    };
    const output = renderFeature(bp, "Candidate");
    const spec = output.files.find((file) => file.path.endsWith("CandidateSearchSpec.cs"))?.content;
    expect(spec).toContain("e => false;");
    expect(spec).not.toContain("NationalId");
  });

  it("refuses direct feature rendering when an explicitly searchable field is PII", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "HR" },
      entities: [{
        name: "Candidate",
        properties: [
          { name: "Name", type: "string", required: true },
          { name: "NationalId", type: "string", isPii: true, ui: { searchable: true } },
        ],
      }],
    };
    expect(() => renderFeature(bp, "Candidate")).toThrow("PII property 'NationalId' cannot be declared searchable");
  });

  it("rejects duplicate custom endpoint routes and CRUD route collisions", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Billing" },
      entities: [
        {
          name: "Invoice",
          properties: [{ name: "Title", type: "string" }],
          endpoints: [
            { name: "CreateDuplicate", method: "POST", route: "/" },
            { name: "ApproveA", method: "POST", route: "{id}/approve" },
            { name: "ApproveB", method: "POST", route: "/{id}/approve/" },
          ],
        },
      ],
    };

    const diags = validateBlueprint(bp);
    const routeErrors = diags.filter((d) => d.code === "DUPLICATE_ROUTE_ENDPOINT" && d.severity === "error");
    expect(routeErrors.length).toBeGreaterThanOrEqual(2);
  });

  it("warns when cross-module relation targets an unknown module in workspaceContext", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Billing" },
      entities: [
        {
          name: "Invoice",
          properties: [{ name: "Title", type: "string" }],
          relations: [
            {
              name: "Customer",
              target: { module: "NonExistentModule", entity: "Customer" },
              kind: "ManyToOne",
            },
          ],
        },
      ],
    };

    const diags = validateBlueprint(bp, { knownModules: ["Identity", "Billing"] });
    expect(diags.some((d) => d.code === "RELATION_TARGET_MODULE_NOT_FOUND" && d.severity === "warning")).toBe(true);
  });

  it("renders lookupProvider artifacts and infra-di-lookup wiring when enterprise.lookupProvider is enabled", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Catalog" },
      entities: [
        {
          name: "Brand",
          properties: [
            { name: "Name", type: "string", required: true, ui: { searchable: true } },
            { name: "SecretToken", type: "string", isPii: true },
          ],
          enterprise: {
            customFields: true,
            lookupProvider: { enabled: true, displayField: "Name", searchFields: ["Name"] },
          },
        },
      ],
    };

    const output = renderFeature(bp, "Brand");
    expect(output.files.some((f) => f.path.endsWith("BrandLookupSearchSpec.cs"))).toBe(true);
    expect(output.files.some((f) => f.path.endsWith("BrandEntityLookupProvider.cs"))).toBe(true);
    expect(output.files.some((f) => f.path.endsWith("BrandEntityLookupProviderTests.cs"))).toBe(true);
    expect(output.files.some((f) => f.path.endsWith("BrandLookupRepositoryScopeTests.cs"))).toBe(true);
    expect(output.wiring.some((w) => w.kind === "infra-di-lookup")).toBe(true);
  });

  it("enforces LookupValidation for displayField, searchFields, PII safety, and rowFilter compatibility", () => {
    const bpInvalidLookup: BlueprintV1 = {
      version: 1,
      module: { name: "Catalog" },
      entities: [
        {
          name: "Customer",
          properties: [
            { name: "Name", type: "string", required: true },
            { name: "Age", type: "int", required: true },
            { name: "TaxId", type: "string", isPii: true },
          ],
          security: {
            rowFilter: "OwnerOnly",
          },
          lookup: {
            enabled: true,
            displayField: "TaxId",
            searchFields: ["MissingField", "Age", "TaxId"],
          },
        },
      ],
    };

    const diags = validateBlueprint(bpInvalidLookup);
    const codes = diags.map((d) => d.code);
    expect(codes).toContain("LOOKUP_ROW_FILTER_INCOMPATIBLE");
    expect(codes).toContain("LOOKUP_DISPLAY_FIELD_PII_FORBIDDEN");
    expect(codes).toContain("LOOKUP_SEARCH_FIELD_NOT_FOUND");
    expect(codes).toContain("LOOKUP_SEARCH_FIELD_INVALID");
    expect(codes).toContain("LOOKUP_SEARCH_FIELD_PII_FORBIDDEN");
  });

  it("requires explicit lookup field policy and rejects TenantAndOwner scope", () => {
    const missingFields = validateBlueprint({
      version: 1,
      module: { name: "Catalog" },
      entities: [{
        name: "Brand",
        properties: [{ name: "Name", type: "string" }],
        enterprise: { lookupProvider: true },
      }],
    }).map((diagnostic) => diagnostic.code);
    expect(missingFields).toContain("LOOKUP_DISPLAY_FIELD_REQUIRED");
    expect(missingFields).toContain("LOOKUP_SEARCH_FIELDS_REQUIRED");

    const tenantAndOwner = validateBlueprint({
      version: 1,
      module: { name: "Catalog" },
      entities: [{
        name: "Brand",
        properties: [{ name: "Name", type: "string" }],
        security: { rowFilter: "TenantAndOwner" },
        lookup: { enabled: true, displayField: "Name", searchFields: ["Name"] },
      }],
    }).map((diagnostic) => diagnostic.code);
    expect(tenantAndOwner).toContain("LOOKUP_ROW_FILTER_INCOMPATIBLE");
  });

  it("renderer refuses implicit, protected, and unsupported lookup selections without falling back", () => {
    const base = {
      version: 1 as const,
      module: { name: "Catalog" },
      entities: [{ name: "Brand", properties: [
        { name: "Name", type: "string" as const },
        { name: "Email", type: "string" as const, isPii: true },
      ] }],
    };

    expect(() => renderFeature({
      ...base,
      entities: [{ ...base.entities[0], enterprise: { lookupProvider: true } }],
    }, "Brand")).toThrow("requires an explicit displayField decision");
    expect(() => renderFeature({
      ...base,
      entities: [{ ...base.entities[0], enterprise: { lookupProvider: {
        enabled: true, displayField: "Name", searchFields: ["Email"],
      } } }],
    }, "Brand")).toThrow("must name a declared non-PII string property");
    expect(() => renderFeature({
      ...base,
      entities: [{
        ...base.entities[0],
        security: { rowFilter: "TenantAndOwner" },
        lookup: { enabled: true, displayField: "Name", searchFields: ["Name"] },
      }],
    }, "Brand")).toThrow("cannot enforce security.rowFilter 'TenantAndOwner'");
  });

  it("pure renderer refuses unknown enterprise/security capabilities without prior validation", () => {
    const base = {
      version: 1 as const,
      module: { name: "Catalog" },
      entities: [{ name: "Record", properties: [{ name: "Name", type: "string" as const }] }],
    };

    expect(() => renderFeature({
      ...base,
      entities: [{ ...base.entities[0], enterprise: { contactSearch: true } }],
    } as unknown as BlueprintV1, "Record")).toThrow("unsupported enterprise option(s): contactSearch");

    expect(() => renderFeature({
      ...base,
      entities: [{ ...base.entities[0], security: { auditMode: "committed-effect" } }],
    } as unknown as BlueprintV1, "Record")).toThrow("unsupported security option(s): auditMode");
  });

  it("keeps lookup infrastructure out of codegen output when lookup is not selected", () => {
    const output = renderFeature({
      version: 1,
      module: { name: "Catalog" },
      entities: [{ name: "Brand", properties: [{ name: "Name", type: "string" }] }],
    }, "Brand");
    expect(output.files.some((file) => file.path.includes("EntityLookupProvider"))).toBe(false);
    expect(output.files.some((file) => file.path.includes("LookupSearchSpec"))).toBe(false);
    expect(output.wiring.some((intent) => intent.kind === "infra-di-lookup")).toBe(false);
  });

  it("validates and round-trips all Studio BLUEPRINT_PRESETS (including FK relations and PII properties) with 0 errors", async () => {
    const { BLUEPRINT_PRESETS, toModuleBlueprint, fromModuleBlueprint } = await import(
      "../../scripe-studio/ui/src/lib/blueprint.js"
    );
    for (const preset of BLUEPRINT_PRESETS) {
      const entities = preset.build();
      const draft = {
        module: preset.module,
        workspaceType: "Module" as const,
        contextScope: "TenantOnly" as const,
        entities,
      };
      const bp = toModuleBlueprint(draft);
      const diags = validateBlueprint(bp);
      const errors = diags.filter((d) => d.severity === "error");
      expect(errors).toEqual([]);

      const roundTripped = fromModuleBlueprint(bp);
      expect(roundTripped.entities.length).toBe(draft.entities.length);
      for (let i = 0; i < draft.entities.length; i++) {
        const origFks = draft.entities[i].properties.filter((p) => p.type === "FK" && p.fkEntity);
        const rtFks = roundTripped.entities[i].properties.filter((p) => p.type === "FK" && p.fkEntity);
        expect(rtFks.length).toBe(origFks.length);
      }
    }
  });

  it("emits DataExchangeProvider, DI wiring intent, and ListView config while omitting secret fields", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "SalesOps" },
      entities: [
        {
          name: "Prospect",
          paradigm: "ddd",
          enterprise: { dataExchange: { enabled: true, quotaFeatureKey: "SalesOps.MaxProspects" } },
          properties: [
            { name: "CompanyName", type: "string", required: true, maxLength: 160 },
            { name: "Budget", type: "decimal", required: false },
            { name: "ApiSecret", type: "string", required: false },
            { name: "IsSystemProtectedUser", type: "bool", required: false },
            { name: "IsSystemProtectedAccount", type: "bool", required: false },
            { name: "PasswordHash", type: "string", required: false },
            { name: "WebhookToken", type: "string", required: false },
          ],
        },
      ],
    };

    expect(validateBlueprint(bp).filter((d) => d.severity === "error")).toEqual([]);

    const output = renderFeature(bp, "Prospect");
    const providerFile = output.files.find((f) => f.path.endsWith("DataExchange/ProspectDataExchangeProvider.cs"));
    const listViewFile = output.files.find((f) => f.path.endsWith("ProspectListView.tsx"));

    expect(providerFile).toBeTruthy();
    expect(providerFile?.content).toContain('public string EntityKey => "salesops.prospect";');
    expect(providerFile?.content).toContain('QuotaFeatureKey: "SalesOps.MaxProspects"');
    expect(providerFile?.content).toContain('"CompanyName"');
    expect(providerFile?.content).toContain('"Budget"');
    expect(providerFile?.content).not.toContain('"ApiSecret"');
    expect(providerFile?.content).not.toContain('"IsSystemProtectedUser"');
    expect(providerFile?.content).not.toContain('"IsSystemProtectedAccount"');
    expect(providerFile?.content).not.toContain('"PasswordHash"');
    expect(output.wiring).toContainEqual({
      kind: "infra-di-data-exchange",
      module: "SalesOps",
      entity: "Prospect",
    });
    expect(listViewFile?.content).toContain('dataExchange: { entityKey: "salesops.prospect" }');
  });

  it("rejects enterprise.dataExchange on Tenant entity or Global / non-tenant scope", () => {
    const tenantBp: BlueprintV1 = {
      version: 1,
      module: { name: "Tenants" },
      entities: [
        {
          name: "Tenant",
          enterprise: { dataExchange: true },
          properties: [{ name: "Name", type: "string", required: true }],
        },
      ],
    };
    const tenantErrors = validateBlueprint(tenantBp).filter((d) => d.severity === "error");
    expect(tenantErrors.some((d) => d.code === "DATA_EXCHANGE_FORBIDDEN_ENTITY")).toBe(true);
    expect(() => renderFeature(tenantBp, "Tenant")).toThrow("forbidden");

    const globalBp: BlueprintV1 = {
      version: 1,
      module: { name: "GlobalRef", contextScope: "Global" },
      entities: [
        {
          name: "Country",
          enterprise: { dataExchange: true, multiTenant: false },
          properties: [{ name: "Code", type: "string", required: true }],
        },
      ],
    };
    const scopeErrors = validateBlueprint(globalBp).filter((d) => d.severity === "error");
    expect(scopeErrors.some((d) => d.code === "DATA_EXCHANGE_REQUIRES_TENANT_SCOPE")).toBe(true);
    expect(() => renderFeature(globalBp, "Country")).toThrow("requires tenant-scoped");
  });

  it("validates security RBAC/defaultRoleGrants and locale field records under Zod v4", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Billing" },
      entities: [
        {
          name: "Invoice",
          properties: [
            { name: "Number", type: "string", required: true },
            { name: "Metadata", type: "json", required: false },
          ],
          security: {
            rbac: {
              read: ["Billing.Invoices.View"],
              write: ["Billing.Invoices.Create", "Billing.Invoices.Update"],
            },
            defaultRoleGrants: {
              User: ["read", "write"],
              Viewer: ["read"],
            },
          },
          locales: {
            en: {
              singular: "Invoice",
              plural: "Invoices",
              fields: { Number: "Invoice Number", Metadata: "Metadata" },
            },
            ar: {
              singular: "فاتورة",
              plural: "فواتير",
              fields: { Number: "رقم الفاتورة", Metadata: "البيانات الوصفية" },
            },
          },
        },
      ],
    };

    const errors = validateBlueprint(bp).filter((d) => d.severity === "error");
    expect(errors).toEqual([]);

    const output = renderFeature(bp, "Invoice");
    const zodSchemaFile = output.files.find((f) => f.path.endsWith(".schema.ts"));
    if (zodSchemaFile) {
      expect(zodSchemaFile.content).not.toContain("z.record(z.unknown())");
    }
  });

  it("rejects invalid security.rowFilter even when calling renderFeature directly with a valid lookup", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Sales" },
      entities: [
        {
          name: "Lead",
          properties: [{ name: "Name", type: "string", required: true }],
          lookup: { enabled: true, displayField: "Name", searchFields: ["Name"] },
          security: { rowFilter: "CompanyOnly" as unknown as "TenantOnly" },
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    expect(diagnostics.some((d) => d.severity === "error")).toBe(true);
    expect(() => renderFeature(bp, "Lead")).toThrow(/unsupported security\.rowFilter/i);
  });
});


