#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { DatabaseClient } from './storage/db.js';
import { join } from 'path';
import { homedir } from 'os';
import { existsSync, mkdirSync } from 'fs';

// Tool handlers
import { handleMemoryTools } from './tools/memory.js';
import { handleContextTools } from './tools/context.js';
import { handleSymbolTools } from './tools/symbol.js';
import { handleLSPTools } from './tools/lsp.js';
import {
  diagnosticsHealth,
  diagnosticsMetrics,
  diagnosticsLogs,
  diagnosticsRepoStats,
} from './tools/diagnostics.js';

// Monitoring
import { getLogger } from './monitoring/logger.js';
import { getPerformanceMonitor } from './monitoring/metrics.js';
import { getHealthChecker } from './monitoring/health.js';
import { getIndexerClient } from './indexer-client.js';
import { startTriggerWatcher } from './monitoring/trigger-watcher.js';
import { getLSPManager } from './lsp/manager.js';

// Prompts
import { listPrompts, renderPrompt } from './prompts.js';

// Server configuration
const SERVER_NAME = 'bettercoder';
const SERVER_VERSION = '0.2.0';

// Database path
const DATA_DIR = process.env.MCP_DATA_DIR || join(homedir(), '.bettercoder');
if (!existsSync(DATA_DIR)) {
  mkdirSync(DATA_DIR, { recursive: true });
}
const DB_PATH = process.env.MCP_DB_PATH || join(DATA_DIR, 'bettercoder.db');

// Initialize database
const db = new DatabaseClient(DB_PATH);
db.initialize();

// Initialize monitoring
const logger = getLogger();
const performanceMonitor = getPerformanceMonitor();
const healthChecker = getHealthChecker();
const indexerClient = getIndexerClient(process.env.MCP_INDEXER_URL);

// Initialize LSP manager and set up health checker components
const lspManager = getLSPManager();
healthChecker.setComponents(db, indexerClient, lspManager);

// Start trigger watcher for git hook integration
const triggerWatcher = startTriggerWatcher(db, indexerClient);

logger.info('BetterCoder Server starting...', {
  version: SERVER_VERSION,
  data_dir: DATA_DIR,
  db_path: DB_PATH,
  trigger_watcher: 'enabled',
});

// Define all available tools
const tools: Tool[] = [
  // Memory tools
  {
    name: 'memory.upsert',
    description: 'Store conversation memory anchored to repository and commit',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: {
          type: 'string',
          description: 'Path to the repository',
        },
        content: {
          type: 'string',
          description: 'Memory content to store',
        },
        type: {
          type: 'string',
          enum: ['conversation', 'summary', 'decision', 'task'],
          description: 'Type of memory',
        },
        file_refs: {
          type: 'array',
          items: { type: 'string' },
          description: 'Files mentioned in this memory (for staleness detection)',
        },
        session_id: {
          type: 'string',
          description: 'Optional session identifier',
        },
      },
      required: ['repo_path', 'content', 'type'],
    },
  },
  {
    name: 'memory.search',
    description: 'Search repository-scoped memory with staleness detection',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: {
          type: 'string',
          description: 'Path to the repository',
        },
        query: {
          type: 'string',
          description: 'Search query',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results',
          default: 10,
        },
      },
      required: ['repo_path', 'query'],
    },
  },
  {
    name: 'memory.summarize',
    description: 'Get rolling summary of repository context',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: {
          type: 'string',
          description: 'Path to the repository',
        },
      },
      required: ['repo_path'],
    },
  },

  // Context tools
  {
    name: 'context.bootstrap',
    description: 'Get initial context without reading files one-by-one (key files, recent changes, summary)',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: {
          type: 'string',
          description: 'Path to the repository',
        },
      },
      required: ['repo_path'],
    },
  },
  {
    name: 'context.search',
    description: 'Semantic code search using embeddings and graph proximity',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: {
          type: 'string',
          description: 'Path to the repository',
        },
        query: {
          type: 'string',
          description: 'Search query',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results',
          default: 10,
        },
      },
      required: ['repo_path', 'query'],
    },
  },
  {
    name: 'context.related',
    description: 'Find related files via import/reference graph',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: {
          type: 'string',
          description: 'Path to the repository',
        },
        file_path: {
          type: 'string',
          description: 'File path (relative to repo root)',
        },
        depth: {
          type: 'number',
          description: 'Traversal depth',
          default: 1,
        },
      },
      required: ['repo_path', 'file_path'],
    },
  },

  // Symbol tools
  {
    name: 'symbol.definition',
    description: 'Find where a symbol is defined',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: {
          type: 'string',
          description: 'Path to the repository',
        },
        name: {
          type: 'string',
          description: 'Symbol name',
        },
        context_file: {
          type: 'string',
          description: 'Optional file path hint',
        },
      },
      required: ['repo_path', 'name'],
    },
  },
  {
    name: 'symbol.references',
    description: 'Find all references to a symbol',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: {
          type: 'string',
          description: 'Path to the repository',
        },
        name: {
          type: 'string',
          description: 'Symbol name',
        },
      },
      required: ['repo_path', 'name'],
    },
  },
  {
    name: 'symbol.graph',
    description: 'Get symbol dependency graph',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: {
          type: 'string',
          description: 'Path to the repository',
        },
        name: {
          type: 'string',
          description: 'Symbol name',
        },
        depth: {
          type: 'number',
          description: 'Graph traversal depth',
          default: 2,
        },
      },
      required: ['repo_path', 'name'],
    },
  },

  // LSP tools
  {
    name: 'lsp.definition',
    description: 'Go-to-definition via language server',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: {
          type: 'string',
          description: 'Path to the repository',
        },
        file_path: {
          type: 'string',
          description: 'File path (relative to repo root)',
        },
        line: {
          type: 'number',
          description: 'Line number (0-indexed)',
        },
        character: {
          type: 'number',
          description: 'Character position (0-indexed)',
        },
      },
      required: ['repo_path', 'file_path', 'line', 'character'],
    },
  },
  {
    name: 'lsp.hover',
    description: 'Get hover information (documentation, signatures)',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: {
          type: 'string',
          description: 'Path to the repository',
        },
        file_path: {
          type: 'string',
          description: 'File path (relative to repo root)',
        },
        line: {
          type: 'number',
          description: 'Line number (0-indexed)',
        },
        character: {
          type: 'number',
          description: 'Character position (0-indexed)',
        },
      },
      required: ['repo_path', 'file_path', 'line', 'character'],
    },
  },
  {
    name: 'lsp.diagnostics',
    description: 'Get errors and warnings for a file',
    inputSchema: {
      type: 'object',
      properties: {
        repo_path: {
          type: 'string',
          description: 'Path to the repository',
        },
        file_path: {
          type: 'string',
          description: 'File path (relative to repo root)',
        },
      },
      required: ['repo_path', 'file_path'],
    },
  },

  // Diagnostics tools
  {
    name: 'diagnostics.health',
    description: 'Get system health status for all components',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'diagnostics.metrics',
    description: 'Get performance metrics for tools and system',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'diagnostics.logs',
    description: 'Get recent log entries',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Number of recent logs to retrieve (default: 100)',
          default: 100,
        },
      },
    },
  },
  {
    name: 'diagnostics.repo_stats',
    description: 'Get statistics for a repository',
    inputSchema: {
      type: 'object',
      properties: {
        repo_id: {
          type: 'string',
          description: 'Repository ID',
        },
      },
      required: ['repo_id'],
    },
  },
];

// Create MCP server
const server = new Server(
  {
    name: SERVER_NAME,
    version: SERVER_VERSION,
  },
  {
    capabilities: {
      tools: {},
      prompts: {},
    },
  }
);

// Handle tool listing
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return { tools };
});

// Handle prompt listing
server.setRequestHandler(ListPromptsRequestSchema, async () => {
  const prompts = listPrompts();
  return {
    prompts: prompts.map((p) => ({
      name: p.name,
      description: p.description,
    })),
  };
});

// Handle prompt requests
server.setRequestHandler(GetPromptRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  logger.info(`Prompt requested: ${name}`, {
    prompt: name,
    args: Object.keys(args || {}).join(', '),
  });

  const promptText = renderPrompt(name, args || {});

  if (!promptText) {
    throw new Error(`Unknown prompt: ${name}`);
  }

  return {
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: promptText,
        },
      },
    ],
  };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  // Start performance tracking
  const timerId = performanceMonitor.startToolCall(name);

  logger.info(`Tool call: ${name}`, {
    tool: name,
    args: Object.keys(args || {}).join(', '),
  });

  try {
    let result;

    // Route to appropriate handler
    if (name.startsWith('memory.')) {
      result = await handleMemoryTools(name, args || {}, db);
    } else if (name.startsWith('context.')) {
      result = await handleContextTools(name, args || {}, db);
    } else if (name.startsWith('symbol.')) {
      result = await handleSymbolTools(name, args || {}, db);
    } else if (name.startsWith('lsp.')) {
      result = await handleLSPTools(name, args || {}, db);
    } else if (name.startsWith('diagnostics.')) {
      // Handle diagnostics tools
      switch (name) {
        case 'diagnostics.health':
          result = await diagnosticsHealth(args || {}, db);
          break;
        case 'diagnostics.metrics':
          result = await diagnosticsMetrics(args || {}, db);
          break;
        case 'diagnostics.logs':
          result = await diagnosticsLogs(args || {}, db);
          break;
        case 'diagnostics.repo_stats':
          result = await diagnosticsRepoStats(args as any || {}, db);
          break;
        default:
          throw new Error(`Unknown diagnostics tool: ${name}`);
      }

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } else {
      throw new Error(`Unknown tool: ${name}`);
    }

    // End performance tracking (success)
    const duration = performanceMonitor.endToolCall(timerId, name, true);

    logger.info(`Tool completed: ${name}`, {
      tool: name,
      duration_ms: duration,
    });

    return result;
  } catch (error) {
    // End performance tracking (error)
    performanceMonitor.endToolCall(timerId, name, false);

    const errorMessage = error instanceof Error ? error.message : String(error);

    logger.error(`Tool failed: ${name}`, error as Error, {
      tool: name,
      args: Object.keys(args || {}).join(', '),
    });

    return {
      content: [
        {
          type: 'text',
          text: `Error: ${errorMessage}`,
        },
      ],
      isError: true,
    };
  }
});

// Error handling
server.onerror = (error) => {
  logger.error('MCP Server error', error as Error);
};

process.on('SIGINT', async () => {
  logger.info('Received SIGINT, shutting down...');
  performanceMonitor.logSummary();
  healthChecker.stopPeriodicChecks();
  triggerWatcher.stop();
  db.close();
  await server.close();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  logger.info('Received SIGTERM, shutting down...');
  performanceMonitor.logSummary();
  healthChecker.stopPeriodicChecks();
  triggerWatcher.stop();
  db.close();
  await server.close();
  process.exit(0);
});

// Start server
async function main() {
  logger.info(`Starting ${SERVER_NAME} v${SERVER_VERSION}`, {
    database: DB_PATH,
    tools_count: tools.length,
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);

  // Start periodic health checks (every 5 minutes)
  healthChecker.startPeriodicChecks(5 * 60 * 1000);

  logger.info('MCP Code Intelligence Server running', {
    transport: 'stdio',
    indexer_url: process.env.MCP_INDEXER_URL || 'http://127.0.0.1:8765',
    data_dir: DATA_DIR,
    db_path: DB_PATH,
    tools: tools.map((t) => t.name),
  });

  // Log performance summary every 15 minutes
  setInterval(() => {
    performanceMonitor.logSummary();
  }, 15 * 60 * 1000);
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
