/**
 * LSP Response Cache
 *
 * Caches LSP responses keyed by file path, content hash, method, and position.
 * Uses database for persistence and LRU eviction.
 */

import { DatabaseClient } from '../storage/db.js';
import { getFileHash } from '../repo.js';

export interface CachedLSPResponse {
  response: unknown;
  cached_at: Date;
  access_count: number;
}

export class LSPCache {
  private db: DatabaseClient;
  private memoryCache: Map<string, CachedLSPResponse> = new Map();
  private readonly maxMemoryCacheSize: number;

  constructor(db: DatabaseClient, maxMemoryCacheSize = 500) {
    this.db = db;
    this.maxMemoryCacheSize = maxMemoryCacheSize;
  }

  /**
   * Get cached response
   */
  get(
    repoId: string,
    filePath: string,
    fileContent: string,
    method: string,
    position?: { line: number; character: number }
  ): unknown | null {
    const contentHash = this.hashContent(fileContent);
    const cacheKey = this.getCacheKey(repoId, filePath, contentHash, method, position);

    // Check memory cache first
    const memCached = this.memoryCache.get(cacheKey);
    if (memCached) {
      memCached.access_count++;
      return memCached.response;
    }

    // Check database cache
    const dbCached = this.db.getLSPCache(
      repoId,
      filePath,
      contentHash,
      method,
      position?.line,
      position?.character
    );

    if (dbCached) {
      const response = JSON.parse(dbCached.response);

      // Add to memory cache
      this.memoryCache.set(cacheKey, {
        response,
        cached_at: new Date(dbCached.created_at * 1000),
        access_count: dbCached.access_count,
      });

      // Evict if memory cache is too large
      this.evictIfNeeded();

      return response;
    }

    return null;
  }

  /**
   * Set cached response
   */
  set(
    repoId: string,
    filePath: string,
    fileContent: string,
    method: string,
    response: unknown,
    position?: { line: number; character: number }
  ): void {
    const contentHash = this.hashContent(fileContent);
    const cacheKey = this.getCacheKey(repoId, filePath, contentHash, method, position);

    // Add to memory cache
    this.memoryCache.set(cacheKey, {
      response,
      cached_at: new Date(),
      access_count: 1,
    });

    // Evict if needed
    this.evictIfNeeded();

    // Add to database cache
    this.db.upsertLSPCache({
      repo_id: repoId,
      file_path: filePath,
      content_hash: contentHash,
      method,
      position_line: position?.line ?? null,
      position_char: position?.character ?? null,
      response: JSON.stringify(response),
    });
  }

  /**
   * Invalidate cache for a file
   */
  invalidateFile(repoId: string, filePath: string): void {
    // Remove from memory cache
    const keysToDelete: string[] = [];
    for (const [key, _] of this.memoryCache) {
      if (key.includes(filePath)) {
        keysToDelete.push(key);
      }
    }
    keysToDelete.forEach((key) => this.memoryCache.delete(key));

    // Database cache will naturally expire when file content changes
    // (content hash won't match)
  }

  /**
   * Clear all cached responses
   */
  clear(): void {
    this.memoryCache.clear();
  }

  /**
   * Get cache statistics
   */
  getStats(): {
    memory_cache_size: number;
    memory_cache_max: number;
    total_db_entries: number;
  } {
    // Count total DB entries (this is a simplified version)
    // In production, you'd query the database
    return {
      memory_cache_size: this.memoryCache.size,
      memory_cache_max: this.maxMemoryCacheSize,
      total_db_entries: 0, // Would need DB query
    };
  }

  /**
   * Clean old cache entries from database
   */
  cleanOldEntries(maxAgeSeconds = 7 * 24 * 60 * 60): void {
    this.db.cleanOldLSPCache(maxAgeSeconds);
  }

  /**
   * Hash file content
   */
  private hashContent(content: string): string {
    const crypto = require('crypto');
    return crypto.createHash('sha256').update(content).digest('hex').substring(0, 16);
  }

  /**
   * Generate cache key
   */
  private getCacheKey(
    repoId: string,
    filePath: string,
    contentHash: string,
    method: string,
    position?: { line: number; character: number }
  ): string {
    const posKey = position ? `${position.line}:${position.character}` : 'none';
    return `${repoId}:${filePath}:${contentHash}:${method}:${posKey}`;
  }

  /**
   * Evict least recently used entries if cache is too large
   */
  private evictIfNeeded(): void {
    if (this.memoryCache.size <= this.maxMemoryCacheSize) {
      return;
    }

    // Find entries with lowest access count
    const entries = Array.from(this.memoryCache.entries());
    entries.sort((a, b) => a[1].access_count - b[1].access_count);

    // Remove bottom 20%
    const toRemove = Math.floor(this.maxMemoryCacheSize * 0.2);
    for (let i = 0; i < toRemove && i < entries.length; i++) {
      this.memoryCache.delete(entries[i][0]);
    }
  }
}

// Global cache instance
let globalCache: LSPCache | null = null;

export function getLSPCache(db: DatabaseClient): LSPCache {
  if (!globalCache) {
    globalCache = new LSPCache(db);
  }
  return globalCache;
}
