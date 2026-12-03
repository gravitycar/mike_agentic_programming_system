#!/usr/bin/env node
/**
 * MAPS MCP Server Entry Point
 *
 * Usage: node dist/index.js [project_path]
 *
 * Without project_path, the server uses CLAUDE_PROJECT_DIR, then the working folder.
 */

import { join } from 'path';
import { MapsServer } from './mcp/server.js';
import { resolveProjectPath } from './project-path.js';

async function main() {
  const projectPath = resolveProjectPath(process.argv[2]);
  console.error(`MAPS database: ${join(projectPath, '.maps', 'maps.db')}`);

  const server = new MapsServer();

  // Initialize database with project path
  server.initDatabase(projectPath);

  await server.run();
}

main().catch((error) => {
  console.error('Server error:', error);
  process.exit(1);
});
