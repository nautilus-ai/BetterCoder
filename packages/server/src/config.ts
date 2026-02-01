/**
 * Configuration Management
 *
 * Centralized configuration for the MCP Code Intelligence Server.
 * Supports environment variables, config files, and defaults.
 */

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';

export interface ServerConfig {
  // Server
  server: {
    name: string;
    version: string;
    data_dir: string;
  };

  // Database
  database: {
    path: string;
    wal_mode: boolean;
    busy_timeout: number;
  };

  // Indexer Service
  indexer: {
    url: string;
    timeout: number;
    max_retries: number;
    auto_start: boolean;
  };

  // LSP
  lsp: {
    java: {
      enabled: boolean;
      jdt_ls_path?: string;
      java_home?: string;
    };
    python: {
      enabled: boolean;
      pyright_path?: string;
    };
    health_check_interval: number;
    restart_on_crash: boolean;
    max_restart_attempts: number;
  };

  // Indexing
  indexing: {
    auto_index: boolean;
    auto_index_interval: number; // ms
    batch_size: number;
    max_file_size: number; // bytes
    supported_languages: string[];
  };

  // Embeddings
  embeddings: {
    model: string;
    dimension: number;
    batch_size: number;
  };

  // Vector Search
  vector: {
    index_type: 'flat' | 'ivf' | 'hnsw';
    rerank_enabled: boolean;
    rerank_boost_factor: number;
  };

  // Memory
  memory: {
    staleness_threshold: number; // 0.0 - 1.0
    staleness_penalty_factor: number; // 0.0 - 1.0
  };

  // Cache
  cache: {
    lsp: {
      enabled: boolean;
      memory_size: number; // entries
      db_enabled: boolean;
      ttl: number; // seconds
    };
  };

  // Monitoring
  monitoring: {
    log_level: 'debug' | 'info' | 'warn' | 'error';
    log_file?: string;
    health_check_interval: number; // ms
    metrics_log_interval: number; // ms
  };

  // Performance
  performance: {
    max_concurrent_requests: number;
    request_timeout: number; // ms
  };
}

/**
 * Default configuration
 */
const DEFAULT_CONFIG: ServerConfig = {
  server: {
    name: 'bettercoder',
    version: '0.2.0',
    data_dir: join(homedir(), '.bettercoder'),
  },

  database: {
    path: join(homedir(), '.bettercoder', 'bettercoder.db'),
    wal_mode: true,
    busy_timeout: 5000,
  },

  indexer: {
    url: 'http://127.0.0.1:8765',
    timeout: 30000,
    max_retries: 3,
    auto_start: false,
  },

  lsp: {
    java: {
      enabled: true,
      jdt_ls_path: undefined,
      java_home: undefined,
    },
    python: {
      enabled: true,
      pyright_path: undefined,
    },
    health_check_interval: 30000,
    restart_on_crash: true,
    max_restart_attempts: 3,
  },

  indexing: {
    auto_index: false,
    auto_index_interval: 60000, // 1 minute
    batch_size: 10,
    max_file_size: 1024 * 1024, // 1MB
    supported_languages: [
      'java',
      'python',
      'typescript',
      'javascript',
      'html',
      'css',
      'rust',
      'go',
    ],
  },

  embeddings: {
    model: 'jinaai/jina-embeddings-v2-base-code',
    dimension: 768,
    batch_size: 16,
  },

  vector: {
    index_type: 'flat',
    rerank_enabled: true,
    rerank_boost_factor: 1.5,
  },

  memory: {
    staleness_threshold: 0.5,
    staleness_penalty_factor: 0.5,
  },

  cache: {
    lsp: {
      enabled: true,
      memory_size: 500,
      db_enabled: true,
      ttl: 7 * 24 * 60 * 60, // 7 days
    },
  },

  monitoring: {
    log_level: 'info',
    log_file: undefined,
    health_check_interval: 5 * 60 * 1000, // 5 minutes
    metrics_log_interval: 15 * 60 * 1000, // 15 minutes
  },

  performance: {
    max_concurrent_requests: 100,
    request_timeout: 120000, // 2 minutes
  },
};

/**
 * Load configuration from file, environment, and defaults
 */
export function loadConfig(): ServerConfig {
  let config: ServerConfig = JSON.parse(JSON.stringify(DEFAULT_CONFIG));

  // 1. Try to load from config file
  const configPath = process.env.MCP_CONFIG_PATH || join(homedir(), '.mcp-code-intelligence', 'config.json');

  if (existsSync(configPath)) {
    try {
      const fileConfig = JSON.parse(readFileSync(configPath, 'utf-8'));
      config = mergeConfig(config, fileConfig);
      console.error(`Loaded config from: ${configPath}`);
    } catch (error) {
      console.error(`Failed to load config from ${configPath}:`, error);
    }
  }

  // 2. Override with environment variables
  config = applyEnvironmentVariables(config);

  return config;
}

/**
 * Merge two configs (deep merge)
 */
function mergeConfig(base: any, override: any): any {
  const result = { ...base };

  for (const key in override) {
    if (override[key] !== null && typeof override[key] === 'object' && !Array.isArray(override[key])) {
      result[key] = mergeConfig(base[key] || {}, override[key]);
    } else {
      result[key] = override[key];
    }
  }

  return result;
}

/**
 * Apply environment variables to config
 */
function applyEnvironmentVariables(config: ServerConfig): ServerConfig {
  const env = process.env;

  // Server
  if (env.MCP_DATA_DIR) {
    config.server.data_dir = env.MCP_DATA_DIR;
    config.database.path = join(env.MCP_DATA_DIR, 'code-intelligence.db');
  }

  // Database
  if (env.MCP_DB_PATH) config.database.path = env.MCP_DB_PATH;

  // Indexer
  if (env.MCP_INDEXER_URL) config.indexer.url = env.MCP_INDEXER_URL;
  if (env.MCP_INDEXER_TIMEOUT) config.indexer.timeout = parseInt(env.MCP_INDEXER_TIMEOUT);
  if (env.MCP_INDEXER_AUTO_START) config.indexer.auto_start = env.MCP_INDEXER_AUTO_START === 'true';

  // LSP
  if (env.MCP_LSP_JAVA_ENABLED) config.lsp.java.enabled = env.MCP_LSP_JAVA_ENABLED === 'true';
  if (env.MCP_LSP_PYTHON_ENABLED) config.lsp.python.enabled = env.MCP_LSP_PYTHON_ENABLED === 'true';
  if (env.JDT_LS_PATH) config.lsp.java.jdt_ls_path = env.JDT_LS_PATH;
  if (env.JAVA_HOME) config.lsp.java.java_home = env.JAVA_HOME;
  if (env.PYRIGHT_PATH) config.lsp.python.pyright_path = env.PYRIGHT_PATH;

  // Indexing
  if (env.MCP_AUTO_INDEX) config.indexing.auto_index = env.MCP_AUTO_INDEX === 'true';
  if (env.MCP_AUTO_INDEX_INTERVAL) config.indexing.auto_index_interval = parseInt(env.MCP_AUTO_INDEX_INTERVAL);
  if (env.MCP_BATCH_SIZE) config.indexing.batch_size = parseInt(env.MCP_BATCH_SIZE);
  if (env.MCP_MAX_FILE_SIZE) config.indexing.max_file_size = parseInt(env.MCP_MAX_FILE_SIZE);

  // Monitoring
  if (env.LOG_LEVEL) {
    config.monitoring.log_level = env.LOG_LEVEL as 'debug' | 'info' | 'warn' | 'error';
  }
  if (env.LOG_FILE) config.monitoring.log_file = env.LOG_FILE;

  // Performance
  if (env.MCP_MAX_CONCURRENT_REQUESTS) {
    config.performance.max_concurrent_requests = parseInt(env.MCP_MAX_CONCURRENT_REQUESTS);
  }

  return config;
}

/**
 * Validate configuration
 */
export function validateConfig(config: ServerConfig): string[] {
  const errors: string[] = [];

  // Database
  if (!config.database.path) {
    errors.push('database.path is required');
  }

  // Indexer
  if (!config.indexer.url) {
    errors.push('indexer.url is required');
  }
  if (config.indexer.timeout < 1000) {
    errors.push('indexer.timeout must be at least 1000ms');
  }

  // Indexing
  if (config.indexing.batch_size < 1) {
    errors.push('indexing.batch_size must be at least 1');
  }
  if (config.indexing.max_file_size < 1024) {
    errors.push('indexing.max_file_size must be at least 1024 bytes');
  }

  // Memory
  if (config.memory.staleness_threshold < 0 || config.memory.staleness_threshold > 1) {
    errors.push('memory.staleness_threshold must be between 0 and 1');
  }

  return errors;
}

/**
 * Get configuration summary for logging
 */
export function getConfigSummary(config: ServerConfig): Record<string, unknown> {
  return {
    data_dir: config.server.data_dir,
    database: config.database.path,
    indexer_url: config.indexer.url,
    lsp_enabled: {
      java: config.lsp.java.enabled,
      python: config.lsp.python.enabled,
    },
    auto_index: config.indexing.auto_index,
    log_level: config.monitoring.log_level,
  };
}

/**
 * Singleton config instance
 */
let globalConfig: ServerConfig | null = null;

export function getConfig(): ServerConfig {
  if (!globalConfig) {
    globalConfig = loadConfig();

    const errors = validateConfig(globalConfig);
    if (errors.length > 0) {
      console.error('Configuration errors:');
      errors.forEach((err) => console.error(`  - ${err}`));
      throw new Error('Invalid configuration');
    }
  }
  return globalConfig;
}

export function setConfig(config: ServerConfig): void {
  globalConfig = config;
}
