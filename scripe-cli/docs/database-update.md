# Updating SCRIPE databases

Use the matching Backend and CLI revisions together. Preview the environment, provider and module list before the first deployment.

```powershell
scripe db update --all --dry-run
scripe db update --all -e Development --verify-idempotent
scripe db update -m Identity -e Local
scripe db update -m CRM -e UAT --seed system
scripe db update --all -e Production --confirm
```

The default update builds the API once, checks EF history for every selected context, applies migrations, enforces RLS and checks tenant isolation before seeding. It checks isolation again after seeding and verifies the requested migration state. A failed stage stops the command with a nonzero exit code.

| Environment | Seed default | Existing role grants | Repeat seed |
| --- | --- | --- | --- |
| Development or Local | system and fixtures | repair selected schemas | optional |
| UAT | system, opt into fixtures with `--seed dev` | provision externally | optional |
| Production | system | provision externally | rejected |

Use `--seed none` to skip data writes while retaining RLS checks. Use `--migration-only` for an independently managed rollout. A single migration target implies that mode and may roll back schema and data. Never supply a target migration to `--all`. Only use `--no-build` when the matching API is already built.

The provider comes from the shared Database setting or the module override in Multi mode. The optional `-p` validates that selection. Configure existing runtime and migration roles before first use. Development grant repair assumes scripe_app and scripe_migrator. It does not create roles. Verify that your environment and external configuration point to the intended databases. Keep a recovery point for production.

The check for a repeated seed requires both processes to succeed. It cannot detect silent duplicate inserts. The update lock covers a single API directory. Serialize jobs across deployment agents and worktrees independently. If a process dies, check the PID stored in `.scripe-db-update.lock` and confirm no update is running before removing the stale file. Review migration status before resuming. Earlier stages may already have committed.
