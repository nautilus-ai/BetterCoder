/**
 * Incremental Indexing
 *
 * Re-indexes only files that changed since last indexing.
 * Uses GitWatcher to detect changes and updates symbols, chunks, and graph.
 */

import { DatabaseClient } from '../storage/db.js';
import { GitWatcher, GitChange } from './git-watcher.js';
import { IndexerClient } from '../indexer-client.js';
import { detectLanguage } from '../repo.js';
import { readFileSync, existsSync, statSync } from 'fs';
import { join } from 'path';
import { createHash } from 'crypto';

export interface IncrementalIndexResult {
  files_processed: number;
  files_added: number;
  files_modified: number;
  files_deleted: number;
  symbols_added: number;
  symbols_deleted: number;
  chunks_added: number;
  chunks_deleted: number;
  duration_ms: number;
}

export class IncrementalIndexer {
  private db: DatabaseClient;
  private indexerClient: IndexerClient;
  private gitWatcher: GitWatcher;
  private repoId: string;
  private rootPath: string;

  // Supported language extensions
  private readonly supportedExtensions = [
    'java',
    'py',
    'ts',
    'tsx',
    'js',
    'jsx',
    'html',
    'htm',
    'css',
    'rs',
    'go',
  ];

  constructor(
    db: DatabaseClient,
    indexerClient: IndexerClient,
    repoId: string,
    rootPath: string
  ) {
    this.db = db;
    this.indexerClient = indexerClient;
    this.repoId = repoId;
    this.rootPath = rootPath;
    this.gitWatcher = new GitWatcher(rootPath);
  }

  /**
   * Perform incremental indexing for files that changed since last index
   */
  async indexChanges(lastIndexedCommit: string): Promise<IncrementalIndexResult> {
    const startTime = Date.now();

    const result: IncrementalIndexResult = {
      files_processed: 0,
      files_added: 0,
      files_modified: 0,
      files_deleted: 0,
      symbols_added: 0,
      symbols_deleted: 0,
      chunks_added: 0,
      chunks_deleted: 0,
      duration_ms: 0,
    };

    try {
      // Get changes since last indexed commit
      const diff = this.gitWatcher.getChangesSinceCommit(lastIndexedCommit);

      // Filter to source code files only
      const sourceChanges = this.gitWatcher.filterSourceFiles(
        diff.changed_files,
        this.supportedExtensions
      );

      console.log(`Found ${sourceChanges.length} source file changes`);

      const currentCommit = this.gitWatcher.getCurrentCommit();
      const commitHash = currentCommit || 'unknown';

      // Process each changed file
      for (const change of sourceChanges) {
        await this.processChange(change, result, commitHash);
        result.files_processed++;
      }

      // Update repo's last indexed commit
      if (currentCommit) {
        this.db.updateRepoIndexedCommit(this.repoId, currentCommit);
      }

      result.duration_ms = Date.now() - startTime;
      return result;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      throw new Error(`Incremental indexing failed: ${errorMessage}`);
    }
  }

  /**
   * Process a single file change
   */
  private async processChange(
    change: GitChange,
    result: IncrementalIndexResult,
    commitHash: string
  ): Promise<void> {
    const filePath = change.file_path;
    const fullPath = join(this.rootPath, filePath);

    console.log(`Processing ${change.change_type}: ${filePath}`);

    // Handle deletions
    if (change.change_type === 'deleted') {
      await this.deleteFileData(filePath, result);
      result.files_deleted++;
      return;
    }

    // Handle renames (delete old, add new)
    if (change.change_type === 'renamed' && change.old_path) {
      await this.deleteFileData(change.old_path, result);
    }

    // Handle additions and modifications
    if (!existsSync(fullPath)) {
      console.warn(`File not found: ${fullPath}`);
      return;
    }

    const stats = statSync(fullPath);

    // Read file content
    const content = readFileSync(fullPath, 'utf-8');
    const contentHash = createHash('sha256').update(content).digest('hex');

    // Detect language
    const language = detectLanguage(filePath);
    if (
      !language ||
      !['java', 'python', 'javascript', 'typescript', 'html', 'css'].includes(language)
    ) {
      console.log(`Skipping unsupported language: ${language} for ${filePath}`);
      return;
    }

    // Delete old data for this file (if it exists)
    const oldStats = await this.deleteFileData(filePath, result);

    // Get or create file record
    let fileId = this.db.getFileByPath(this.repoId, filePath, commitHash)?.file_id;

    if (!fileId) {
      fileId = this.db.insertFile({
        repo_id: this.repoId,
        path: filePath,
        commit_hash: commitHash,
        language,
        content_hash: contentHash,
        size_bytes: stats.size,
      });
    } else {
      this.db.updateFileMetadata(fileId, contentHash, stats.size, language);
    }

    // Parse file with indexer service
    try {
      const parseResult = await this.indexerClient.parse(
        this.repoId,
        filePath,
        content,
        language
      );

      // Insert symbols
      for (const symbol of parseResult.symbols) {
        const symbolId = this.db.insertSymbol({
          file_id: fileId,
          repo_id: this.repoId,
          name: symbol.name,
          qualified_name: symbol.qualified_name || null,
          kind: symbol.kind,
          start_line: symbol.start_line,
          end_line: symbol.end_line,
          start_col: symbol.start_col ?? null,
          end_col: symbol.end_col ?? null,
          signature: symbol.signature || null,
          doc_comment: symbol.doc_comment || null,
          modifiers: null,
        });

        result.symbols_added++;
      }

      // Insert import edges
      for (const importEdge of parseResult.imports) {
        this.db.insertEdge({
          repo_id: this.repoId,
          from_file_id: fileId,
          to_file_id: null, // Will be resolved later
          from_symbol_id: null,
          to_symbol_id: null,
          edge_type: 'import',
          line_number: null,
          metadata: JSON.stringify({ import: importEdge.import_name }),
        });
      }

      // Chunk and embed file
      const chunkResult = await this.indexerClient.chunk(
        this.repoId,
        filePath,
        content,
        language
      );

      // Generate embeddings for chunks
      const chunkTexts = chunkResult.chunks.map((c) => c.content);
      const embeddings = await this.indexerClient.embed(chunkTexts);

      // Collect chunk IDs for FAISS indexing
      const chunkIds: number[] = [];

      // Insert chunks to SQLite
      for (let i = 0; i < chunkResult.chunks.length; i++) {
        const chunk = chunkResult.chunks[i];

        // Insert chunk to SQLite
        const chunkId = this.db.insertChunk({
          file_id: fileId,
          repo_id: this.repoId,
          commit_hash: commitHash,
          content: chunk.content,
          start_line: chunk.start_line,
          end_line: chunk.end_line,
          embedding_id: null, // Will be updated after FAISS storage if needed
          chunk_type: null,
          context_before: null,
          context_after: null,
        });

        chunkIds.push(chunkId);
        result.chunks_added++;
      }

      // Store embeddings in FAISS vector index
      if (chunkIds.length > 0) {
        await this.indexerClient.storeEmbeddings(this.repoId, chunkIds, embeddings);
      }

      // Update file count based on change type
      if (change.change_type === 'added' || (change.change_type === 'renamed' && !oldStats)) {
        result.files_added++;
      } else if (change.change_type === 'modified') {
        result.files_modified++;
      }

      console.log(
        `Indexed ${filePath}: ${parseResult.symbols.length} symbols, ${chunkResult.chunks.length} chunks`
      );
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`Failed to index ${filePath}: ${errorMessage}`);
      // Continue with other files
    }
  }

  /**
   * Delete all data for a file (symbols, chunks, embeddings)
   * Returns stats about what was deleted
   */
  private async deleteFileData(
    filePath: string,
    result: IncrementalIndexResult
  ): Promise<{ symbols: number; chunks: number } | null> {
    const file = this.db.getFileByPath(this.repoId, filePath);

    if (!file) {
      return null;
    }

    // Get symbols before deletion for stats
    const symbols = this.db.getSymbolsByFile(file.file_id);
    const chunks = this.db.getChunksByFile(file.file_id);

    // Delete chunks (and their embeddings via cascade)
    for (const chunk of chunks) {
      if (chunk.embedding_id) {
        this.db.deleteEmbedding(chunk.embedding_id);
      }
      this.db.deleteChunk(chunk.chunk_id);
      result.chunks_deleted++;
    }

    // Delete symbols
    for (const symbol of symbols) {
      this.db.deleteSymbol(symbol.symbol_id);
      result.symbols_deleted++;
    }

    // Delete edges involving this file
    this.db.deleteEdgesByFile(file.file_id);

    // Note: We keep the file record for history, just clear its data
    // If you want to delete the file record too, uncomment:
    // this.db.deleteFile(file.file_id);

    return {
      symbols: symbols.length,
      chunks: chunks.length,
    };
  }

  /**
   * Watch repository for changes and automatically re-index
   */
  startAutoIndexing(intervalMs = 60000): void {
    console.log(`Starting auto-indexing every ${intervalMs}ms`);

    // Index on interval
    setInterval(async () => {
      try {
        const repo = this.db.getRepo(this.repoId);
        if (!repo || !repo.last_indexed_commit) {
          console.log('No previous index found, skipping auto-index');
          return;
        }

        const result = await this.indexChanges(repo.last_indexed_commit);

        if (result.files_processed > 0) {
          console.log(
            `Auto-indexed ${result.files_processed} files in ${result.duration_ms}ms`
          );
        }
      } catch (error) {
        console.error('Auto-indexing error:', error);
      }
    }, intervalMs);

    // Also watch for file system changes
    this.gitWatcher.on('change', async (changes: GitChange[]) => {
      console.log(`Detected ${changes.length} file changes`);

      // Debounced re-indexing will happen on next interval
    });

    this.gitWatcher.startWatching();
  }

  /**
   * Stop auto-indexing
   */
  stopAutoIndexing(): void {
    this.gitWatcher.stopWatching();
    console.log('Stopped auto-indexing');
  }
}

/**
 * Helper function to create an incremental indexer
 */
export function createIncrementalIndexer(
  db: DatabaseClient,
  indexerClient: IndexerClient,
  repoId: string,
  rootPath: string
): IncrementalIndexer {
  return new IncrementalIndexer(db, indexerClient, repoId, rootPath);
}
