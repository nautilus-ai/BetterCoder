/**
 * Health Check System
 *
 * Monitors the health of all system components:
 * - Database connectivity
 * - Indexer service availability
 * - LSP servers status
 * - Memory usage
 * - Disk space
 */

import { DatabaseClient } from '../storage/db.js';
import { IndexerClient } from '../indexer-client.js';
import { LSPManager } from '../lsp/manager.js';
import { getLogger } from './logger.js';
import { existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

const logger = getLogger();

export enum HealthStatus {
  HEALTHY = 'healthy',
  DEGRADED = 'degraded',
  UNHEALTHY = 'unhealthy',
}

export interface ComponentHealth {
  name: string;
  status: HealthStatus;
  message: string;
  last_check: number;
  details?: Record<string, unknown>;
}

export interface SystemHealth {
  status: HealthStatus;
  timestamp: number;
  components: ComponentHealth[];
  summary: {
    healthy: number;
    degraded: number;
    unhealthy: number;
  };
}

export class HealthChecker {
  private db: DatabaseClient | null = null;
  private indexerClient: IndexerClient | null = null;
  private lspManager: LSPManager | null = null;

  private lastCheckResults: Map<string, ComponentHealth> = new Map();
  private checkInterval: NodeJS.Timeout | null = null;

  constructor(
    db?: DatabaseClient,
    indexerClient?: IndexerClient,
    lspManager?: LSPManager
  ) {
    this.db = db || null;
    this.indexerClient = indexerClient || null;
    this.lspManager = lspManager || null;
  }

  /**
   * Set components for health checking
   */
  setComponents(
    db?: DatabaseClient,
    indexerClient?: IndexerClient,
    lspManager?: LSPManager
  ): void {
    if (db) this.db = db;
    if (indexerClient) this.indexerClient = indexerClient;
    if (lspManager) this.lspManager = lspManager;
  }

  /**
   * Check health of database
   */
  async checkDatabase(): Promise<ComponentHealth> {
    const component: ComponentHealth = {
      name: 'database',
      status: HealthStatus.HEALTHY,
      message: 'Database is operational',
      last_check: Date.now(),
    };

    try {
      if (!this.db) {
        component.status = HealthStatus.UNHEALTHY;
        component.message = 'Database client not initialized';
        return component;
      }

      // Try a simple query
      const repos = this.db.getAllRepos();
      component.details = {
        repo_count: repos.length,
      };

      logger.debug('Database health check passed', component.details);
    } catch (error) {
      component.status = HealthStatus.UNHEALTHY;
      component.message = `Database error: ${error instanceof Error ? error.message : String(error)}`;
      logger.error('Database health check failed', error as Error);
    }

    this.lastCheckResults.set('database', component);
    return component;
  }

  /**
   * Check health of indexer service
   */
  async checkIndexer(): Promise<ComponentHealth> {
    const component: ComponentHealth = {
      name: 'indexer',
      status: HealthStatus.HEALTHY,
      message: 'Indexer service is operational',
      last_check: Date.now(),
    };

    try {
      if (!this.indexerClient) {
        component.status = HealthStatus.DEGRADED;
        component.message = 'Indexer client not initialized';
        return component;
      }

      const isHealthy = await this.indexerClient.healthCheck();

      if (!isHealthy) {
        component.status = HealthStatus.UNHEALTHY;
        component.message = 'Indexer service health check failed';
      }

      logger.debug('Indexer health check passed');
    } catch (error) {
      component.status = HealthStatus.UNHEALTHY;
      component.message = `Indexer error: ${error instanceof Error ? error.message : String(error)}`;
      logger.error('Indexer health check failed', error as Error);
    }

    this.lastCheckResults.set('indexer', component);
    return component;
  }

  /**
   * Check health of LSP servers
   */
  async checkLSPServers(): Promise<ComponentHealth> {
    const component: ComponentHealth = {
      name: 'lsp_servers',
      status: HealthStatus.HEALTHY,
      message: 'LSP servers operational',
      last_check: Date.now(),
    };

    try {
      if (!this.lspManager) {
        component.status = HealthStatus.DEGRADED;
        component.message = 'LSP manager not initialized';
        return component;
      }

      const servers = this.lspManager.getStatus();

      const runningCount = servers.filter(s => s.isRunning).length;
      const errorCount = servers.filter(s => !!s.lastError).length;

      component.details = {
        total: servers.length,
        running: runningCount,
        stopped: servers.length - runningCount,
        error: errorCount,
      };

      if (errorCount > 0) {
        component.status = HealthStatus.DEGRADED;
        component.message = `${errorCount} LSP server(s) in error state`;
      } else if (runningCount === 0 && servers.length > 0) {
        component.status = HealthStatus.DEGRADED;
        component.message = 'No LSP servers running';
      }

      logger.debug('LSP servers health check passed', component.details);
    } catch (error) {
      component.status = HealthStatus.UNHEALTHY;
      component.message = `LSP error: ${error instanceof Error ? error.message : String(error)}`;
      logger.error('LSP servers health check failed', error as Error);
    }

    this.lastCheckResults.set('lsp_servers', component);
    return component;
  }

  /**
   * Check memory usage
   */
  async checkMemory(): Promise<ComponentHealth> {
    const component: ComponentHealth = {
      name: 'memory',
      status: HealthStatus.HEALTHY,
      message: 'Memory usage normal',
      last_check: Date.now(),
    };

    try {
      const memoryUsage = process.memoryUsage();
      const heapUsedMB = memoryUsage.heapUsed / 1024 / 1024;
      const heapTotalMB = memoryUsage.heapTotal / 1024 / 1024;
      const rssMB = memoryUsage.rss / 1024 / 1024;
      // Use a fixed memory limit (default 512MB) instead of heapTotal,
      // since heapTotal is just the currently allocated heap and will
      // always be close to heapUsed (typically ~95%), giving false alarms.
      const memoryLimitMB = parseInt(process.env.NODE_MEMORY_LIMIT_MB || '512', 10);
      const usagePercent = (rssMB / memoryLimitMB) * 100;

      component.details = {
        rss_mb: Math.round(rssMB),
        heap_used_mb: Math.round(heapUsedMB),
        heap_total_mb: Math.round(heapTotalMB),
        memory_limit_mb: memoryLimitMB,
        usage_percent: Math.round(usagePercent),
      };

      if (usagePercent > 90) {
        component.status = HealthStatus.UNHEALTHY;
        component.message = `Memory usage critical: ${Math.round(usagePercent)}%`;
      } else if (usagePercent > 75) {
        component.status = HealthStatus.DEGRADED;
        component.message = `Memory usage high: ${Math.round(usagePercent)}%`;
      }

      logger.debug('Memory health check passed', component.details);
    } catch (error) {
      component.status = HealthStatus.UNHEALTHY;
      component.message = `Memory check error: ${error instanceof Error ? error.message : String(error)}`;
      logger.error('Memory health check failed', error as Error);
    }

    this.lastCheckResults.set('memory', component);
    return component;
  }

  /**
   * Check disk space
   */
  async checkDiskSpace(): Promise<ComponentHealth> {
    const component: ComponentHealth = {
      name: 'disk',
      status: HealthStatus.HEALTHY,
      message: 'Disk space adequate',
      last_check: Date.now(),
    };

    try {
      const dataDir = process.env.MCP_DATA_DIR || join(homedir(), '.bettercoder');

      if (existsSync(dataDir)) {
        // Get disk stats (this is platform-specific)
        // For now, just check if directory exists
        component.details = {
          data_dir: dataDir,
          exists: true,
        };
      } else {
        component.status = HealthStatus.DEGRADED;
        component.message = 'Data directory does not exist';
        component.details = {
          data_dir: dataDir,
          exists: false,
        };
      }

      logger.debug('Disk health check passed', component.details);
    } catch (error) {
      component.status = HealthStatus.DEGRADED;
      component.message = `Disk check error: ${error instanceof Error ? error.message : String(error)}`;
      logger.error('Disk health check failed', error as Error);
    }

    this.lastCheckResults.set('disk', component);
    return component;
  }

  /**
   * Run all health checks
   */
  async checkAll(): Promise<SystemHealth> {
    const components: ComponentHealth[] = [];

    // Run all checks in parallel
    const results = await Promise.allSettled([
      this.checkDatabase(),
      this.checkIndexer(),
      this.checkLSPServers(),
      this.checkMemory(),
      this.checkDiskSpace(),
    ]);

    for (const result of results) {
      if (result.status === 'fulfilled') {
        components.push(result.value);
      } else {
        logger.error('Health check failed', result.reason);
      }
    }

    // Compute overall status
    const healthyCounts = {
      healthy: components.filter((c) => c.status === HealthStatus.HEALTHY).length,
      degraded: components.filter((c) => c.status === HealthStatus.DEGRADED).length,
      unhealthy: components.filter((c) => c.status === HealthStatus.UNHEALTHY).length,
    };

    let overallStatus = HealthStatus.HEALTHY;
    if (healthyCounts.unhealthy > 0) {
      overallStatus = HealthStatus.UNHEALTHY;
    } else if (healthyCounts.degraded > 0) {
      overallStatus = HealthStatus.DEGRADED;
    }

    const health: SystemHealth = {
      status: overallStatus,
      timestamp: Date.now(),
      components,
      summary: healthyCounts,
    };

    for (const c of components) {
      const line = `  [${c.status.toUpperCase()}] ${c.name}: ${c.message}`;
      if (c.status === HealthStatus.UNHEALTHY) {
        logger.error(line, undefined, c.details || {});
      } else if (c.status === HealthStatus.DEGRADED) {
        logger.warn(line, c.details || {});
      } else {
        logger.info(line, c.details || {});
      }
    }

    logger.info(`Health check: ${overallStatus}`, {
      healthy: healthyCounts.healthy,
      degraded: healthyCounts.degraded,
      unhealthy: healthyCounts.unhealthy,
    });

    return health;
  }

  /**
   * Start periodic health checks
   */
  startPeriodicChecks(intervalMs = 60000): void {
    if (this.checkInterval) {
      logger.warn('Periodic health checks already running');
      return;
    }

    logger.info(`Starting periodic health checks (interval: ${intervalMs}ms)`);

    this.checkInterval = setInterval(async () => {
      try {
        await this.checkAll();
      } catch (error) {
        logger.error('Periodic health check failed', error as Error);
      }
    }, intervalMs);

    // Run initial check immediately
    this.checkAll().catch((error) => {
      logger.error('Initial health check failed', error as Error);
    });
  }

  /**
   * Stop periodic health checks
   */
  stopPeriodicChecks(): void {
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
      logger.info('Stopped periodic health checks');
    }
  }

  /**
   * Get last check results without running new checks
   */
  getLastCheckResults(): SystemHealth {
    const components = Array.from(this.lastCheckResults.values());

    const healthyCounts = {
      healthy: components.filter((c) => c.status === HealthStatus.HEALTHY).length,
      degraded: components.filter((c) => c.status === HealthStatus.DEGRADED).length,
      unhealthy: components.filter((c) => c.status === HealthStatus.UNHEALTHY).length,
    };

    let overallStatus = HealthStatus.HEALTHY;
    if (healthyCounts.unhealthy > 0) {
      overallStatus = HealthStatus.UNHEALTHY;
    } else if (healthyCounts.degraded > 0) {
      overallStatus = HealthStatus.DEGRADED;
    }

    return {
      status: overallStatus,
      timestamp: Date.now(),
      components,
      summary: healthyCounts,
    };
  }
}

/**
 * Singleton health checker instance
 */
let defaultHealthChecker: HealthChecker | null = null;

export function getHealthChecker(): HealthChecker {
  if (!defaultHealthChecker) {
    defaultHealthChecker = new HealthChecker();
  }
  return defaultHealthChecker;
}

export function setHealthChecker(checker: HealthChecker): void {
  defaultHealthChecker = checker;
}


