/**
 * Memory staleness detection
 *
 * Detects when memories reference files that have changed since the memory was created.
 */

import { DatabaseClient, Memory } from './storage/db.js';
import { getFileHash, getFileAtCommit } from './repo.js';
import { join } from 'path';

export interface StalenessInfo {
  is_stale: boolean;
  stale_files: string[];
  total_file_refs: number;
  changed_files_count: number;
  staleness_score: number; // 0.0 = fresh, 1.0 = completely stale
}

/**
 * Check if a memory is stale by comparing file hashes
 *
 * A memory is stale if any of its referenced files have changed
 * since the memory's commit.
 */
export function checkMemoryStaleness(
  memory: Memory,
  repoPath: string,
  currentCommit: string
): StalenessInfo {
  // Parse file refs
  const fileRefs = memory.file_refs ? JSON.parse(memory.file_refs) : [];

  if (fileRefs.length === 0) {
    // No file refs = can't be stale
    return {
      is_stale: false,
      stale_files: [],
      total_file_refs: 0,
      changed_files_count: 0,
      staleness_score: 0.0,
    };
  }

  // If commits match, memory is fresh
  if (memory.commit_hash === currentCommit) {
    return {
      is_stale: false,
      stale_files: [],
      total_file_refs: fileRefs.length,
      changed_files_count: 0,
      staleness_score: 0.0,
    };
  }

  // Check each file ref
  const staleFiles: string[] = [];

  for (const filePath of fileRefs) {
    const fullPath = join(repoPath, filePath);

    // Get current file hash
    const currentHash = getFileHash(fullPath);

    // Get file hash at memory's commit
    const fileAtCommit = getFileAtCommit(repoPath, filePath, memory.commit_hash);

    if (fileAtCommit === null) {
      // File existed at memory commit but doesn't exist now, or vice versa
      staleFiles.push(filePath);
      continue;
    }

    // Compare hashes
    const memoryHash = require('crypto')
      .createHash('sha256')
      .update(fileAtCommit)
      .digest('hex');

    if (currentHash !== memoryHash) {
      staleFiles.push(filePath);
    }
  }

  const stalenessScore = staleFiles.length / fileRefs.length;

  return {
    is_stale: staleFiles.length > 0,
    stale_files: staleFiles,
    total_file_refs: fileRefs.length,
    changed_files_count: staleFiles.length,
    staleness_score: stalenessScore,
  };
}

/**
 * Batch check staleness for multiple memories
 */
export function checkMultipleMemoriesStaleness(
  memories: Memory[],
  repoPath: string,
  currentCommit: string
): Map<number, StalenessInfo> {
  const results = new Map<number, StalenessInfo>();

  for (const memory of memories) {
    const staleness = checkMemoryStaleness(memory, repoPath, currentCommit);
    results.set(memory.memory_id, staleness);
  }

  return results;
}

/**
 * Compute adjusted score for a memory based on staleness
 *
 * Reduces the relevance score based on how stale the memory is.
 */
export function adjustScoreForStaleness(
  baseScore: number,
  stalenessInfo: StalenessInfo,
  penaltyFactor: number = 0.5
): number {
  if (!stalenessInfo.is_stale) {
    return baseScore;
  }

  // Apply penalty based on staleness score
  // staleness_score = 0.0 (fresh) to 1.0 (all files changed)
  // penalty = 1.0 (no penalty) to penaltyFactor (max penalty)
  const penalty = 1.0 - (stalenessInfo.staleness_score * (1.0 - penaltyFactor));

  return baseScore * penalty;
}

/**
 * Get memories with staleness information
 */
export function getMemoriesWithStaleness(
  db: DatabaseClient,
  repoId: string,
  repoPath: string,
  currentCommit: string,
  limit: number = 50
): Array<Memory & { staleness: StalenessInfo }> {
  const memories = db.getMemoriesByRepo(repoId, limit);

  return memories.map((memory) => ({
    ...memory,
    staleness: checkMemoryStaleness(memory, repoPath, currentCommit),
  }));
}

/**
 * Filter memories by staleness threshold
 */
export function filterByFreshness(
  memories: Array<Memory & { staleness: StalenessInfo }>,
  maxStalenessScore: number = 0.5
): Array<Memory & { staleness: StalenessInfo }> {
  return memories.filter((m) => m.staleness.staleness_score <= maxStalenessScore);
}
