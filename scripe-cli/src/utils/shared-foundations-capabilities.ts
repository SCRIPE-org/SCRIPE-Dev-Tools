/** Stable, fail-closed diagnostics for capabilities that require an owning-module contract. */
import { validateBlueprint as validateCodegenBlueprint, type BlueprintV1, type Diagnostic } from "@scripe/codegen";

export const DURABLE_IDEMPOTENCY_NOT_GENERATED =
  "Durable idempotency was requested, but this CLI does not generate a module-owned receipt/fingerprint implementation. " +
  "Generation is refused until operation identity, canonical fingerprint/version, receipt retention and transaction, " +
  "current-authority replay, quota/Outbox effects, concurrency, and external-effect ambiguity policies are defined.";

export class UnsupportedCapabilitySelectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedCapabilitySelectionError";
  }
}

/** Refuse canonical blueprint options that the active code generator cannot honor. */
export function rejectUnsupportedBlueprintOptions(blueprint: BlueprintV1): void {
  const errors = validateCodegenBlueprint(blueprint).filter((diagnostic: Diagnostic) => diagnostic.severity === "error");
  if (errors.length === 0) return;

  const details = errors.map((diagnostic: Diagnostic) => {
    const path = diagnostic.path ? ` (${diagnostic.path})` : "";
    return `${diagnostic.message}${path}`;
  });
  throw new UnsupportedCapabilitySelectionError(
    `Blueprint validation failed; generation is refused so unsupported options are not silently dropped: ${details.join("; ")}`,
  );
}

/** Blueprints may opt a capability in with `true` or an enabled descriptor object. */
export function blueprintEnablesLookupProvider(value: unknown): boolean {
  if (value === true) return true;
  return typeof value === "object" && value !== null && (value as { enabled?: unknown }).enabled !== false;
}

export function rejectUnsupportedDurableIdempotency(requested: boolean | undefined): void {
  if (requested) throw new Error(DURABLE_IDEMPOTENCY_NOT_GENERATED);
}

/** Lookup providers are backend adapters and must never be silently dropped by frontend-only scaffolding. */
export function rejectLookupProviderOnFrontendOnly(
  lookupProvider: boolean | undefined,
  frontendOnly: boolean | undefined,
): void {
  if (lookupProvider && frontendOnly) {
    throw new UnsupportedCapabilitySelectionError(
      "The entity lookup provider is a backend capability; remove --frontend-only or generate the backend provider separately.",
    );
  }
}

/** Lookup field policy is meaningful only when the generated provider is selected. */
export function rejectLookupFieldsWithoutProvider(
  lookupProvider: boolean | undefined,
  lookupDisplayField: string | undefined,
  lookupSearchFields: string | undefined,
): void {
  if (!lookupProvider && (lookupDisplayField || lookupSearchFields)) {
    throw new Error(
      "Lookup display/search fields require --lookup-provider; no lookup adapter was selected.",
    );
  }
}
