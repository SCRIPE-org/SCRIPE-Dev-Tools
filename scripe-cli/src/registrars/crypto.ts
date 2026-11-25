/**
 * Cryptographic Command Registrar
 *
 * Registers the 'crypto' command group onto Commander:
 *   scripe crypto status | rotate | rewrap | verify | revoke | all
 */

import type { Command } from "commander";
import { mergeCommandOptions } from "../utils/command-options.js";
import {
  cryptoStatusCommand,
  cryptoRotateCommand,
  cryptoRewrapCommand,
  cryptoVerifyCommand,
  cryptoRevokeCommand,
  cryptoAllCommand,
} from "../commands/crypto.js";

export function registerCryptoCommands(program: Command): void {
  const crypto = program
    .command("crypto")
    .description("Enterprise cryptographic key management, envelope encryption, and DB rewrap");

  crypto
    .command("status")
    .description("Inspect platform keyring and tenant encryption status")
    .option("-e, --env <env>", "Target environment (e.g. Development, Production, Local)")
    .option("-t, --tenant <tenantCode>", "Tenant unique code")
    .option("--json", "Output results in JSON format")
    .action((opts) => cryptoStatusCommand(opts));

  crypto
    .command("rotate")
    .description("Rotate tenant encryption key or platform keyring")
    .option("-e, --env <env>", "Target environment")
    .option("-t, --tenant <tenantCode>", "Tenant unique code")
    .option("-p, --platform", "Rotate platform root keyring instead of tenant key")
    .option("-r, --reason <reason>", "Reason for key rotation")
    .option("--rewrap", "Queue automatic background database rewrap migration")
    .option("--dry-run", "Preview rotation without modifying keys or configuration")
    .action((opts) => cryptoRotateCommand(opts));

  crypto
    .command("rewrap")
    .description("Execute zero-downtime database rewrap migration to active key")
    .option("-e, --env <env>", "Target environment")
    .option("-t, --tenant <tenantCode>", "Tenant unique code (omit for all tenants)")
    .option("-b, --batch <size>", "Cursor batch size (default: 500)", (val) => parseInt(val, 10))
    .option("--dry-run", "Scan records without writing re-encrypted values")
    .option("--cancel", "Cancel currently executing rewrap migration session")
    .action((opts) => cryptoRewrapCommand(opts));

  crypto
    .command("verify")
    .description("Verify binary magic frame v2 payload format and auth tag integrity")
    .option("-e, --env <env>", "Target environment")
    .option("-t, --tenant <tenantCode>", "Tenant unique code")
    .option("-s, --sample <count>", "Number of records to sample (default: 100)", (val) => parseInt(val, 10))
    .action((opts) => cryptoVerifyCommand(opts));

  crypto
    .command("revoke")
    .description("Emergency revocation of a compromised tenant key version")
    .requiredOption("-t, --tenant <tenantCode>", "Tenant unique code")
    .option("-v, --version <version>", "Key version number to revoke", (val) => parseInt(val, 10))
    .option("-k, --key-version <version>", "Key version number to revoke (alias for -v)", (val) => parseInt(val, 10))
    .option("-e, --env <env>", "Target environment")
    .option("--confirm", "Confirm irreversible key revocation")
    .action((rawOpts, command: Command) => {
      const opts = mergeCommandOptions(rawOpts, command) as {
        tenant: string;
        version?: number;
        keyVersion?: number;
        env?: string;
        confirm?: boolean;
      };
      return cryptoRevokeCommand({
        tenant: opts.tenant,
        version: (opts.keyVersion ?? opts.version) as number,
        confirm: opts.confirm,
      });
    });

  crypto
    .command("all")
    .description("Execute full cryptographic health, verification, and migration pipeline")
    .option("-e, --env <env>", "Target environment")
    .option("-t, --tenant <tenantCode>", "Tenant unique code")
    .action((opts) => cryptoAllCommand(opts));
}
