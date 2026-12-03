#!/usr/bin/env bash
#
# MAPS MCP server launcher.
#
# Change into the MAPS repo before running node, so the version manager (asdf,
# nvm, etc.) resolves the node pinned by THIS repo's .tool-versions, not the
# node pinned by the target project. This keeps the compiled better-sqlite3
# ABI matched to the node that runs the server, no matter what node the target
# project pins. It is what makes a single MAPS install portable across projects
# and machines.
#
# Register it once, at user scope, with no project argument:
#   claude mcp add maps --scope user -- <MAPS_DIR>/bin/maps-server.sh
# Claude Code starts it in the session's folder with CLAUDE_PROJECT_DIR set, so
# each checkout and each git worktree gets its own .maps/maps.db. An explicit
# <PROJECT_DIR> argument still wins.
#
set -e
PROJECT="${1:-${CLAUDE_PROJECT_DIR:-$PWD}}"
cd "$(dirname "$0")/.."
exec node dist/index.js "$PROJECT"
