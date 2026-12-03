# MAPS Specification: Project Setup & Configuration

## Status: Draft

## Overview
MAPS is designed to be portable — usable from any project directory on the local system. This spec defines how a new project is configured to use MAPS, what files need to be in place, and how the MCP server discovers and initializes per-project resources.

## Context
From the initial design notes:

- MAPS lives in its own directory (e.g., `/Users/my_name/projects/MAPS`)
- Target projects live in separate directories (e.g., `/Users/my_name/projects/awesome_project`)
- The MCP server runs from the MAPS directory and communicates over stdio
- Agent definitions are markdown files copied into the target project's `.claude/` directory
- One user-scope MCP entry, with no project path, tells Claude Code where to find the MCP server
- SQLite databases are per-project, created in the project's working directory
- The server takes its project from the Claude session: an explicit argument if one is given, else `CLAUDE_PROJECT_DIR`, else its working folder. So each checkout and each git worktree has its own `.maps/maps.db`
- The database opens on the first MAPS tool call, so a session that never uses MAPS creates no `.maps/`

## Prerequisites
- **Node.js** — for the MCP server
- **Claude Code** — for the user interface

No Python dependency.

## Setup Process
A setup script in the MAPS project directory (`maps-init.sh`) that the user runs from their target project directory. A single invocation handles everything:

1. **Create `.maps/` directory** — standard directory for all MAPS data within a target project (database at `.maps/maps.db`, artifact documents, etc.)
2. **Copy agent personas** into `.claude/agents/`
3. **Copy the `/maps` command** into `.claude/commands/maps.md`
4. **Copy specification guidelines** into `.maps/docs/`
5. **Register the MCP server** at user scope with `claude mcp add maps --scope user -- <MAPS_DIR>/bin/maps-server.sh`, with no project path. If the project's `.mcp.json` has a `maps` entry from an older setup, remove only that entry and keep the others. Report a local-scope `maps` entry, because it outranks the user entry, but do not remove it.
6. **Update `.claude/settings.json`** — merge a `SubagentStop` hook entry into `hooks.SubagentStop`, preserving everything else already in the file, deduped by command string so re-running the script doesn't duplicate it. The hook points at `bin/maps-subagent-telemetry.sh` by its MAPS-install-absolute path — nothing is copied into the target project. It writes token/time telemetry to the shared, cross-project `~/.maps/telemetry.db`, not any per-project database. See [10-telemetry.md](10-telemetry.md).

### Version Updates
Re-run the setup script. It overwrites the `.claude/agents/` and `.claude/commands/` files with the latest versions from the MAPS project directory. The `.maps/` data (database, artifacts) is preserved. The user-scope entry is registered again.

### Idempotency
The setup script is safe to re-run. It overwrites command/agent files (picking up new versions), registers the user-scope entry again, and the `project_init` MCP tool is already defined as idempotent.

## Requirements
- Minimal setup steps for a new project
- Per-project database isolation
- Agent definitions and commands are portable via file copy
- MCP server registered once, at user scope, with no project path
- Setup script must be idempotent — safe to re-run at any time

## Open Questions
1. ~~What is the exact setup process? A CLI command (`maps init`)? A manual checklist? A setup script?~~ **Resolved** — A setup script in the MAPS project directory (e.g., `maps-init.sh`) that the user runs from their target project directory. It copies the necessary files, creates the `.maps/` directory, and configures the MCP server. See also #5.
2. ~~What files need to be copied into `.claude/`? Just agent definitions, or also templates and guidelines?~~ **Resolved** — Agent persona files (into `.claude/agents/`), the `/maps` command (into `.claude/commands/maps.md`), and specification guidelines (into `.maps/docs/`). The MCP server is registered at user scope — see #4.
3. ~~Where exactly does the SQLite database file go? Project root? `.maps/` subdirectory?~~ **Resolved** — `.maps/` subdirectory (e.g., `.maps/maps.db`). See [01-db-schema.md](01-db-schema.md) open question #8.
4. ~~How does the `mcp.json` configuration look? What are the exact fields?~~ **Resolved** — Revised 2026-11-30. The setup script registers `maps` at user scope with the launcher as the command and no arguments. The earlier design put the project path in `.mcp.json`. That pinned every git worktree to the main checkout's database, and two parallel sessions then shared one `current_epic_id`.
5. ~~Can setup be automated so a single command prepares a project for MAPS?~~ **Resolved** — Yes. The setup script (see #1) handles everything in a single invocation: creates `.maps/`, copies agent personas and commands into `.claude/`, and registers the MCP server.
6. ~~How do we handle MAPS version updates — if agent definitions change, how do projects pick up the new versions?~~ **Resolved** — Re-run the setup script. It overwrites the `.claude/agents/` and `.claude/commands/` files with the latest versions from the MAPS project directory. The `.maps/` data (database, artifacts) is preserved. The user-scope entry is registered again.
7. ~~Should there be a `.maps/` directory convention in target projects for the database, documents, and configuration?~~ **Resolved** — Yes. `.maps/` is the standard directory for all MAPS data within a target project (database, artifact documents, etc.).
8. ~~What happens if a user runs MAPS in a directory that's already set up — is it idempotent?~~ **Resolved** — Yes. The setup script is safe to re-run. It overwrites command/agent files (picking up new versions), registers the user-scope entry again, and the `project_init` MCP tool is already defined as idempotent.
9. ~~Are there any system-level prerequisites (Python version, Node version, Claude Code version)?~~ **Resolved** — Node.js (for the MCP server) and Claude Code (for the user interface). No Python dependency.
10. ~~Should there be a validation/health-check command to verify a project is correctly configured?~~ **Resolved** — Not for v1. The setup script is simple enough that successful completion means the project is configured. A health check can be added later if a need emerges.

## Dependencies
- [03-mcp-server.md](03-mcp-server.md) — The MCP server is the core of the setup.
- [04-agents.md](04-agents.md) — Agent definitions are what gets copied to target projects.
