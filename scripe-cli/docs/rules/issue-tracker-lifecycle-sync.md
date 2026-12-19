---
trigger: always_on
description: "Hard rule mandating scripe-issue-sync for discovery-first Jira, Linear, and GitHub issue/sub-task lifecycle sync, PR linking, and hard stop before Done."
---

# SCRIPE Issue-Tracker Lifecycle Sync (`scripe-issue-sync`)

> **MANDATORY INVARIANT:** Whenever work maps to a Jira, Linear, or GitHub issue/sub-task, agents MUST invoke **`.agents/skills/scripe-issue-sync/SKILL.md`** and use connected MCP / `twg` CLI tools to keep board state 100% synchronized with code reality.

## 1. Discovery-First Law (Zero Hardcoding)
- Before transitioning or commenting on any ticket, inspect the live space/project, board, issue hierarchy (`parent` + `subtasks`), current status, and valid transitions (`twg jira workitem transitions query` / `getTransitionsForJiraIssue` / Linear `list_issue_statuses` / GitHub `issue_read`).

## 2. Real-Time Code-to-Board Parity & Parent + Sub-Task Sync
1. **Start Work / Branch Created:** Transition the active Sub-task/Task to `In Progress` (stepping through intermediate states if required). If it is a Sub-task and its Parent is in `Backlog`/`Ready for Sprint`/`To Do`, promote Parent to `In Progress`.
2. **PR Opened (Awaiting Review):** Transition the Sub-task/Task to **`Code Review`** (Jira) / **`In Review`** (Linear), attach PR + branch + commit remote links (`twg jira workitem link pr|branch|commit`), and post the structured PR Evidence Comment.
3. **Parent Promotion Rule:** Promote a Parent Task/Story to `Code Review` / `In Review` **ONLY when 100% of its sibling subtasks have reached review or beyond**; otherwise keep Parent `In Progress` and post a progress note.
4. **Review Rework:** On CodeRabbit/human change requests, transition back to `In Progress` (`Changes Requested`), then return to `Code Review` once remediated.

## 3. Iron Hard Stop Before `Done`
- Run `python .agents/skills/scripe-issue-sync/scripts/check_tracker_transition_safety.py` before any status transition.
- **NEVER** mark an issue `Done`, `Closed`, `Completed`, or `Resolved` when stopped at an open PR awaiting review — `Done` requires merge + explicit human/founder approval.
