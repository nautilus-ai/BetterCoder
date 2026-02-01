/**
 * Performance Monitoring System
 *
 * Tracks metrics for tool calls, indexing operations, and system health.
 * Provides insights for optimization and debugging.
 */

import { getLogger } from './logger.js';

const logger = getLogger();

export interface MetricSnapshot {
  timestamp: number;
  value: number;
}

export interface ToolMetrics {
  tool_name: string;
  call_count: number;
  total_duration_ms: number;
  avg_duration_ms: number;
  min_duration_ms: number;
  max_duration_ms: number;
  error_count: number;
  success_rate: number;
  last_called_at: number | null;
}

export interface SystemMetrics {
  uptime_ms: number;
  total_requests: number;
  active_requests: number;
  memory_usage_mb: number;
  cache_hit_rate: number;
}

export interface IndexingMetrics {
  files_indexed: number;
  symbols_extracted: number;
  chunks_created: number;
  embeddings_generated: number;
  avg_file_indexing_time_ms: number;
}

class PerformanceMonitor {
  private toolMetrics: Map<string, {
    count: number;
    total_duration: number;
    min_duration: number;
    max_duration: number;
    errors: number;
    last_called: number | null;
  }> = new Map();

  private activeTimers: Map<string, number> = new Map();
  private startTime: number = Date.now();
  private totalRequests = 0;
  private activeRequests = 0;

  // Indexing metrics
  private indexingStats = {
    files_indexed: 0,
    symbols_extracted: 0,
    chunks_created: 0,
    embeddings_generated: 0,
    total_indexing_time: 0,
  };

  // Cache metrics
  private cacheStats = {
    hits: 0,
    misses: 0,
  };

  /**
   * Start timing a tool call
   */
  startToolCall(toolName: string): string {
    const timerId = `${toolName}_${Date.now()}_${Math.random()}`;
    this.activeTimers.set(timerId, Date.now());
    this.totalRequests++;
    this.activeRequests++;

    logger.debug('Tool call started', { tool: toolName, timer_id: timerId });

    return timerId;
  }

  /**
   * End timing a tool call
   */
  endToolCall(timerId: string, toolName: string, success = true): number {
    const startTime = this.activeTimers.get(timerId);

    if (!startTime) {
      logger.warn('Timer not found', { timer_id: timerId, tool: toolName });
      return 0;
    }

    const duration = Date.now() - startTime;
    this.activeTimers.delete(timerId);
    this.activeRequests--;

    // Update metrics
    const metrics = this.toolMetrics.get(toolName) || {
      count: 0,
      total_duration: 0,
      min_duration: Infinity,
      max_duration: 0,
      errors: 0,
      last_called: null,
    };

    metrics.count++;
    metrics.total_duration += duration;
    metrics.min_duration = Math.min(metrics.min_duration, duration);
    metrics.max_duration = Math.max(metrics.max_duration, duration);
    metrics.last_called = Date.now();

    if (!success) {
      metrics.errors++;
    }

    this.toolMetrics.set(toolName, metrics);

    logger.debug('Tool call completed', {
      tool: toolName,
      duration_ms: duration,
      success,
    });

    return duration;
  }

  /**
   * Record a tool call error
   */
  recordToolError(toolName: string): void {
    const metrics = this.toolMetrics.get(toolName);
    if (metrics) {
      metrics.errors++;
      this.toolMetrics.set(toolName, metrics);
    }

    logger.warn('Tool call error recorded', { tool: toolName });
  }

  /**
   * Get metrics for a specific tool
   */
  getToolMetrics(toolName: string): ToolMetrics | null {
    const metrics = this.toolMetrics.get(toolName);

    if (!metrics) {
      return null;
    }

    const avg_duration = metrics.count > 0 ? metrics.total_duration / metrics.count : 0;
    const success_rate = metrics.count > 0 ? (metrics.count - metrics.errors) / metrics.count : 1.0;

    return {
      tool_name: toolName,
      call_count: metrics.count,
      total_duration_ms: metrics.total_duration,
      avg_duration_ms: Math.round(avg_duration),
      min_duration_ms: metrics.min_duration === Infinity ? 0 : metrics.min_duration,
      max_duration_ms: metrics.max_duration,
      error_count: metrics.errors,
      success_rate: Math.round(success_rate * 100) / 100,
      last_called_at: metrics.last_called,
    };
  }

  /**
   * Get metrics for all tools
   */
  getAllToolMetrics(): ToolMetrics[] {
    const allMetrics: ToolMetrics[] = [];

    for (const toolName of this.toolMetrics.keys()) {
      const metrics = this.getToolMetrics(toolName);
      if (metrics) {
        allMetrics.push(metrics);
      }
    }

    return allMetrics.sort((a, b) => b.call_count - a.call_count);
  }

  /**
   * Get system metrics
   */
  getSystemMetrics(): SystemMetrics {
    const memoryUsage = process.memoryUsage();
    const cacheHitRate =
      this.cacheStats.hits + this.cacheStats.misses > 0
        ? this.cacheStats.hits / (this.cacheStats.hits + this.cacheStats.misses)
        : 0;

    return {
      uptime_ms: Date.now() - this.startTime,
      total_requests: this.totalRequests,
      active_requests: this.activeRequests,
      memory_usage_mb: Math.round(memoryUsage.heapUsed / 1024 / 1024),
      cache_hit_rate: Math.round(cacheHitRate * 100) / 100,
    };
  }

  /**
   * Get indexing metrics
   */
  getIndexingMetrics(): IndexingMetrics {
    const avgTime =
      this.indexingStats.files_indexed > 0
        ? this.indexingStats.total_indexing_time / this.indexingStats.files_indexed
        : 0;

    return {
      files_indexed: this.indexingStats.files_indexed,
      symbols_extracted: this.indexingStats.symbols_extracted,
      chunks_created: this.indexingStats.chunks_created,
      embeddings_generated: this.indexingStats.embeddings_generated,
      avg_file_indexing_time_ms: Math.round(avgTime),
    };
  }

  /**
   * Record indexing stats
   */
  recordIndexing(
    filesIndexed: number,
    symbolsExtracted: number,
    chunksCreated: number,
    embeddingsGenerated: number,
    durationMs: number
  ): void {
    this.indexingStats.files_indexed += filesIndexed;
    this.indexingStats.symbols_extracted += symbolsExtracted;
    this.indexingStats.chunks_created += chunksCreated;
    this.indexingStats.embeddings_generated += embeddingsGenerated;
    this.indexingStats.total_indexing_time += durationMs;

    logger.info('Indexing stats recorded', {
      files: filesIndexed,
      symbols: symbolsExtracted,
      chunks: chunksCreated,
      duration_ms: durationMs,
    });
  }

  /**
   * Record cache hit
   */
  recordCacheHit(): void {
    this.cacheStats.hits++;
  }

  /**
   * Record cache miss
   */
  recordCacheMiss(): void {
    this.cacheStats.misses++;
  }

  /**
   * Get cache statistics
   */
  getCacheStats(): { hits: number; misses: number; hit_rate: number } {
    const total = this.cacheStats.hits + this.cacheStats.misses;
    const hitRate = total > 0 ? this.cacheStats.hits / total : 0;

    return {
      hits: this.cacheStats.hits,
      misses: this.cacheStats.misses,
      hit_rate: Math.round(hitRate * 100) / 100,
    };
  }

  /**
   * Get comprehensive performance report
   */
  getPerformanceReport(): {
    system: SystemMetrics;
    tools: ToolMetrics[];
    indexing: IndexingMetrics;
    cache: { hits: number; misses: number; hit_rate: number };
  } {
    return {
      system: this.getSystemMetrics(),
      tools: this.getAllToolMetrics(),
      indexing: this.getIndexingMetrics(),
      cache: this.getCacheStats(),
    };
  }

  /**
   * Reset all metrics
   */
  reset(): void {
    this.toolMetrics.clear();
    this.activeTimers.clear();
    this.totalRequests = 0;
    this.activeRequests = 0;
    this.indexingStats = {
      files_indexed: 0,
      symbols_extracted: 0,
      chunks_created: 0,
      embeddings_generated: 0,
      total_indexing_time: 0,
    };
    this.cacheStats = {
      hits: 0,
      misses: 0,
    };
    this.startTime = Date.now();

    logger.info('Performance metrics reset');
  }

  /**
   * Log performance summary
   */
  logSummary(): void {
    const report = this.getPerformanceReport();

    logger.info('=== Performance Summary ===');
    logger.info(`Uptime: ${Math.round(report.system.uptime_ms / 1000)}s`);
    logger.info(`Total Requests: ${report.system.total_requests}`);
    logger.info(`Active Requests: ${report.system.active_requests}`);
    logger.info(`Memory Usage: ${report.system.memory_usage_mb}MB`);
    logger.info(`Cache Hit Rate: ${(report.cache.hit_rate * 100).toFixed(1)}%`);

    logger.info('\n=== Tool Performance ===');
    for (const tool of report.tools.slice(0, 10)) {
      logger.info(
        `${tool.tool_name}: ${tool.call_count} calls, ` +
          `avg ${tool.avg_duration_ms}ms, ` +
          `success ${(tool.success_rate * 100).toFixed(1)}%`
      );
    }

    if (report.indexing.files_indexed > 0) {
      logger.info('\n=== Indexing Performance ===');
      logger.info(`Files Indexed: ${report.indexing.files_indexed}`);
      logger.info(`Symbols Extracted: ${report.indexing.symbols_extracted}`);
      logger.info(`Chunks Created: ${report.indexing.chunks_created}`);
      logger.info(`Avg File Indexing Time: ${report.indexing.avg_file_indexing_time_ms}ms`);
    }
  }
}

/**
 * Helper function to measure execution time
 */
export async function measureAsync<T>(
  fn: () => Promise<T>,
  label: string
): Promise<{ result: T; duration: number }> {
  const start = Date.now();
  try {
    const result = await fn();
    const duration = Date.now() - start;
    logger.debug(`${label} completed`, { duration_ms: duration });
    return { result, duration };
  } catch (error) {
    const duration = Date.now() - start;
    logger.error(`${label} failed`, error as Error, { duration_ms: duration });
    throw error;
  }
}

/**
 * Helper function to measure sync execution time
 */
export function measure<T>(fn: () => T, label: string): { result: T; duration: number } {
  const start = Date.now();
  try {
    const result = fn();
    const duration = Date.now() - start;
    logger.debug(`${label} completed`, { duration_ms: duration });
    return { result, duration };
  } catch (error) {
    const duration = Date.now() - start;
    logger.error(`${label} failed`, error as Error, { duration_ms: duration });
    throw error;
  }
}

/**
 * Singleton monitor instance
 */
let defaultMonitor: PerformanceMonitor | null = null;

export function getPerformanceMonitor(): PerformanceMonitor {
  if (!defaultMonitor) {
    defaultMonitor = new PerformanceMonitor();
  }
  return defaultMonitor;
}

export function setPerformanceMonitor(monitor: PerformanceMonitor): void {
  defaultMonitor = monitor;
}

export { PerformanceMonitor };
