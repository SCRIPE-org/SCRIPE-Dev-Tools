/**
 * Shared metadata & security-policy builder for SCRIPE Data Exchange provider scaffolding.
 * Consumed by both `@scripe/codegen` (`render-feature.ts`) and `scripe-cli` (`feature-generator.ts`).
 */

export interface DataExchangeInputProperty {
  name: string;
  camelName?: string;
  csharpType: string;
  isNullable?: boolean;
  isRequired?: boolean;
  isEnum?: boolean;
  enumValues?: string[];
  isEmail?: boolean;
  format?: string;
  isUnique?: boolean;
  isArray?: boolean;
  hasDefaultValue?: boolean;
  csharpDefaultValue?: string;
  autoSequencePattern?: string;
  maxLengthValue?: number;
  maxLength?: number;
  minValue?: number;
  maxValue?: number;
  isComputed?: boolean;
  formula?: string;
}

const HARD_DENIED_EXACT_NAMES = new Set([
  "id",
  "tenantid",
  "password",
  "passwordhash",
  "passwordsalt",
  "securitystamp",
  "concurrencystamp",
  "secretkey",
  "clientsecret",
  "privatekey",
  "publickey",
  "signingkey",
  "encryptionkey",
  "keymaterial",
  "apikey",
  "apikeyhash",
  "webhooksecret",
  "refreshtoken",
  "accesstoken",
  "twofactorsecret",
  "totpsecret",
  "recoverycodes",
  "accountsetuptoken",
  "accountsetuptokenhash",
  "passwordresettoken",
  "passwordresettokenhash",
  "magiclinktokenhash",
  "backupcodesjson",
  "isprotected",
  "rowversion",
  "deletedat",
  "deletedby",
  "isdeleted",
  "createdat",
  "createdby",
  "updatedat",
  "updatedby",
  "modifiedat",
  "modifiedby",
]);

const HARD_DENIED_SUBSTRINGS = [
  "password",
  "secret",
  "privatekey",
  "apikey",
  "salt",
  "signingkey",
  "encryptionkey",
  "securitystamp",
  "concurrencystamp",
  "webhooksecret",
  "refreshtoken",
  "accesstoken",
  "totp",
  "recoverycode",
  "tokenhash",
  "backupcode",
];

/** Targets forbidden from Data Exchange import (platform sovereign boundaries / secret stores). */
export function isDataExchangeForbiddenTarget(moduleName: string, entityName: string): boolean {
  const m = moduleName.trim().toLowerCase();
  const e = entityName.trim().toLowerCase();
  return e === "tenant" || e === "tenants" || m === "tenants";
}

/** Mirrors Core.Application.DataExchange.DataExchangeSecurityPolicy.IsHardDeniedField at generation time. */
export function isHardDeniedDataExchangeField(fieldName: string): boolean {
  const lower = fieldName.trim().toLowerCase();
  if (!lower) return true;
  // Never expose protection flags, even from blueprints using a previous identity name.
  if (lower.startsWith("issystemprotected") || HARD_DENIED_EXACT_NAMES.has(lower)) return true;
  return HARD_DENIED_SUBSTRINGS.some((token) => lower.includes(token));
}

function escapeCsharpStringLiteral(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r|\n/g, " ");
}

function sampleValueFor(p: DataExchangeInputProperty, dxKind: string): string | undefined {
  if (p.isEnum && p.enumValues && p.enumValues.length > 0) return escapeCsharpStringLiteral(p.enumValues[0]!);
  if (p.isEmail || p.format === "email") return "contact@scripe.org";
  if (p.format === "phone") return "+966501234567";
  if (dxKind === "int" || dxKind === "long") return "1";
  if (dxKind === "decimal" || dxKind === "double" || dxKind === "float") return "100.00";
  if (dxKind === "bool") return "true";
  if (dxKind === "datetime") return "2026-01-15T09:00:00Z";
  if (dxKind === "guid") return "00000000-0000-0000-0000-000000000001";
  return `Sample ${escapeCsharpStringLiteral(p.name)}`;
}

export function buildDataExchangeTemplateMetadata(
  writeProperties: DataExchangeInputProperty[],
  options?: {
    enFields?: Record<string, string>;
    arFields?: Record<string, string>;
    quotaFeatureKey?: string;
  }
) {
  const dxWriteProperties: Array<DataExchangeInputProperty & {
    dxIsMappable: boolean;
    dxDefaultExpr: string;
    dxParseExpr: string;
  }> = [];

  const dataExchangeProperties: Array<DataExchangeInputProperty & {
    dxColumnType: string;
    dxKind: string;
    dxCleanCsharpType: string;
    dxIsMappable: boolean;
    dxIsNaturalKey: boolean;
    dxDirection: string;
    dxDisplayNameEn: string;
    dxDisplayNameAr: string;
    dxMaxLength?: number;
    dxMinValueLiteral?: string;
    dxMaxValueLiteral?: string;
    dxAllowedValuesLiteral?: string;
    dxSampleValueEn?: string;
    dxExportExpr: string;
  }> = [];

  for (const p of writeProperties) {
    if (p.isComputed || p.formula) continue;

    const cleanType = p.csharpType.replace(/\?$/, "");
    const dxIsNullableType = Boolean(p.isNullable || p.csharpType.endsWith("?"));

    let dxKind = "string";
    if (p.isEnum) dxKind = "enum";
    else if (cleanType === "int") dxKind = "int";
    else if (cleanType === "long") dxKind = "long";
    else if (cleanType === "decimal") dxKind = "decimal";
    else if (cleanType === "double") dxKind = "double";
    else if (cleanType === "float") dxKind = "float";
    else if (cleanType === "bool") dxKind = "bool";
    else if (cleanType === "DateTime") dxKind = "datetime";
    else if (cleanType === "Guid") dxKind = "guid";

    const dxIsDenied = isHardDeniedDataExchangeField(p.name) || Boolean(p.isArray);
    const dxIsMappable = !dxIsDenied && !Boolean(p.autoSequencePattern);

    let dxDefaultExpr: string;
    if (p.hasDefaultValue && p.csharpDefaultValue) {
      dxDefaultExpr = p.csharpDefaultValue;
    } else if (p.isArray) {
      dxDefaultExpr = `new ${cleanType}()`;
    } else if (dxIsNullableType) {
      dxDefaultExpr = "null";
    } else if (dxKind === "int") {
      dxDefaultExpr = "0";
    } else if (dxKind === "long") {
      dxDefaultExpr = "0L";
    } else if (dxKind === "decimal") {
      dxDefaultExpr = "0m";
    } else if (dxKind === "double") {
      dxDefaultExpr = "0d";
    } else if (dxKind === "float") {
      dxDefaultExpr = "0f";
    } else if (dxKind === "bool") {
      dxDefaultExpr = "false";
    } else if (dxKind === "datetime") {
      dxDefaultExpr = "DateTime.UtcNow";
    } else if (dxKind === "guid") {
      dxDefaultExpr = "Guid.Empty";
    } else if (dxKind === "enum") {
      dxDefaultExpr = `default(${cleanType})`;
    } else {
      dxDefaultExpr = "string.Empty";
    }

    const fallbackForParse = dxIsNullableType ? `(${p.csharpType})null` : dxDefaultExpr;
    let dxParseExpr: string;
    switch (dxKind) {
      case "int":
        dxParseExpr = `TryParseInt(raw${p.name}, out var parsed${p.name}) ? parsed${p.name} : ${fallbackForParse}`;
        break;
      case "long":
        dxParseExpr = `TryParseLong(raw${p.name}, out var parsed${p.name}) ? parsed${p.name} : ${fallbackForParse}`;
        break;
      case "decimal":
        dxParseExpr = `TryParseDecimal(raw${p.name}, out var parsed${p.name}) ? parsed${p.name} : ${fallbackForParse}`;
        break;
      case "double":
        dxParseExpr = `TryParseDouble(raw${p.name}, out var parsed${p.name}) ? parsed${p.name} : ${fallbackForParse}`;
        break;
      case "float":
        dxParseExpr = `TryParseFloat(raw${p.name}, out var parsed${p.name}) ? parsed${p.name} : ${fallbackForParse}`;
        break;
      case "bool":
        dxParseExpr = `TryParseBool(raw${p.name}, out var parsed${p.name}) ? parsed${p.name} : ${fallbackForParse}`;
        break;
      case "datetime":
        dxParseExpr = `TryParseDateTime(raw${p.name}, out var parsed${p.name}) ? parsed${p.name} : ${fallbackForParse}`;
        break;
      case "guid":
        dxParseExpr = `Guid.TryParse(raw${p.name}, out var parsed${p.name}) ? parsed${p.name} : ${fallbackForParse}`;
        break;
      case "enum":
        dxParseExpr = `Enum.TryParse<${cleanType}>(SpreadsheetValueNormalizer.NormalizeDigits(raw${p.name}), true, out var parsed${p.name}) ? parsed${p.name} : ${fallbackForParse}`;
        break;
      default:
        dxParseExpr = dxIsNullableType && !p.hasDefaultValue
          ? `raw${p.name}`
          : `raw${p.name} ?? ${dxDefaultExpr}`;
        break;
    }

    dxWriteProperties.push({
      ...p,
      dxIsMappable,
      dxDefaultExpr,
      dxParseExpr,
    });

    if (dxIsDenied) continue;

    let dxColumnType = "DataExchangeColumnType.String";
    if (p.isEnum) dxColumnType = "DataExchangeColumnType.Enum";
    else if (p.isEmail || p.format === "email") dxColumnType = "DataExchangeColumnType.Email";
    else if (p.format === "phone") dxColumnType = "DataExchangeColumnType.Phone";
    else if (dxKind === "int" || dxKind === "long") dxColumnType = "DataExchangeColumnType.Int";
    else if (dxKind === "decimal" || dxKind === "double" || dxKind === "float") dxColumnType = "DataExchangeColumnType.Decimal";
    else if (dxKind === "bool") dxColumnType = "DataExchangeColumnType.Bool";
    else if (dxKind === "datetime") dxColumnType = "DataExchangeColumnType.DateTime";

    let dxExportExpr: string;
    if (dxKind === "enum" || dxKind === "bool" || dxKind === "guid") {
      dxExportExpr = dxIsNullableType ? `x.${p.name}?.ToString()` : `x.${p.name}.ToString()`;
    } else if (dxKind === "datetime") {
      dxExportExpr = dxIsNullableType
        ? `x.${p.name}?.ToString("O", CultureInfo.InvariantCulture)`
        : `x.${p.name}.ToString("O", CultureInfo.InvariantCulture)`;
    } else if (["int", "long", "decimal", "double", "float"].includes(dxKind)) {
      dxExportExpr = dxIsNullableType
        ? `x.${p.name}?.ToString(CultureInfo.InvariantCulture)`
        : `x.${p.name}.ToString(CultureInfo.InvariantCulture)`;
    } else {
      dxExportExpr = `x.${p.name}`;
    }

    const dxMaxLength = p.maxLengthValue ?? p.maxLength;
    const dxMinValueLiteral = p.minValue !== undefined ? `${p.minValue}m` : undefined;
    const dxMaxValueLiteral = p.maxValue !== undefined ? `${p.maxValue}m` : undefined;
    const dxAllowedValuesLiteral =
      p.isEnum && p.enumValues && p.enumValues.length > 0
        ? p.enumValues.map((v) => `"${escapeCsharpStringLiteral(v)}"`).join(", ")
        : undefined;

    dataExchangeProperties.push({
      ...p,
      dxColumnType,
      dxKind,
      dxCleanCsharpType: cleanType,
      dxIsMappable,
      dxIsNaturalKey: Boolean(p.isUnique || p.isEmail || p.format === "email"),
      dxDirection: p.autoSequencePattern
        ? "DataExchangeFieldDirection.SystemGenerated"
        : "DataExchangeFieldDirection.Both",
      dxDisplayNameEn: escapeCsharpStringLiteral(options?.enFields?.[p.name] ?? p.name),
      dxDisplayNameAr: escapeCsharpStringLiteral(options?.arFields?.[p.name] ?? p.name),
      dxMaxLength,
      dxMinValueLiteral,
      dxMaxValueLiteral,
      dxAllowedValuesLiteral,
      dxSampleValueEn: p.autoSequencePattern ? undefined : sampleValueFor(p, dxKind),
      dxExportExpr,
    });
  }

  return {
    dxWriteProperties,
    dataExchangeProperties,
    dataExchangeQuotaFeatureKey: options?.quotaFeatureKey,
  };
}
