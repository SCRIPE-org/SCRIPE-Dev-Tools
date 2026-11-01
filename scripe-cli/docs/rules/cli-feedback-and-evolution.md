---
trigger: always_on
description: "Mandatory protocol for detecting, reporting, and proposing improvements for SCRIPE-Dev-Tools CLI defects."
---

# SCRIPE CLI Feedback & Evolution Protocol

> **PURPOSE:**  
> SCRIPE-Dev-Tools (`scripe-cli`) is the core engine of platform productivity. Whenever an AI agent encounters a CLI bug, unexpected behavior, missing parameter, or unhandled edge case, the agent MUST NOT silently bypass it.  
> The agent must record the issue, report it clearly to the developer, and suggest architectural enhancements.

---

## 1. When This Protocol Applies

Trigger this protocol whenever ANY of the following occur during an agent run:
- A `scripe <cmd>` invocation exits with a non-zero exit code or uncaught exception.
- A command succeeds partially but fails to generate a required file or wire a dependency.
- A required option, flag, or parameter is missing from an existing command (e.g. needing `--schema`, `--isolated`, or a new type in `-p`).
- A command produces output that violates SCRIPE architecture invariants (e.g. invalid imports, wrong schema, missing `Result<T>`).
- A new routine task is performed manually that should be automated via a dedicated `scripe` command.

---

## 2. Mandatory 4-Step Incident Schema

When reporting a CLI issue, format the findings using this standard Markdown block:

```markdown
### ⚠️ SCRIPE CLI Issue Detected

- **Command Attempted:** `scripe <command> [args] [options]`
- **Exit Code / Error:** `<error code / exception message / stack snippet>`
- **Observed vs Expected:**
  - *Expected:* `<what the command was expected to produce or wire>`
  - *Observed:* `<what actually occurred (e.g. missing file, wrong import, syntax error)>`
- **Immediate Workaround Applied:**
  - `<exact manual step taken to unblock the current task without violating invariants>`
- **Proposed CLI Enhancement:**
  - *New Command / Flag:* `<e.g. scripe new-feature ... --custom-flag>`
  - *Template / Registrar Fix:* `<e.g. update src/generators/feature-generator.ts to handle X>`
```

---

## 3. Post-Task Evolution Brainstorming

At the conclusion of the user's request (after all deliverables and verification gates have completed), prompt the user:

> **💡 SCRIPE Toolchain Evolution Opportunity:**  
> During this task, we identified an opportunity to improve `scripe <cmd>`. Would you like me to:
> 1. Add the missing flag/parameter to `SCRIPE-Dev-Tools/scripe-cli`?
> 2. Add an automated test case in `SCRIPE-Dev-Tools/scripe-cli/tests/` to prevent regression?
> 3. Update the CLI manifest and agent rules?

---

## 4. Architectural Safety Boundaries

1. **Never mutate shared CLI code mid-task without user consent:** Always apply a clean manual workaround to complete the primary user objective first, then report the CLI issue.
2. **Never hide CLI failures:** If a command fails, report the error immediately. Do not pretend it succeeded.
3. **Preserve Undo Journal integrity:** If a command fails mid-execution, check `scripe undo --list` to ensure dirty partial writes are rolled back cleanly.
