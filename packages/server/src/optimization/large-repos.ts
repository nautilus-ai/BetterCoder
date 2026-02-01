/**
 * Large Repository Optimizations
 *
 * Strategies for handling large repositories efficiently:
 * - Lazy loading
 * - Pagination
 * - Streaming results
 * - Smart caching
 * - Incremental operations
 */

import { DatabaseClient } from '../storage/db.js';
import { getLogger } from '../monitoring/logger.js';

const logger = getLogger().child({ component: 'optimization' });

/**
 * Paginated query results
 */
export interface PaginatedResults<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  has_more: boolean;
}

/**
 * Optimize symbol search for large repos
 */
export function optimizedSymbolSearch(
  db: DatabaseClient,
  repoId: string,
  query: string,
  options: {
    limit?: number;
    offset?: number;
    file_filter?: string[];
  } = {}
): PaginatedResults<any> {
  const limit = options.limit || 50;
  const offset = options.offset || 0;

  // Use indexed queries for performance
  const symbols = db.findSymbolByName(repoId, query);

  // Filter by files if specified
  let filtered = symbols;
  if (options.file_filter && options.file_filter.length > 0) {
    const fileIds = new Set(
      options.file_filter
        .map((path) => db.getFileByPath(repoId, path)?.file_id)
        .filter((id) => id !== undefined) as number[]
    );

    filtered = symbols.filter((s) => fileIds.has(s.file_id));
  }

  const total = filtered.length;
  const items = filtered.slice(offset, offset + limit);

  return {
    items,
    total,
    page: Math.floor(offset / limit) + 1,
    page_size: limit,
    has_more: offset + limit < total,
  };
}

/**
 * Stream large result sets
 */
export async function* streamSymbols(
  db: DatabaseClient,
  repoId: string,
  batchSize = 100
): AsyncGenerator<any[]> {
  let offset = 0;

  while (true) {
    // Query batch
    const batch = db.findSymbolByName(repoId, '%'); // Get all (using LIKE)

    if (batch.length === 0) {
      break;
    }

    const batchSlice = batch.slice(offset, offset + batchSize);
    if (batchSlice.length === 0) {
      break;
    }

    yield batchSlice;

    offset += batchSize;

    if (offset >= batch.length) {
      break;
    }
  }
}

/**
 * Smart cache for frequently accessed data
 */
export class LRUCache<K, V> {
  private cache: Map<K, { value: V; timestamp: number }> = new Map();
  private maxSize: number;
  private ttl: number; // Time to live in ms

  constructor(maxSize = 1000, ttl = 5 * 60 * 1000) {
    this.maxSize = maxSize;
    this.ttl = ttl;
  }

  get(key: K): V | undefined {
    const entry = this.cache.get(key);

    if (!entry) {
      return undefined;
    }

    // Check if expired
    if (Date.now() - entry.timestamp > this.ttl) {
      this.cache.delete(key);
      return undefined;
    }

    // Move to end (most recently used)
    this.cache.delete(key);
    this.cache.set(key, entry);

    return entry.value;
  }

  set(key: K, value: V): void {
    // Remove if exists (to update position)
    if (this.cache.has(key)) {
      this.cache.delete(key);
    }

    // Evict oldest if at max size
    if (this.cache.size >= this.maxSize) {
      const firstKey = this.cache.keys().next().value;
      this.cache.delete(firstKey);
    }

    this.cache.set(key, { value, timestamp: Date.now() });
  }

  has(key: K): boolean {
    return this.get(key) !== undefined;
  }

  clear(): void {
    this.cache.clear();
  }

  size(): number {
    return this.cache.size;
  }
}

/**
 * Incremental file processing
 */
export class FileProcessor {
  private processed: Set<string> = new Set();
  private queue: string[] = [];
  private batchSize: number;

  constructor(batchSize = 10) {
    this.batchSize = batchSize;
  }

  addFiles(files: string[]): void {
    for (const file of files) {
      if (!this.processed.has(file)) {
        this.queue.push(file);
      }
    }
  }

  hasNext(): boolean {
    return this.queue.length > 0;
  }

  nextBatch(): string[] {
    const batch = this.queue.splice(0, this.batchSize);

    for (const file of batch) {
      this.processed.add(file);
    }

    return batch;
  }

  reset(): void {
    this.processed.clear();
    this.queue = [];
  }

  getProgress(): { processed: number; remaining: number; total: number } {
    return {
      processed: this.processed.size,
      remaining: this.queue.length,
      total: this.processed.size + this.queue.length,
    };
  }
}

/**
 * Database query optimization hints
 */
export class QueryOptimizer {
  private db: DatabaseClient;

  constructor(db: DatabaseClient) {
    this.db = db;
  }

  /**
   * Warm up frequently used indexes
   */
  warmupIndexes(repoId: string): void {
    logger.info('Warming up database indexes', { repo_id: repoId });

    // Run queries that will populate SQLite's query planner cache
    try {
      this.db.getRepo(repoId);
      this.db.getFilesByRepoId(repoId);
      this.db.findSymbolByName(repoId, 'test');
      this.db.getEdgesByType(repoId, 'import');

      logger.info('Index warmup complete');
    } catch (error) {
      logger.warn('Index warmup failed', { error });
    }
  }

  /**
   * Analyze database statistics for query optimization
   */
  analyzeDatabase(): void {
    logger.info('Analyzing database statistics');

    // SQLite ANALYZE command helps the query planner
    try {
      this.db['db'].exec('ANALYZE');
      logger.info('Database analysis complete');
    } catch (error) {
      logger.warn('Database analysis failed', { error });
    }
  }

  /**
   * Vacuum database to reclaim space and optimize
   */
  vacuumDatabase(): void {
    logger.info('Vacuuming database');

    try {
      this.db['db'].exec('VACUUM');
      logger.info('Database vacuum complete');
    } catch (error) {
      logger.warn('Database vacuum failed', { error });
    }
  }
}

/**
 * Memory-efficient large file handling
 */
export class ChunkedFileReader {
  private chunkSize: number;

  constructor(chunkSize = 64 * 1024) {
    // 64KB chunks
    this.chunkSize = chunkSize;
  }

  async* readInChunks(filePath: string): AsyncGenerator<string> {
    const fs = require('fs');
    const stream = fs.createReadStream(filePath, {
      encoding: 'utf-8',
      highWaterMark: this.chunkSize,
    });

    for await (const chunk of stream) {
      yield chunk;
    }
  }

  async processLargeFile(
    filePath: string,
    processor: (chunk: string) => void | Promise<void>
  ): Promise<void> {
    for await (const chunk of this.readInChunks(filePath)) {
      await processor(chunk);
    }
  }
}

/**
 * Batch operations for better throughput
 */
export class BatchOperator {
  private operations: Array<() => Promise<any>> = [];
  private batchSize: number;

  constructor(batchSize = 50) {
    this.batchSize = batchSize;
  }

  add(operation: () => Promise<any>): void {
    this.operations.push(operation);
  }

  async execute(): Promise<any[]> {
    const results: any[] = [];

    // Process in batches to avoid overwhelming resources
    for (let i = 0; i < this.operations.length; i += this.batchSize) {
      const batch = this.operations.slice(i, i + this.batchSize);

      const batchResults = await Promise.allSettled(batch.map((op) => op()));

      for (const result of batchResults) {
        if (result.status === 'fulfilled') {
          results.push(result.value);
        } else {
          logger.warn('Batch operation failed', { error: result.reason });
          results.push(null);
        }
      }

      // Small delay between batches to prevent CPU saturation
      if (i + this.batchSize < this.operations.length) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }

    return results;
  }

  clear(): void {
    this.operations = [];
  }

  size(): number {
    return this.operations.length;
  }
}

/**
 * Throttle expensive operations
 */
export class RateLimiter {
  private queue: Array<() => Promise<any>> = [];
  private running = 0;
  private maxConcurrent: number;

  constructor(maxConcurrent = 5) {
    this.maxConcurrent = maxConcurrent;
  }

  async execute<T>(operation: () => Promise<T>): Promise<T> {
    // Wait if at max concurrency
    while (this.running >= this.maxConcurrent) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    this.running++;

    try {
      return await operation();
    } finally {
      this.running--;
    }
  }

  getCurrentLoad(): number {
    return this.running;
  }

  getMaxLoad(): number {
    return this.maxConcurrent;
  }
}

/**
 * Optimization strategies manager
 */
export class OptimizationManager {
  private db: DatabaseClient;
  private queryCache: LRUCache<string, any>;
  private queryOptimizer: QueryOptimizer;
  private rateLimiter: RateLimiter;

  constructor(db: DatabaseClient, config?: { cacheSize?: number; maxConcurrent?: number }) {
    this.db = db;
    this.queryCache = new LRUCache(config?.cacheSize || 1000);
    this.queryOptimizer = new QueryOptimizer(db);
    this.rateLimiter = new RateLimiter(config?.maxConcurrent || 10);
  }

  /**
   * Initialize optimizations for a repository
   */
  async initializeForRepo(repoId: string): Promise<void> {
    logger.info('Initializing optimizations for repository', { repo_id: repoId });

    // Warm up indexes
    this.queryOptimizer.warmupIndexes(repoId);

    // Analyze database if needed
    const repo = this.db.getRepo(repoId);
    if (repo && !repo.last_indexed_at) {
      this.queryOptimizer.analyzeDatabase();
    }

    logger.info('Optimizations initialized');
  }

  /**
   * Cached query execution
   */
  async cachedQuery<T>(key: string, query: () => T): Promise<T> {
    // Check cache
    const cached = this.queryCache.get(key);
    if (cached !== undefined) {
      logger.debug('Cache hit', { key });
      return cached;
    }

    // Execute query
    logger.debug('Cache miss', { key });
    const result = query();

    // Cache result
    this.queryCache.set(key, result);

    return result;
  }

  /**
   * Rate-limited operation
   */
  async throttledOperation<T>(operation: () => Promise<T>): Promise<T> {
    return this.rateLimiter.execute(operation);
  }

  /**
   * Get optimization stats
   */
  getStats(): {
    cache_size: number;
    current_load: number;
    max_load: number;
  } {
    return {
      cache_size: this.queryCache.size(),
      current_load: this.rateLimiter.getCurrentLoad(),
      max_load: this.rateLimiter.getMaxLoad(),
    };
  }

  /**
   * Periodic maintenance
   */
  async performMaintenance(): Promise<void> {
    logger.info('Performing database maintenance');

    // Clear expired cache entries
    this.queryCache.clear();

    // Analyze database statistics
    this.queryOptimizer.analyzeDatabase();

    // Vacuum if needed (should be done sparingly)
    // this.queryOptimizer.vacuumDatabase();

    logger.info('Maintenance complete');
  }
}
