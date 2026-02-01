import { createHash } from 'crypto';
import { execSync } from 'child_process';
import { existsSync, realpathSync, readFileSync } from 'fs';
import { join } from 'path';

export interface RepoInfo {
  repo_id: string;
  root_path: string;
  origin_url: string | null;
  current_commit: string | null;
  is_dirty: boolean;
  dirty_hash: string | null;
}

/**
 * Compute stable repository identifier from root path and origin URL
 */
export function computeRepoId(rootPath: string, originUrl: string | null): string {
  const canonicalPath = existsSync(rootPath) ? realpathSync(rootPath) : rootPath;
  const data = `${canonicalPath}:${originUrl || ''}`;
  return createHash('sha256').update(data).digest('hex').substring(0, 16);
}

/**
 * Get git origin URL for a repository
 */
export function getOriginUrl(rootPath: string): string | null {
  try {
    const url = execSync('git config --get remote.origin.url', {
      cwd: rootPath,
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
    }).trim();
    return url || null;
  } catch {
    return null;
  }
}

/**
 * Get current git commit hash
 */
export function getCurrentCommit(rootPath: string): string | null {
  try {
    const commit = execSync('git rev-parse HEAD', {
      cwd: rootPath,
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
    }).trim();
    return commit || null;
  } catch {
    return null;
  }
}

/**
 * Check if repository has uncommitted changes
 */
export function isDirty(rootPath: string): boolean {
  try {
    const status = execSync('git status --porcelain', {
      cwd: rootPath,
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
    }).trim();
    return status.length > 0;
  } catch {
    return false;
  }
}

/**
 * Get hash of uncommitted changes
 */
export function getDirtyHash(rootPath: string): string | null {
  try {
    const diff = execSync('git diff HEAD', {
      cwd: rootPath,
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
      maxBuffer: 10 * 1024 * 1024, // 10MB
    });

    if (!diff) {
      return null;
    }

    return createHash('sha256').update(diff).digest('hex').substring(0, 16);
  } catch {
    return null;
  }
}

/**
 * Get complete repository information
 */
export function getRepoInfo(rootPath: string): RepoInfo {
  const originUrl = getOriginUrl(rootPath);
  const repoId = computeRepoId(rootPath, originUrl);
  const currentCommit = getCurrentCommit(rootPath);
  const dirty = isDirty(rootPath);
  const dirtyHash = dirty ? getDirtyHash(rootPath) : null;

  return {
    repo_id: repoId,
    root_path: realpathSync(rootPath),
    origin_url: originUrl,
    current_commit: currentCommit,
    is_dirty: dirty,
    dirty_hash: dirtyHash,
  };
}

/**
 * Get file content hash for staleness detection
 */
export function getFileHash(filePath: string): string {
  try {
    const content = readFileSync(filePath, 'utf-8');
    return createHash('sha256').update(content).digest('hex');
  } catch {
    // File doesn't exist or can't be read
    return '';
  }
}

/**
 * Get list of changed files between two commits
 */
export function getChangedFiles(
  rootPath: string,
  fromCommit: string,
  toCommit: string
): string[] {
  try {
    const output = execSync(`git diff --name-only ${fromCommit} ${toCommit}`, {
      cwd: rootPath,
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
    }).trim();

    if (!output) {
      return [];
    }

    return output.split('\n').filter((line) => line.length > 0);
  } catch {
    return [];
  }
}

/**
 * Get list of all tracked files in repository
 */
export function getAllTrackedFiles(rootPath: string, extensions?: string[]): string[] {
  try {
    const output = execSync('git ls-files', {
      cwd: rootPath,
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
    }).trim();

    if (!output) {
      return [];
    }

    let files = output.split('\n').filter((line) => line.length > 0);

    // Filter by extensions if provided
    if (extensions && extensions.length > 0) {
      const extSet = new Set(extensions.map((ext) => ext.toLowerCase()));
      files = files.filter((file) => {
        const ext = file.split('.').pop()?.toLowerCase();
        return ext && extSet.has(ext);
      });
    }

    return files;
  } catch {
    return [];
  }
}

/**
 * Check if a path is inside a git repository
 */
export function isGitRepo(rootPath: string): boolean {
  try {
    execSync('git rev-parse --git-dir', {
      cwd: rootPath,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Get the git root directory from any path inside the repo
 */
export function getGitRoot(path: string): string | null {
  try {
    const gitRoot = execSync('git rev-parse --show-toplevel', {
      cwd: path,
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
    }).trim();
    return gitRoot || null;
  } catch {
    return null;
  }
}

/**
 * Get file content at a specific commit
 */
export function getFileAtCommit(
  rootPath: string,
  filePath: string,
  commit: string
): string | null {
  try {
    const content = execSync(`git show ${commit}:${filePath}`, {
      cwd: rootPath,
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
      maxBuffer: 10 * 1024 * 1024, // 10MB
    });
    return content;
  } catch {
    return null;
  }
}

/**
 * Detect programming language from file extension
 */
export function detectLanguage(filePath: string): string | null {
  const ext = filePath.split('.').pop()?.toLowerCase();

  const languageMap: Record<string, string> = {
    java: 'java',
    py: 'python',
    js: 'javascript',
    ts: 'typescript',
    jsx: 'javascript',
    tsx: 'typescript',
    html: 'html',
    htm: 'html',
    css: 'css',
    rs: 'rust',
    go: 'go',
    c: 'c',
    cpp: 'cpp',
    cc: 'cpp',
    cxx: 'cpp',
    h: 'c',
    hpp: 'cpp',
  };

  return ext ? languageMap[ext] || null : null;
}

/**
 * Check if file should be indexed based on language support
 */
export function shouldIndexFile(filePath: string, supportedLanguages: string[]): boolean {
  const language = detectLanguage(filePath);
  return language !== null && supportedLanguages.includes(language);
}
