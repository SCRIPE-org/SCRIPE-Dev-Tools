/**
 * SCRIPE CLI — Interactive Feature Wizard
 *
 * Terminal interactive prompt wizard powered by @clack/prompts
 * with dynamic theme palette integration from active CLI design themes.
 */

import * as p from "@clack/prompts";
import { readdirSync, existsSync, statSync } from "fs";
import { join } from "path";
import { loadConfig } from "../config/scripe-config.js";
import { getActiveTheme } from "../ui/index.js";
import { toPascalCase } from "../utils/naming.js";

export interface FeatureWizardResult {
  module: string;
  entity: string;
  properties: string;
  backendOnly?: boolean;
  frontendOnly?: boolean;
  noCache?: boolean;
  withWebhooks?: boolean;
}

const COMMON_ICONS = [
  { value: "Box", label: "Box (Generic resource)" },
  { value: "Layers", label: "Layers (Hierarchical data)" },
  { value: "FileText", label: "FileText (Documents, forms, invoices)" },
  { value: "Tag", label: "Tag (Categories, labels, items)" },
  { value: "Users", label: "Users (People, teams, accounts)" },
  { value: "CreditCard", label: "CreditCard (Payments, billing, finance)" },
  { value: "ShoppingCart", label: "ShoppingCart (Orders, commerce, catalog)" },
  { value: "Shield", label: "Shield (Security, compliance, audit)" },
  { value: "Database", label: "Database (Data stores, records, storage)" },
  { value: "Calendar", label: "Calendar (Schedules, events, bookings)" },
  { value: "Activity", label: "Activity (Metrics, health, telemetry)" },
  { value: "custom", label: "Custom icon name..." },
];

export const WEBHOOK_CAPABILITY_PROMPT =
  "Include IWebhookEmitter on write commands? This emits webhooks only; it does not add transactional Outbox capture or consequential-consumer Inbox deduplication. See docs/shared-foundations-generation.md.";
export const SHARED_FOUNDATIONS_WIZARD_NOTICE =
  "Host/Core supplies tenant/auth/PBAC, validation/error, feature/quota and observability hooks where the active host composes them. CRUD does not imply durable idempotency, multilingual indexes, or event-consumer deduplication.";

export async function runFeatureWizard(
  initialModule?: string,
  initialEntity?: string
): Promise<FeatureWizardResult | null> {
  const theme = getActiveTheme();
  const config = loadConfig();

  p.intro(
    theme.colors.primary(
      `${theme.glyphs.diamond} ${theme.colors.highlight("SCRIPE Engine")} ${theme.colors.accent("— New Feature Generator")}`
    )
  );
  p.log.info(theme.colors.secondary(`${theme.glyphs.bullet} Shared Foundations: ${SHARED_FOUNDATIONS_WIZARD_NOTICE}`));

  // ── Step 1: Select or confirm Module ──────────────────────────────
  let targetModule = initialModule;
  if (!targetModule) {
    const modulesDir = config.paths.backend.modulesDir;
    let availableModules: string[] = [];
    if (existsSync(modulesDir)) {
      availableModules = readdirSync(modulesDir).filter((file) => {
        const fullPath = join(modulesDir, file);
        return statSync(fullPath).isDirectory() && !file.startsWith(".");
      });
    }

    if (availableModules.length > 0) {
      const moduleChoice = await p.select({
        message: theme.colors.text("Select target backend/frontend module:"),
        options: [
          ...availableModules.map((m) => ({ value: m, label: m })),
          { value: "__custom__", label: "Custom / Enter new module name..." },
        ],
      });

      if (p.isCancel(moduleChoice)) {
        p.cancel("Scaffolding cancelled.");
        return null;
      }

      if (moduleChoice === "__custom__") {
        const customModule = await p.text({
          message: theme.colors.text("Enter module name (PascalCase):"),
          placeholder: "e.g., Inventory",
          validate: (value) => {
            if (!value || !value.trim()) return "Module name is required.";
            if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(value)) return "Invalid module identifier.";
            return;
          },
        });
        if (p.isCancel(customModule)) {
          p.cancel("Scaffolding cancelled.");
          return null;
        }
        targetModule = toPascalCase(customModule as string);
      } else {
        targetModule = moduleChoice as string;
      }
    } else {
      const customModule = await p.text({
        message: theme.colors.text("Enter module name (PascalCase):"),
        placeholder: "e.g., Products",
        validate: (value) => {
          if (!value || !value.trim()) return "Module name is required.";
          if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(value)) return "Invalid module identifier.";
          return;
        },
      });
      if (p.isCancel(customModule)) {
        p.cancel("Scaffolding cancelled.");
        return null;
      }
      targetModule = toPascalCase(customModule as string);
    }
  }

  // ── Step 2: Entity Name ───────────────────────────────────────────
  let targetEntity = initialEntity;
  if (!targetEntity) {
    const entityInput = await p.text({
      message: theme.colors.text("Enter entity name (PascalCase singular):"),
      placeholder: "e.g., Invoice, Order, ItemCatalog",
      validate: (value) => {
        if (!value || !value.trim()) return "Entity name is required.";
        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(value)) return "Invalid entity name.";
        return;
      },
    });

    if (p.isCancel(entityInput)) {
      p.cancel("Scaffolding cancelled.");
      return null;
    }
    targetEntity = toPascalCase(entityInput as string);
  }

  // ── Step 3: Domain Paradigm Toggle ────────────────────────────────
  const paradigm = await p.select({
    message: theme.colors.text("Entity Architecture Model:"),
    options: [
      {
        value: "ddd",
        label: `${theme.colors.accent("DDD AggregateRoot<Guid>")} ${theme.colors.muted("(Encapsulated setters, static factory, domain events, transition methods)")}`,
      },
      {
        value: "standard",
        label: `${theme.colors.text("Standard AuditableEntity")} ${theme.colors.muted("(Direct properties, parameterless constructors)")}`,
      },
    ],
  });

  if (p.isCancel(paradigm)) {
    p.cancel("Scaffolding cancelled.");
    return null;
  }

  // ── Step 4: Generation Scope ──────────────────────────────────────
  const scope = await p.select({
    message: theme.colors.text("Select generation scope:"),
    options: [
      { value: "all", label: "Full-Stack (Backend 3-Project CQRS + Frontend Sub-Module MVVM)" },
      { value: "backend", label: "Backend only (Domain, Application, Infrastructure, EF Config, Tests)" },
      { value: "frontend", label: "Frontend only (Domain, Data, Presentation, ViewModel, Views)" },
    ],
  });

  if (p.isCancel(scope)) {
    p.cancel("Scaffolding cancelled.");
    return null;
  }

  // ── Step 5: Menu Icon Selection ───────────────────────────────────
  let iconChoice = await p.select({
    message: theme.colors.text("Select Lucide icon for navigation menu:"),
    options: COMMON_ICONS,
  });

  if (p.isCancel(iconChoice)) {
    p.cancel("Scaffolding cancelled.");
    return null;
  }

  if (iconChoice === "custom") {
    const customIcon = await p.text({
      message: theme.colors.text("Enter Lucide icon component name:"),
      placeholder: "e.g., Receipt, PackageCheck, Wallet",
      validate: (val) => (!val?.trim() ? "Icon name is required." : undefined),
    });
    if (p.isCancel(customIcon)) {
      p.cancel("Scaffolding cancelled.");
      return null;
    }
    iconChoice = customIcon as string;
  }

  // ── Step 6: Interactive Property Loop ─────────────────────────────
  p.log.info(
    theme.colors.secondary(
      `${theme.glyphs.bullet} Defining Entity Properties (Inherited base fields Id, CreatedAt, UpdatedAt, IsDeleted are included automatically)`
    )
  );

  const propertyTokens: string[] = [];
  let addingProperties = true;

  while (addingProperties) {
    const propNameInput = await p.text({
      message: theme.colors.text(`Property #${propertyTokens.length + 1} Name:`),
      placeholder: propertyTokens.length === 0 ? "Title" : "Amount",
      validate: (value) => {
        if (!value || !value.trim()) return "Property name is required.";
        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(value)) return "Invalid identifier.";
        return;
      },
    });

    if (p.isCancel(propNameInput)) {
      p.cancel("Scaffolding cancelled.");
      return null;
    }

    const propName = toPascalCase(propNameInput as string);

    const propType = await p.select({
      message: theme.colors.text(`Select data type for ${theme.colors.highlight(propName)}:`),
      options: [
        { value: "string", label: "string (Textual data)" },
        { value: "decimal", label: "decimal (Currency, precision amounts)" },
        { value: "int", label: "int (Quantities, counters)" },
        { value: "bool", label: "bool (Flags, toggles)" },
        { value: "datetime", label: "datetime (UTC timestamp)" },
        { value: "guid", label: "guid (Unique identifier)" },
        { value: "enum", label: "enum (Finite state machine / choices)" },
        { value: "fk", label: "FK (Foreign key navigation reference)" },
      ],
    });

    if (p.isCancel(propType)) {
      p.cancel("Scaffolding cancelled.");
      return null;
    }

    let typeToken = propType as string;

    if (propType === "enum") {
      const enumValues = await p.text({
        message: theme.colors.text(`Enum choices for ${propName} (pipe or comma separated):`),
        placeholder: "Draft, Sent, Paid, Cancelled",
        validate: (v) => (!v?.trim() ? "At least one choice required." : undefined),
      });
      if (p.isCancel(enumValues)) {
        p.cancel("Scaffolding cancelled.");
        return null;
      }
      const formatted = (enumValues as string)
        .split(/[,|]/)
        .map((x) => x.trim())
        .filter(Boolean)
        .join("|");
      typeToken = `enum(${formatted})`;
    } else if (propType === "fk") {
      const fkEntity = await p.text({
        message: theme.colors.text(`Foreign Entity name (e.g. Client, Venue):`),
        placeholder: "Client",
        validate: (v) => (!v?.trim() ? "Foreign entity name required." : undefined),
      });
      if (p.isCancel(fkEntity)) {
        p.cancel("Scaffolding cancelled.");
        return null;
      }
      typeToken = `guid:FK${toPascalCase(fkEntity as string)}`;
    }

    const isRequired = await p.confirm({
      message: theme.colors.text(`Is ${propName} required?`),
      initialValue: true,
    });

    if (p.isCancel(isRequired)) {
      p.cancel("Scaffolding cancelled.");
      return null;
    }

    const modifiers: string[] = [];
    if (isRequired) {
      modifiers.push("required");
    }

    if (propType === "string") {
      const maxLen = await p.text({
        message: theme.colors.text(`Max length constraint for ${propName}:`),
        placeholder: "200",
        initialValue: "200",
      });
      if (p.isCancel(maxLen)) {
        p.cancel("Scaffolding cancelled.");
        return null;
      }
      if (maxLen && !isNaN(Number(maxLen))) {
        modifiers.push(`max(${maxLen})`);
      }
    } else if (propType === "decimal" || propType === "int") {
      const minVal = await p.text({
        message: theme.colors.text(`Minimum value constraint for ${propName} (optional):`),
        placeholder: "0",
        initialValue: "0",
      });
      if (p.isCancel(minVal)) {
        p.cancel("Scaffolding cancelled.");
        return null;
      }
      if (minVal && minVal.trim() !== "") {
        modifiers.push(`min(${minVal})`);
      }
    }

    const fullPropertyChunk = [
      propName,
      typeToken,
      ...modifiers,
    ].join(":");

    propertyTokens.push(fullPropertyChunk);

    p.log.success(
      theme.colors.success(`Added property: `) +
        theme.colors.highlight(fullPropertyChunk)
    );

    const addMore = await p.confirm({
      message: theme.colors.text("Add another property?"),
      initialValue: true,
    });

    if (p.isCancel(addMore)) {
      p.cancel("Scaffolding cancelled.");
      return null;
    }

    addingProperties = Boolean(addMore);
  }

  // Fallback if no properties added
  if (propertyTokens.length === 0) {
    propertyTokens.push("Title:string:required:max(200)");
  }

  const finalPropertiesString = propertyTokens.join(",");

  // ── Step 7: Architecture flags ────────────────────────────────────
  const enableCache = await p.confirm({
    message: theme.colors.text("Enable CQRS Redis / in-memory cache invalidation?"),
    initialValue: true,
  });
  if (p.isCancel(enableCache)) {
    p.cancel("Scaffolding cancelled.");
    return null;
  }

  const enableWebhooks = await p.confirm({
    message: theme.colors.text(WEBHOOK_CAPABILITY_PROMPT),
    initialValue: false,
  });
  if (p.isCancel(enableWebhooks)) {
    p.cancel("Scaffolding cancelled.");
    return null;
  }

  // ── Step 8: Summary & Confirmation ────────────────────────────────
  const summaryLines = [
    `Module:       ${theme.colors.highlight(targetModule)}`,
    `Entity:       ${theme.colors.highlight(targetEntity)}`,
    `Paradigm:     ${paradigm === "ddd" ? "DDD AggregateRoot<Guid> (Encapsulated)" : "AuditableEntity (Standard)"}`,
    `Icon:         ${iconChoice}`,
    `Scope:        ${scope === "all" ? "Full-Stack" : scope}`,
    `Properties:   ${theme.colors.accent(finalPropertiesString)}`,
    `Cacheable:    ${enableCache ? "Yes" : "No"}`,
    `Webhooks:     ${enableWebhooks ? "Yes" : "No"}`,
  ];

  p.note(summaryLines.join("\n"), theme.colors.primary("Scaffolding Summary"));

  const proceed = await p.confirm({
    message: theme.colors.text("Generate full CRUD files now?"),
    initialValue: true,
  });

  if (p.isCancel(proceed) || !proceed) {
    p.cancel("Scaffolding cancelled.");
    return null;
  }

  p.outro(theme.colors.success(`${theme.glyphs.success} Launching Scaffolding Engine...`));

  return {
    module: targetModule,
    entity: targetEntity,
    properties: finalPropertiesString,
    backendOnly: scope === "backend",
    frontendOnly: scope === "frontend",
    noCache: !enableCache,
    withWebhooks: Boolean(enableWebhooks),
  };
}
