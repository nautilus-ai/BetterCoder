/**
 * Diagnostics Tools
 *
 * Provides system health, performance metrics, and diagnostic information.
 */

import { DatabaseClient } from '../storage/db.js';
import { getPerformanceMonitor } from '../monitoring/metrics.js';
import { getHealthChecker } from '../monitoring/health.js';
import { getLogger } from '../monitoring/logger.js';

const logger = getLogger().child({ component: 'diagnostics' });

/**
 * Get system health status
 */
export async function diagnosticsHealth(
  _args: Record<string, unknown>,
  _db: DatabaseClient
): Promise<unknown> {
  logger.info('Diagnostics health check requested');

  try {
    const healthChecker = getHealthChecker();
    const health = await healthChecker.checkAll();

    return {
      status: health.status,
      timestamp: new Date(health.timestamp).toISOString(),
      components: health.components.map((c) => ({
        name: c.name,
        status: c.status,
        message: c.message,
        details: c.details,
      })),
      summary: health.summary,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('Health check failed', error as Error);

    return {
      status: 'error',
      error: errorMessage,
    };
  }
}

/**
 * Get performance metrics
 */
export async function diagnosticsMetrics(
  _args: Record<string, unknown>,
  _db: DatabaseClient
): Promise<unknown> {
  logger.info('Performance metrics requested');

  try {
    const monitor = getPerformanceMonitor();
    const report = monitor.getPerformanceReport();

    return {
      system: {
        uptime_seconds: Math.round(report.system.uptime_ms / 1000),
        total_requests: report.system.total_requests,
        active_requests: report.system.active_requests,
        memory_usage_mb: report.system.memory_usage_mb,
        cache_hit_rate: `${(report.system.cache_hit_rate * 100).toFixed(1)}%`,
      },
      tools: report.tools.map((t) => ({
        name: t.tool_name,
        calls: t.call_count,
        avg_duration_ms: t.avg_duration_ms,
        min_duration_ms: t.min_duration_ms,
        max_duration_ms: t.max_duration_ms,
        errors: t.error_count,
        success_rate: `${(t.success_rate * 100).toFixed(1)}%`,
        last_called: t.last_called_at ? new Date(t.last_called_at).toISOString() : null,
      })),
      indexing: {
        files_indexed: report.indexing.files_indexed,
        symbols_extracted: report.indexing.symbols_extracted,
        chunks_created: report.indexing.chunks_created,
        embeddings_generated: report.indexing.embeddings_generated,
        avg_file_indexing_time_ms: report.indexing.avg_file_indexing_time_ms,
      },
      cache: {
        hits: report.cache.hits,
        misses: report.cache.misses,
        hit_rate: `${(report.cache.hit_rate * 100).toFixed(1)}%`,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('Failed to get metrics', error as Error);

    return {
      error: errorMessage,
    };
  }
}

/**
 * Get recent logs
 */
export async function diagnosticsLogs(
  args: { limit?: number },
  _db: DatabaseClient
): Promise<unknown> {
  const limit = args.limit || 100;
  logger.info('Recent logs requested', { limit });

  try {
    const recentLogs = getLogger().getRecentLogs(limit as number);

    return {
      count: recentLogs.length,
      logs: recentLogs.map((log) => ({
        timestamp: log.timestamp,
        level: log.level,
        message: log.message,
        context: log.context,
        error: log.error,
      })),
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('Failed to get logs', error as Error);

    return {
      error: errorMessage,
    };
  }
}

/**
 * Get repository statistics
 */
export async function diagnosticsRepoStats(
  args: { repo_id: string },
  db: DatabaseClient
): Promise<unknown> {
  const { repo_id } = args;
  logger.info('Repository stats requested', { repo_id });

  try {
    const repo = db.getRepo(repo_id);

    if (!repo) {
      return {
        error: `Repository not found: ${repo_id}`,
      };
    }

    // Get counts
    const files = db.getFilesByRepoId(repo_id);
    const fileIds = files.map((f) => f.file_id);

    let symbolCount = 0;
    let chunkCount = 0;

    for (const fileId of fileIds) {
      const symbols = db.getSymbolsByFile(fileId);
      const chunks = db.getChunksByFile(fileId);
      symbolCount += symbols.length;
      chunkCount += chunks.length;
    }

    // Get edge counts by type
    const importEdges = db.getEdgesByType(repo_id, 'import');
    const referenceEdges = db.getEdgesByType(repo_id, 'reference');

    // Get memory count
    const memories = db.getMemoriesByRepo(repo_id);

    return {
      repo_id,
      root_path: repo.root_path,
      origin_url: repo.origin_url,
      last_indexed_commit: repo.last_indexed_commit,
      last_indexed_at: repo.last_indexed_at
        ? new Date(repo.last_indexed_at * 1000).toISOString()
        : null,
      statistics: {
        files: files.length,
        symbols: symbolCount,
        chunks: chunkCount,
        import_edges: importEdges.length,
        reference_edges: referenceEdges.length,
        memories: memories.length,
      },
      languages: [...new Set(files.map((f) => f.language))],
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('Failed to get repo stats', error as Error, { repo_id });

    return {
      error: errorMessage,
    };
  }
}
