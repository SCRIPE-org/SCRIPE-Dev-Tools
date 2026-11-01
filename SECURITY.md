# Security Policy

> **SCRIPE Developer Tools Security Policy & Vulnerability Management**

---

## 1. Supported Versions

We actively provide security patches and updates for the following versions:

| Version | Status | Security Support |
|---|---|---|
| `6.x` (Current) | **Active** | Full patch support, rapid security hotfixes |
| `5.x` | Maintenance | Critical vulnerabilities only |
| `< 5.0` | End-of-Life | No updates provided |

---

## 2. Reporting a Vulnerability

We take the security of SCRIPE Dev-Tools and the applications built with it seriously. If you discover a security vulnerability, please do NOT create a public issue or discuss it in public channels.

### Preferred Reporting Method
Report security vulnerabilities confidentially through GitHub Security Advisories:
👉 **[Open a Private Security Advisory](https://github.com/SCRIPE-org/SCRIPE-Dev-Tools/security/advisories/new)**

### Alternative Method
If GitHub Advisories is inaccessible, email the security team directly:
- **Email:** `seif.moustafa516@gmail.com`
- **Subject:** `[SECURITY] SCRIPE-Dev-Tools Vulnerability Report`
- **Include:**
  - Component affected (`scripe-cli`, `@scripe/codegen`, `scripe-studio-engine`, `scripe-studio-ui`)
  - Description of the vulnerability and attack vector
  - Reproducible proof-of-concept (PoC) or reproduction steps
  - Potential impact assessment

### Response SLA
- **Initial Acknowledgment:** Within **24–48 hours**
- **Triage & Severity Assessment:** Within **72 hours**
- **Patch Development & Release:** Target within **7 business days** for high/critical issues

---

## 3. Defense-in-Depth Architecture

SCRIPE Developer Tools implement a multi-layered security model to protect developers, infrastructure, and production environments:

### 3.1 CLI Execution Safety Tiers
Every command in the 176-command CLI catalog is categorized into an explicit safety tier:

1. **Tier 1 (`READ_ONLY`):** Unconditionally safe commands (`list`, `info`, `doctor`, `db status`, `arch-check`, `test`).
2. **Tier 2 (`GENERATIVE_MUTATING`):** Generates new code assets tracked by the automatic Undo Journal (`.scripe/undo-journal.json`).
3. **Tier 3 (`OPERATIONAL_MUTATING`):** State-changing development operations (`build`, `dev`, `db update`, `db seed`, `crypto rotate`).
4. **Tier 4 (`DESTRUCTIVE`):** High-risk commands (`db reset`, `remove-module`, `remove-feature`, `crypto revoke`, `db outbox purge`). **Requires explicit confirmation (`--confirm`). Automated AI agents are strictly prohibited from bypassing prompts without explicit authorization.** Protected core entities (e.g. `User`, `Tenant`) cannot be deleted even with confirmation.

### 3.2 Automated Secret Masking & Redaction
The CLI diagnostic engine automatically sanitizes all console outputs and telemetry streams:
- Database connection strings (`Server=...;Password=...`) have credentials redacted.
- JWT secrets, private keys, API keys, and bearer tokens are automatically masked (`***REDACTED***`).
- Environment inspection tools display key presence without exposing raw credential values.

### 3.3 Studio Network Hardening & Session Security
SCRIPE Studio employs robust local security controls:
- **Loopback Binding:** The Studio Express engine binds strictly to `127.0.0.1` (IPv4 loopback), preventing remote network access.
- **Cryptographic Session Token:** On startup, the engine generates a cryptographically secure random session token written to `.studio/token`.
- **Bearer Token Middleware:** Every API route and WebSocket handshake requires the session token header (`Authorization: Bearer <token>`). The only unauthenticated endpoint is `/api/health` (liveness probe).
- **CORS Protection:** Cross-Origin requests are restricted exclusively to the authorized Studio UI origin (`http://127.0.0.1:4200`).

### 3.4 Path Traversal & Injection Prevention
- All CLI input parameters (module names, entity names, file paths) undergo strict normalization and sanitization.
- Relative paths are validated to prevent directory traversal outside the repository root.
- Shell commands executed by the Studio engine are strictly parameterized; raw string shell concatenation is prohibited.

### 3.5 Cryptographic Verification
- Data-at-rest encryption utilizes industry-standard AES-256-GCM.
- HMAC signatures are validated on tamper-sensitive payloads.
- Secret generation (`scripe secrets generate`) uses Node.js `crypto.randomBytes(32)` cryptographically secure pseudorandom number generators.
