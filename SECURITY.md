# Security Policy (`SCRIPE-Dev-Tools`)

> **Proprietary Closed-Source Software:** `SCRIPE-Dev-Tools` is commercial, confidential software governed by [LICENSE](./LICENSE). Do **not** open public GitHub issues, pull requests, or discussions for security vulnerabilities.

## 1. Supported Versions

| Package / Version | Supported | Status |
|---|---|---|
| `scripe-cli` `v5.1.x` | Yes | Active security maintenance |
| `@scripe/codegen` `v5.0.x` | Yes | Active security maintenance |
| `scripe-studio` `v5.1.x` | Yes | Active security maintenance |
| `< v5.0` | No | End of Life (EOL) |

---

## 2. Reporting a Vulnerability

Please report all toolchain, CLI, codegen, or Studio vulnerabilities privately:

1. **GitHub Private Security Advisory (Preferred):** <https://github.com/SCRIPE-org/SCRIPE-Dev-Tools/security/advisories/new>
2. **Security Team Email:** `security@scripe.org` (Subject: `[SECURITY] SCRIPE-Dev-Tools — <Summary>`)

### Response Timeline (CVSS-Driven)

| Milestone | SLA |
|---|---|
| Initial acknowledgment | Within **24 hours** |
| Triage & reproducibility assessment | Within **72 hours** |
| Critical (`CVSS >= 9.0`) patch target | Within **7 business days** |
| High (`CVSS 7.0–8.9`) patch target | Within **14 business days** |

---

## 3. Toolchain Security Posture

- **SCRIPE Studio Loopback & Bearer Auth:** Studio Engine (`:4201`) binds strictly to loopback (`127.0.0.1`) and enforces fail-closed Bearer token authentication stored in `.studio/token`.
- **Command & Shell-Arg Hardening:** CLI and Studio subprocess invocations enforce structured argument arrays (`execFile`/`spawn` without shell interpolation) to prevent command injection.
- **Undo Journal Path Containment:** `.scripe/undo/<id>/manifest.json` restores strictly verify path containment inside the monorepo root to prevent path traversal.
- **Environment Secret Auto-Masking:** Studio's environment controller automatically masks sensitive config values (`secret`, `password`, `connectionstring`, `apikey`, `token`, `credential`, `certificate`, `encryption`, `signing`, etc.) before returning responses to the UI.
- **Tier 4 Destructive Safeguards:** Destructive commands (`db reset`, `db reseed`, `remove-module`, `crypto revoke`, `db outbox purge`) enforce explicit confirmation and must never bypass authorization in automated pipelines.
