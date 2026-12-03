/**
 * MAPS MCP Server
 * Per spec 03-mcp-server.md
 */

import { readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { MapsDatabase } from '../db/database.js';
import { MapsError, NotFoundError, ValidationError } from './errors.js';
import {
  taskCreate,
  taskGet,
  taskUpdate,
  taskList,
  nextTask,
} from './tools/task-tools.js';
import {
  blockerAdd,
  blockerRemove,
  blockerDependencies,
  blockerDependents,
} from './tools/blocker-tools.js';
import {
  artifactRegister,
  artifactList,
} from './tools/artifact-tools.js';
import {
  configSet,
  configGet,
} from './tools/config-tools.js';
import { epicList } from './tools/epic-tools.js';
import { projectInit } from './tools/project-init.js';
import { compress } from '../compressor/compress.js';
import { telemetryReport } from './tools/telemetry-tools.js';
import { TelemetryDatabase } from '../db/telemetry-database.js';

export class MapsServer {
  private server: Server;
  private database: MapsDatabase | null = null;
  private projectPath: string | null = null;
  // Not project-scoped (reads/writes a single shared store across all
  // projects), so this is instantiated eagerly rather than in initDatabase().
  private telemetryDatabase: TelemetryDatabase;

  constructor() {
    this.server = new Server(
      {
        name: 'maps-mcp-server',
        version: '1.0.0',
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    this.telemetryDatabase = new TelemetryDatabase();
    this.setupToolHandlers();
  }

  private setupToolHandlers() {
    // List tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        // Task management
        {
          name: 'task_create',
          description: 'Create a new task. Epics are root tasks and must NOT include parent_id. All other task types require parent_id.',
          inputSchema: {
            type: 'object',
            properties: {
              parent_id: { type: 'number', description: 'Parent task ID (required for non-epic tasks; omit for epics)' },
              type: { type: 'string', description: 'Task type' },
              name: { type: 'string', description: 'Task name' },
              description: { type: 'string', description: 'Task description' },
              agent: { type: 'string', description: 'Agent responsible for this task' },
            },
            required: ['type', 'name', 'description', 'agent'],
          },
        },
        {
          name: 'task_get',
          description: 'Retrieve a single task by ID',
          inputSchema: {
            type: 'object',
            properties: {
              task_id: { type: 'number', description: 'Task ID' },
            },
            required: ['task_id'],
          },
        },
        {
          name: 'task_update',
          description: 'Update task status, results, or other fields',
          inputSchema: {
            type: 'object',
            properties: {
              task_id: { type: 'number', description: 'Task ID' },
              status: { type: 'string', description: 'New status (optional)' },
              name: { type: 'string', description: 'New name (optional)' },
              description: { type: 'string', description: 'New description (optional)' },
              agent: { type: 'string', description: 'New agent (optional)' },
              results: { type: 'string', description: 'Task results (optional)' },
              shortcut_story_id: { type: 'number', description: 'Shortcut story number linked to this task (optional; mr-maps only). Pass null to clear.' },
            },
            required: ['task_id'],
          },
        },
        {
          name: 'task_list',
          description: 'List tasks with optional filters',
          inputSchema: {
            type: 'object',
            properties: {
              status: { type: 'string', description: 'Filter by status (optional)' },
              type: { type: 'string', description: 'Filter by type (optional)' },
              parent_id: { type: 'number', description: 'Filter by parent (optional)' },
              agent: { type: 'string', description: 'Filter by agent (optional)' },
            },
          },
        },
        {
          name: 'next_task',
          description: 'Find the next unblocked open task',
          inputSchema: {
            type: 'object',
            properties: {
              agent: { type: 'string', description: 'Filter by agent role (optional)' },
            },
          },
        },

        // Epic management
        {
          name: 'epic_list',
          description: 'List epics',
          inputSchema: {
            type: 'object',
            properties: {
              active_only: { type: 'boolean', description: 'Only return non-done epics (optional)' },
            },
          },
        },

        // Blocker management
        {
          name: 'blocker_add',
          description: 'Create a blocking relationship between two tasks',
          inputSchema: {
            type: 'object',
            properties: {
              blocked_task_id: { type: 'number', description: 'Task that is blocked' },
              blocked_by_task_id: { type: 'number', description: 'Task that blocks' },
            },
            required: ['blocked_task_id', 'blocked_by_task_id'],
          },
        },
        {
          name: 'blocker_remove',
          description: 'Remove a blocking relationship',
          inputSchema: {
            type: 'object',
            properties: {
              blocked_task_id: { type: 'number', description: 'Task that is blocked' },
              blocked_by_task_id: { type: 'number', description: 'Task that blocks' },
            },
            required: ['blocked_task_id', 'blocked_by_task_id'],
          },
        },
        {
          name: 'blocker_dependencies',
          description: 'Get all tasks that block the given task',
          inputSchema: {
            type: 'object',
            properties: {
              task_id: { type: 'number', description: 'Task ID' },
            },
            required: ['task_id'],
          },
        },
        {
          name: 'blocker_dependents',
          description: 'Get all tasks that the given task blocks',
          inputSchema: {
            type: 'object',
            properties: {
              task_id: { type: 'number', description: 'Task ID' },
            },
            required: ['task_id'],
          },
        },

        // Artifact management
        {
          name: 'artifact_register',
          description: 'Register a new artifact file',
          inputSchema: {
            type: 'object',
            properties: {
              task_id: { type: 'number', description: 'Task ID' },
              artifact_type: { type: 'string', description: 'Artifact type' },
              file_path: { type: 'string', description: 'Path to artifact file' },
            },
            required: ['task_id', 'artifact_type', 'file_path'],
          },
        },
        {
          name: 'artifact_list',
          description: 'List artifacts with optional filters',
          inputSchema: {
            type: 'object',
            properties: {
              task_id: { type: 'number', description: 'Filter by task (optional)' },
              artifact_type: { type: 'string', description: 'Filter by type (optional)' },
            },
          },
        },

        // Config management
        {
          name: 'config_set',
          description: 'Set a configuration key-value pair',
          inputSchema: {
            type: 'object',
            properties: {
              key: { type: 'string', description: 'Config key' },
              value: { type: 'string', description: 'Config value' },
            },
            required: ['key', 'value'],
          },
        },
        {
          name: 'config_get',
          description: 'Get a configuration value by key',
          inputSchema: {
            type: 'object',
            properties: {
              key: { type: 'string', description: 'Config key' },
            },
            required: ['key'],
          },
        },

        // Compression
        {
          name: 'compress',
          description:
            'Read a markdown document from disk and return a semantically densified version. ' +
            'Pass the path, not the text: reading the document yourself first defeats the purpose, ' +
            'because the uncompressed copy then sits in your context alongside the compressed one. ' +
            'The file on disk is never modified.',
          inputSchema: {
            type: 'object',
            properties: {
              file_path: {
                type: 'string',
                description:
                  'Path to the markdown document. Relative paths resolve against the project root.',
              },
            },
            required: ['file_path'],
          },
        },

        // Project initialization
        {
          name: 'project_init',
          description: 'Initialize MAPS directory structure',
          inputSchema: {
            type: 'object',
            properties: {
              project_path: { type: 'string', description: 'Project directory path' },
            },
            required: ['project_path'],
          },
        },

        // Telemetry
        {
          name: 'telemetry_report',
          description:
            'Report sub-agent token usage and elapsed time from the shared, cross-project ' +
            'telemetry store, formatted as a markdown table. Can compare across agent type, ' +
            'project, or recorded MAPS version.',
          inputSchema: {
            type: 'object',
            properties: {
              scope: {
                type: 'string',
                enum: ['current_project', 'all_projects'],
                description: 'Restrict to the current project, or compare across all recorded projects (default: current_project)',
              },
              group_by: {
                type: 'string',
                enum: ['agent_type', 'project', 'maps_version', 'date'],
                description: 'Dimension to group rows by (default: agent_type)',
              },
              maps_version: { type: 'string', description: 'Filter to an exact MAPS git short hash (optional)' },
              since: { type: 'string', description: 'ISO date; only include runs started on or after this date (optional)' },
              until: { type: 'string', description: 'ISO date; only include runs started on or before this date (optional)' },
            },
          },
        },
      ],
    }));

    // Call tool
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      try {
        const { name, arguments: args } = request.params;

        // Special case: project_init doesn't need database
        if (name === 'project_init') {
          const result = {
            ...projectInit(args as any),
            db_path: this.openDatabase() ? join(this.projectPath!, '.maps', 'maps.db') : null,
          };
          return {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          };
        }

        // Special case: compress doesn't need database
        if (name === 'compress') {
          const source = this.readDocument((args as any).file_path);
          return {
            content: [{ type: 'text', text: compress(source) }],
          };
        }

        // Special case: telemetry_report reads the shared telemetry store, not
        // the per-project database, and returns a pre-formatted table rather
        // than JSON.
        if (name === 'telemetry_report') {
          const text = telemetryReport(this.telemetryDatabase.getDb(), args as any, this.projectPath);
          return {
            content: [{ type: 'text', text }],
          };
        }

        // All other tools need database
        if (!this.openDatabase()) {
          throw new Error('Database not initialized. Call project_init first or provide project_path.');
        }

        const db = this.database!.getDb();
        let result: any;

        // Route to appropriate tool function
        switch (name) {
          // Task tools
          case 'task_create':
            result = taskCreate(db, args as any);
            break;
          case 'task_get':
            result = taskGet(db, args as any);
            break;
          case 'task_update':
            result = taskUpdate(db, args as any);
            break;
          case 'task_list':
            result = taskList(db, args as any);
            break;
          case 'next_task':
            result = nextTask(db, args as any);
            break;

          // Epic tools
          case 'epic_list':
            result = epicList(db, args as any);
            break;

          // Blocker tools
          case 'blocker_add':
            result = blockerAdd(db, args as any);
            break;
          case 'blocker_remove':
            result = blockerRemove(db, args as any);
            break;
          case 'blocker_dependencies':
            result = blockerDependencies(db, args as any);
            break;
          case 'blocker_dependents':
            result = blockerDependents(db, args as any);
            break;

          // Artifact tools
          case 'artifact_register':
            result = artifactRegister(db, args as any);
            break;
          case 'artifact_list':
            result = artifactList(db, args as any);
            break;

          // Config tools
          case 'config_set':
            result = configSet(db, args as any);
            break;
          case 'config_get':
            result = configGet(db, args as any);
            break;

          default:
            throw new Error(`Unknown tool: ${name}`);
        }

        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      } catch (error) {
        if (error instanceof MapsError) {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    error: error.category,
                    message: error.message,
                  },
                  null,
                  2
                ),
              },
            ],
            isError: true,
          };
        }
        throw error;
      }
    });
  }

  /** The database opens on first use, so a session that never calls MAPS creates no .maps/. */
  initDatabase(projectPath: string) {
    this.projectPath = resolve(projectPath);
  }

  private openDatabase(): MapsDatabase | null {
    if (!this.database && this.projectPath) this.database = new MapsDatabase(this.projectPath);
    return this.database;
  }

  /**
   * Read a document for compression.
   *
   * The tool takes a path rather than the document's text so the caller never
   * has to pull the uncompressed document into its context first. Passing text
   * meant the caller held the original AND the compressed copy, which cost more
   * context than not compressing at all.
   */
  private readDocument(filePath: string): string {
    if (typeof filePath !== 'string' || filePath.trim() === '') {
      throw new ValidationError('file_path is required and must be a non-empty string');
    }

    const base = this.projectPath ?? process.cwd();
    const absolute = isAbsolute(filePath) ? filePath : resolve(base, filePath);

    let stats;
    try {
      stats = statSync(absolute);
    } catch {
      throw new NotFoundError(`No file at ${absolute}`);
    }

    if (!stats.isFile()) {
      throw new ValidationError(`${absolute} is not a file`);
    }

    return readFileSync(absolute, 'utf-8');
  }

  async run() {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
  }
}
