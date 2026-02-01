/**
 * Git Diff Watcher
 *
 * Monitors git repository for changes and returns list of modified files.
 * Used for incremental indexing - only re-index files that changed.
 */

import { execSync } from 'child_process';
import { existsSync, statSync, watch, FSWatcher } from 'fs';
import { join, relative } from 'path';
import { EventEmitter } from 'events';

export interface GitChange {
  file_path: string;
  change_type: 'added' | 'modified' | 'deleted' | 'renamed';
  old_path?: string; // For renames
}

export interface DiffResult {
  changed_files: GitChange[];
  commit_from: string | null;
  commit_to: string | null;
}

export class GitWatcher extends EventEmitter {
  private rootPath: string;
  private watcher: FSWatcher | null = null;
  private debounceTimer: NodeJS.Timeout | null = null;
  private readonly debounceMs = 1000; // Wait 1s after last change

  constructor(rootPath: string) {
    super();
    this.rootPath = rootPath;

    if (!this.isGitRepo()) {
      throw new Error(`Not a git repository: ${rootPath}`);
    }
  }

  /**
   * Check if directory is a git repository
   */
  private isGitRepo(): boolean {
    try {
      const gitDir = join(this.rootPath, '.git');
      return existsSync(gitDir) && statSync(gitDir).isDirectory();
    } catch {
      return false;
    }
  }

  /**
   * Get current HEAD commit hash
   */
  getCurrentCommit(): string | null {
    try {
      return execSync('git rev-parse HEAD', {
        cwd: this.rootPath,
        encoding: 'utf-8',
      }).trim();
    } catch {
      return null;
    }
  }

  /**
   * Get diff between two commits
   * If toCommit is null, diff against working tree
   */
  getDiff(fromCommit: string, toCommit: string | null = null): DiffResult {
    const changes: GitChange[] = [];

    try {
      // Git diff command
      const diffTarget = toCommit || 'HEAD';
      const cmd = `git diff --name-status ${fromCommit} ${diffTarget}`;

      const output = execSync(cmd, {
        cwd: this.rootPath,
        encoding: 'utf-8',
      }).trim();

      if (!output) {
        return {
          changed_files: [],
          commit_from: fromCommit,
          commit_to: toCommit,
        };
      }

      // Parse diff output
      const lines = output.split('\n');
      for (const line of lines) {
        const parts = line.split('\t');
        const status = parts[0];
        const filePath = parts[1];

        if (status.startsWith('A')) {
          changes.push({ file_path: filePath, change_type: 'added' });
        } else if (status.startsWith('M')) {
          changes.push({ file_path: filePath, change_type: 'modified' });
        } else if (status.startsWith('D')) {
          changes.push({ file_path: filePath, change_type: 'deleted' });
        } else if (status.startsWith('R')) {
          // Renamed: R100	old_path	new_path
          const oldPath = parts[1];
          const newPath = parts[2];
          changes.push({
            file_path: newPath,
            change_type: 'renamed',
            old_path: oldPath,
          });
        }
      }

      return {
        changed_files: changes,
        commit_from: fromCommit,
        commit_to: toCommit,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to get git diff: ${errorMessage}`);
    }
  }

  /**
   * Get all uncommitted changes (working tree + staged)
   */
  getUncommittedChanges(): GitChange[] {
    const changes: GitChange[] = [];

    try {
      // Get working tree + staged changes
      const output = execSync('git status --porcelain', {
        cwd: this.rootPath,
        encoding: 'utf-8',
      }).trim();

      if (!output) {
        return [];
      }

      const lines = output.split('\n');
      for (const line of lines) {
        if (!line) continue;

        const status = line.substring(0, 2);
        const filePath = line.substring(3);

        // Parse status codes
        // ' M' = modified in working tree
        // 'M ' = modified in index
        // 'A ' = added to index
        // 'D ' = deleted in index
        // '??' = untracked
        // 'R ' = renamed

        if (status.includes('A') || status === '??') {
          changes.push({ file_path: filePath, change_type: 'added' });
        } else if (status.includes('M')) {
          changes.push({ file_path: filePath, change_type: 'modified' });
        } else if (status.includes('D')) {
          changes.push({ file_path: filePath, change_type: 'deleted' });
        } else if (status.includes('R')) {
          // For renames, git status shows both old and new paths
          const parts = filePath.split(' -> ');
          if (parts.length === 2) {
            changes.push({
              file_path: parts[1],
              change_type: 'renamed',
              old_path: parts[0],
            });
          }
        }
      }

      return changes;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to get uncommitted changes: ${errorMessage}`);
    }
  }

  /**
   * Get changes since last indexed commit
   */
  getChangesSinceCommit(lastIndexedCommit: string): DiffResult {
    const currentCommit = this.getCurrentCommit();

    if (!currentCommit) {
      throw new Error('Could not determine current commit');
    }

    // Get committed changes
    const committedDiff = this.getDiff(lastIndexedCommit, currentCommit);

    // Get uncommitted changes
    const uncommittedChanges = this.getUncommittedChanges();

    // Merge both
    const allChanges = [...committedDiff.changed_files, ...uncommittedChanges];

    // Deduplicate by file path
    const uniqueChanges = new Map<string, GitChange>();
    for (const change of allChanges) {
      uniqueChanges.set(change.file_path, change);
    }

    return {
      changed_files: Array.from(uniqueChanges.values()),
      commit_from: lastIndexedCommit,
      commit_to: currentCommit,
    };
  }

  /**
   * Start watching repository for file changes
   * Emits 'change' event with list of changed files
   */
  startWatching(): void {
    if (this.watcher) {
      throw new Error('Already watching repository');
    }

    // Watch entire repository directory
    this.watcher = watch(
      this.rootPath,
      { recursive: true },
      (eventType, filename) => {
        if (!filename) return;

        // Ignore .git directory changes
        if (filename.startsWith('.git/')) return;

        // Debounce: wait for changes to settle
        if (this.debounceTimer) {
          clearTimeout(this.debounceTimer);
        }

        this.debounceTimer = setTimeout(() => {
          this.emitChanges();
        }, this.debounceMs);
      }
    );
  }

  /**
   * Stop watching repository
   */
  stopWatching(): void {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  /**
   * Emit change event with current uncommitted changes
   */
  private emitChanges(): void {
    try {
      const changes = this.getUncommittedChanges();

      if (changes.length > 0) {
        this.emit('change', changes);
      }
    } catch (error) {
      this.emit('error', error);
    }
  }

  /**
   * Filter changes to include only source code files
   */
  filterSourceFiles(changes: GitChange[], extensions: string[]): GitChange[] {
    return changes.filter((change) => {
      const ext = change.file_path.split('.').pop()?.toLowerCase();
      return ext && extensions.includes(ext);
    });
  }

  /**
   * Get list of all tracked files in repo
   */
  getAllTrackedFiles(): string[] {
    try {
      const output = execSync('git ls-files', {
        cwd: this.rootPath,
        encoding: 'utf-8',
      }).trim();

      if (!output) {
        return [];
      }

      return output.split('\n');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to get tracked files: ${errorMessage}`);
    }
  }
}

/**
 * Helper function to create a GitWatcher instance
 */
export function createGitWatcher(rootPath: string): GitWatcher {
  return new GitWatcher(rootPath);
}
