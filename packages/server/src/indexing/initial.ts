/**
 * Initial Repository Indexing
 *
 * Performs full indexing of a repository from scratch.
 * Extracts symbols, builds graph, chunks code, generates embeddings.
 */

import { DatabaseClient } from '../storage/db.js';
import { GitWatcher } from './git-watcher.js';
import { IndexerClient } from '../indexer-client.js';
import { getRepoInfo, detectLanguage } from '../repo.js';
import { readFileSync, existsSync } from 'fs';
import { join, extname } from 'path';
import { createHash } from 'crypto';

export interface InitialIndexOptions {
  languages?: string[]; // Languages to index (default: ['java', 'python'])
  maxFileSize?: number; // Max file size in bytes (default: 1MB)
  batchSize?: number; // Number of files to process in parallel (default: 10)
}

export interface InitialIndexResult {
  repo_id: string;
  commit_hash: string;
  files_indexed: number;
  files_skipped: number;
  symbols_extracted: number;
  chunks_created: number;
  edges_created: number;
  duration_ms: number;
  errors: string[];
}

export class InitialIndexer {
  private db: DatabaseClient;
  private indexerClient: IndexerClient;
  private rootPath: string;
  private options: Required<InitialIndexOptions>;

  constructor(
    db: DatabaseClient,
    indexerClient: IndexerClient,
    rootPath: string,
    options: InitialIndexOptions = {}
  ) {
    this.db = db;
    this.indexerClient = indexerClient;
    this.rootPath = rootPath;

    // Set defaults
    this.options = {
      languages: options.languages || [
        'java',
        'python',
        'javascript',
        'typescript',
        'html',
        'css',
      ],
      maxFileSize: options.maxFileSize || 1024 * 1024, // 1MB
      batchSize: options.batchSize || 10,
    };
  }

  /**
   * Perform initial indexing of entire repository
   */
  async indexRepository(): Promise<InitialIndexResult> {
    const startTime = Date.now();

    const result: InitialIndexResult = {
      repo_id: '',
      commit_hash: '',
      files_indexed: 0,
      files_skipped: 0,
      symbols_extracted: 0,
      chunks_created: 0,
      edges_created: 0,
      duration_ms: 0,
      errors: [],
    };

    try {
      console.log(`Starting initial indexing of ${this.rootPath}`);

      // Get or create repo record
      const repoInfo = getRepoInfo(this.rootPath);
      result.repo_id = repoInfo.repo_id;
      result.commit_hash = repoInfo.current_commit || 'unknown';

      let repo = this.db.getRepo(repoInfo.repo_id);
      if (!repo) {
        this.db.insertRepo({
          repo_id: repoInfo.repo_id,
          root_path: repoInfo.root_path,
          origin_url: repoInfo.origin_url,
          last_indexed_commit: null,
          last_indexed_at: null,
          metadata: null,
        });
        repo = this.db.getRepo(repoInfo.repo_id)!;
      }

      // Get all tracked files
      const gitWatcher = new GitWatcher(this.rootPath);
      const allFiles = gitWatcher.getAllTrackedFiles();

      console.log(`Found ${allFiles.length} tracked files`);

      // Filter to source code files
      const sourceFiles = this.filterSourceFiles(allFiles);

      console.log(
        `Filtering to ${sourceFiles.length} source files (${this.options.languages.join(', ')})`
      );

      // Process files in batches
      for (let i = 0; i < sourceFiles.length; i += this.options.batchSize) {
        const batch = sourceFiles.slice(i, i + this.options.batchSize);

        await Promise.all(
          batch.map(async (filePath) => {
            try {
              await this.indexFile(repoInfo.repo_id, filePath, result);
              result.files_indexed++;
            } catch (error) {
              const errorMessage = error instanceof Error ? error.message : String(error);
              result.errors.push(`${filePath}: ${errorMessage}`);
              result.files_skipped++;
            }
          })
        );

        // Progress update
        const progress = Math.min(i + this.options.batchSize, sourceFiles.length);
        console.log(`Progress: ${progress}/${sourceFiles.length} files`);
      }

      // Build graph edges (resolve imports, find references)
      console.log('Building symbol graph...');
      await this.buildGraph(repoInfo.repo_id, result);

      // Compute graph metrics
      console.log('Computing graph metrics...');
      await this.computeGraphMetrics(repoInfo.repo_id, result.commit_hash);

      // Update repo's last indexed commit
      this.db.updateRepoIndexedCommit(repoInfo.repo_id, result.commit_hash);

      result.duration_ms = Date.now() - startTime;

      console.log(`Initial indexing complete!`);
      console.log(`  Files indexed: ${result.files_indexed}`);
      console.log(`  Files skipped: ${result.files_skipped}`);
      console.log(`  Symbols extracted: ${result.symbols_extracted}`);
      console.log(`  Chunks created: ${result.chunks_created}`);
      console.log(`  Edges created: ${result.edges_created}`);
      console.log(`  Duration: ${result.duration_ms}ms`);

      if (result.errors.length > 0) {
        console.log(`  Errors: ${result.errors.length}`);
      }

      return result;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      throw new Error(`Initial indexing failed: ${errorMessage}`);
    }
  }

  /**
   * Index a single file
   */
  private async indexFile(
    repoId: string,
    filePath: string,
    result: InitialIndexResult
  ): Promise<void> {
    const fullPath = join(this.rootPath, filePath);

    // Check if file exists
    if (!existsSync(fullPath)) {
      throw new Error('File not found');
    }

    // Check file size
    const fs = require('fs');
    const stats = fs.statSync(fullPath);
    if (stats.size > this.options.maxFileSize) {
      throw new Error(`File too large (${stats.size} bytes)`);
    }

    // Read file content
    const content = readFileSync(fullPath, 'utf-8');

    // Detect language
    const language = detectLanguage(filePath);
    if (!language || !this.options.languages.includes(language)) {
      throw new Error(`Unsupported language: ${language}`);
    }

    const contentHash = createHash('sha256').update(content).digest('hex');

    // Insert or update file record
    let file = this.db.getFileByPath(repoId, filePath, result.commit_hash);
    let fileId: number;

    if (file) {
      fileId = file.file_id;
      this.db.updateFileMetadata(fileId, contentHash, stats.size, language);
    } else {
      fileId = this.db.insertFile({
        repo_id: repoId,
        path: filePath,
        commit_hash: result.commit_hash,
        language,
        content_hash: contentHash,
        size_bytes: stats.size,
      });
    }

    // Parse file to extract symbols
    const parseResult = await this.indexerClient.parse(repoId, filePath, content, language);

    // Insert symbols
    for (const symbol of parseResult.symbols) {
      this.db.insertSymbol({
        file_id: fileId,
        repo_id: repoId,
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

      result.symbols_extracted++;
    }

    // Store imports for later graph building
    for (const importEdge of parseResult.imports) {
      this.db.insertEdge({
        repo_id: repoId,
        from_file_id: fileId,
        to_file_id: null, // Will be resolved in buildGraph
        from_symbol_id: null,
        to_symbol_id: null,
        edge_type: 'import',
        line_number: null,
        metadata: JSON.stringify({ import: importEdge.import_name }),
      });
    }

    // Chunk file
    const chunkResult = await this.indexerClient.chunk(repoId, filePath, content, language);

    // Generate embeddings for chunks
    if (chunkResult.chunks.length > 0) {
      const chunkTexts = chunkResult.chunks.map((c) => c.content);
      const embeddings = await this.indexerClient.embed(chunkTexts);

      // Collect chunk IDs and embeddings for FAISS indexing
      const chunkIds: number[] = [];

      // Insert chunks to SQLite (embedding_id will be set to chunk_id as string)
      for (let i = 0; i < chunkResult.chunks.length; i++) {
        const chunk = chunkResult.chunks[i];

        // Insert chunk to SQLite
        const chunkId = this.db.insertChunk({
          file_id: fileId,
          repo_id: repoId,
          commit_hash: result.commit_hash,
          content: chunk.content,
          start_line: chunk.start_line,
          end_line: chunk.end_line,
          embedding_id: null, // Will be updated after FAISS storage if needed
          chunk_type: null,
          context_before: null,
          context_after: null,
        });

        chunkIds.push(chunkId);
        result.chunks_created++;
      }

      // Store embeddings in FAISS vector index
      // The chunk_id serves as the identifier in FAISS
      await this.indexerClient.storeEmbeddings(repoId, chunkIds, embeddings);
    }
  }

  /**
   * Build symbol graph by resolving imports and finding references
   */
  private async buildGraph(repoId: string, result: InitialIndexResult): Promise<void> {
    // Resolve import edges
    // Find all imports that are unresolved (to_file_id is null)
    const unresolvedImports = this.db
      .getEdgesByType(repoId, 'import')
      .filter((edge) => edge.to_file_id === null);

    for (const edge of unresolvedImports) {
      const metadata = edge.metadata ? JSON.parse(edge.metadata) : {};
      const importName = metadata.import;

      if (!importName) continue;

      // Try to resolve import to a file
      const targetFile = this.resolveImport(repoId, importName);

      if (targetFile) {
        this.db.updateEdge(edge.edge_id, {
          to_file_id: targetFile.file_id,
        });
        result.edges_created++;
      }
    }

    // Find reference edges using the Python indexer
    console.log('Building reference edges...');

    // Get all source files again (we need their file_ids now)
    const allFiles = this.db.getFilesByRepo(repoId, result.commit_hash);

    // Filter to source files
    const supportedExtensions = ['.java', '.py']; // Currently only Java and Python supported for references
    const filesToProcess = allFiles.filter(file => {
      const ext = extname(file.path).toLowerCase();
      return supportedExtensions.includes(ext) && file.language;
    });

    console.log(`Processing references for ${filesToProcess.length} files...`);

    // Process in batches
    for (let i = 0; i < filesToProcess.length; i += this.options.batchSize) {
      const batch = filesToProcess.slice(i, i + this.options.batchSize);

      await Promise.all(
        batch.map(async (file) => {
          try {
            // Read content (needed for AST parsing)
            const fullPath = join(this.rootPath, file.path);
            if (existsSync(fullPath)) {
              const content = readFileSync(fullPath, 'utf-8');
              const response = await this.indexerClient.buildReferences(
                repoId,
                file.file_id,
                file.path,
                content,
                file.language!
              );
              result.edges_created += response.edges_created;
            }
          } catch (error) {
            console.warn(`Failed to build references for ${file.path}:`, error);
          }
        })
      );

      const progress = Math.min(i + this.options.batchSize, filesToProcess.length);
      console.log(`Reference progress: ${progress}/${filesToProcess.length} files`);
    }

    console.log(`Built graph with ${result.edges_created} resolved edges`);
  }

  /**
   * Resolve import name to a file
   * Simple heuristic: match import name to file names
   */
  private resolveImport(repoId: string, importName: string): { file_id: number } | null {
    // Extract last part of import (e.g., "com.example.Foo" -> "Foo")
    const parts = importName.split(/[./]/);
    const className = parts[parts.length - 1];

    // Find files that match the class name
    const files = this.db.getFilesByRepoId(repoId);

    for (const file of files) {
      const fileName = file.path.split('/').pop()?.replace(/\.(java|py)$/, '');

      if (fileName === className) {
        return { file_id: file.file_id };
      }
    }

    return null;
  }

  /**
   * Compute graph metrics (centrality, etc.) for all files
   */
  private async computeGraphMetrics(repoId: string, commitHash: string): Promise<void> {
    // Call Python indexer to compute graph metrics
    // This would use NetworkX to compute centrality, PageRank, etc.

    try {
      const metrics = await this.indexerClient.computeGraphMetrics(repoId);

      // Store metrics in database
      for (const [fileId, centrality] of Object.entries(metrics.centrality || {})) {
        this.db.upsertGraphMetric({
          repo_id: repoId,
          commit_hash: commitHash,
          entity_type: 'file',
          entity_id: fileId,
          metric_type: 'centrality',
          metric_value: centrality as number,
        });
      }

      console.log(`Computed graph metrics for ${Object.keys(metrics.centrality || {}).length} files`);
    } catch (error) {
      console.warn('Failed to compute graph metrics:', error);
      // Non-critical error, continue
    }
  }

  /**
   * Filter files to source code files in supported languages
   */
  private filterSourceFiles(files: string[]): string[] {
    const extensionMap: Record<string, string> = {
      '.java': 'java',
      '.py': 'python',
      '.ts': 'typescript',
      '.tsx': 'typescript',
      '.js': 'javascript',
      '.jsx': 'javascript',
      '.html': 'html',
      '.htm': 'html',
      '.css': 'css',
      '.rs': 'rust',
      '.go': 'go',
    };

    return files.filter((file) => {
      const ext = extname(file).toLowerCase();
      const language = extensionMap[ext];

      return language && this.options.languages.includes(language);
    });
  }
}

/**
 * Helper function to create an initial indexer
 */
export function createInitialIndexer(
  db: DatabaseClient,
  indexerClient: IndexerClient,
  rootPath: string,
  options?: InitialIndexOptions
): InitialIndexer {
  return new InitialIndexer(db, indexerClient, rootPath, options);
}
