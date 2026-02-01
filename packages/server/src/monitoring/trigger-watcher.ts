/**
 * Trigger File Watcher
 *
 * Monitors trigger files created by git hooks and initiates
 * incremental re-indexing when changes are detected.
 */

import { watch, existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import { DatabaseClient } from '../storage/db.js';
import { IndexerClient } from '../indexer-client.js';
import { createIncrementalIndexer } from '../indexing/incremental.js';
import { getLogger } from './logger.js';

const logger = getLogger();

export class TriggerWatcher {
  private triggerDir: string;
  private db: DatabaseClient;
  private indexerClient: IndexerClient;
  private watching: boolean = false;
  private watcher: any;

  constructor(db: DatabaseClient, indexerClient: IndexerClient) {
    this.db = db;
    this.indexerClient = indexerClient;
    this.triggerDir = join(homedir(), '.bettercoder', 'triggers');

    // Ensure trigger directory exists
    if (!existsSync(this.triggerDir)) {
      mkdirSync(this.triggerDir, { recursive: true });
    }
  }

  /**
   * Start watching for trigger files
   */
  start(): void {
    if (this.watching) {
      logger.warn('Trigger watcher already running');
      return;
    }

    logger.info('Starting trigger file watcher', {
      trigger_dir: this.triggerDir,
    });

    // Process existing triggers on startup
    this.processExistingTriggers();

    // Watch for new trigger files
    try {
      this.watcher = watch(this.triggerDir, {}, (eventType, filename) => {
        if (eventType === 'rename' && filename && filename.endsWith('.trigger')) {
          const triggerPath = join(this.triggerDir, filename);

          // Small delay to ensure file is fully written
          setTimeout(() => {
            if (existsSync(triggerPath)) {
              this.processTriggerFile(triggerPath);
            }
          }, 100);
        }
      });

      this.watching = true;
      logger.info('Trigger watcher started successfully');
    } catch (error) {
      logger.error('Failed to start trigger watcher', { error });
    }
  }

  /**
   * Stop watching
   */
  stop(): void {
    if (this.watcher) {
      this.watcher.close();
      this.watching = false;
      logger.info('Trigger watcher stopped');
    }
  }

  /**
   * Process existing trigger files on startup
   */
  private processExistingTriggers(): void {
    try {
      const files = readdirSync(this.triggerDir);
      const triggerFiles = files.filter((f) => f.endsWith('.trigger'));

      if (triggerFiles.length > 0) {
        logger.info(`Processing ${triggerFiles.length} existing trigger files`);

        for (const filename of triggerFiles) {
          const triggerPath = join(this.triggerDir, filename);
          this.processTriggerFile(triggerPath);
        }
      }
    } catch (error) {
      logger.error('Error processing existing triggers', { error });
    }
  }

  /**
   * Process a single trigger file
   */
  private async processTriggerFile(triggerPath: string): Promise<void> {
    try {
      // Read trigger file content (contains commit hash)
      const commitHash = readFileSync(triggerPath, 'utf-8').trim();

      // Extract repo path from filename
      // Filename format: <repo-hash>.trigger
      const filename = triggerPath.split('/').pop()!;
      const repoHash = filename.replace('.trigger', '');

      logger.info('Processing trigger file', {
        trigger: filename,
        commit_hash: commitHash,
      });

      // Find repository by scanning database
      // (In production, maintain a hash -> repo_id mapping)
      const repos = this.db.getAllRepos();
      const repo = repos.find((r) => {
        // Simple hash matching - improve this in production
        const hash = this.hashRepoPath(r.root_path);
        return hash === repoHash;
      });

      if (!repo) {
        logger.warn('Repository not found for trigger', {
          trigger: filename,
          repo_hash: repoHash,
        });

        // Delete trigger file
        unlinkSync(triggerPath);
        return;
      }

      // Check if re-indexing needed
      if (repo.last_indexed_commit === commitHash) {
        logger.info('Repository already indexed at this commit', {
          repo_id: repo.repo_id,
          commit: commitHash,
        });

        // Delete trigger file
        unlinkSync(triggerPath);
        return;
      }

      // Trigger incremental indexing
      logger.info('Starting incremental re-indexing', {
        repo_id: repo.repo_id,
        repo_path: repo.root_path,
        from_commit: repo.last_indexed_commit,
        to_commit: commitHash,
      });

      const incrementalIndexer = createIncrementalIndexer(
        this.db,
        this.indexerClient,
        repo.repo_id,
        repo.root_path
      );

      // Run in background
      incrementalIndexer
        .indexChanges(repo.last_indexed_commit || 'HEAD~1')
        .then((result) => {
          logger.info('Incremental indexing completed', {
            repo_id: repo.repo_id,
            files_processed: result.files_processed,
            files_added: result.files_added,
            files_modified: result.files_modified,
            files_deleted: result.files_deleted,
            symbols_added: result.symbols_added,
            symbols_deleted: result.symbols_deleted,
            chunks_added: result.chunks_added,
            chunks_deleted: result.chunks_deleted,
            duration_ms: result.duration_ms,
          });

          // Delete trigger file after successful processing
          try {
            unlinkSync(triggerPath);
          } catch (e) {
            // Ignore if already deleted
          }
        })
        .catch((error) => {
          logger.error('Incremental indexing failed', {
            repo_id: repo.repo_id,
            error: error.message,
          });

          // Keep trigger file for retry
        });
    } catch (error) {
      logger.error('Error processing trigger file', {
        trigger_path: triggerPath,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * Hash a repository path (same logic as git hook)
   */
  private hashRepoPath(repoPath: string): string {
    // Simple hash for demo - in production use crypto.createHash
    const crypto = require('crypto');
    return crypto.createHash('md5').update(repoPath).digest('hex');
  }
}

/**
 * Create and start trigger watcher
 */
export function startTriggerWatcher(
  db: DatabaseClient,
  indexerClient: IndexerClient
): TriggerWatcher {
  const watcher = new TriggerWatcher(db, indexerClient);
  watcher.start();
  return watcher;
}
