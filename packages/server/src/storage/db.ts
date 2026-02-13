import Database from 'better-sqlite3';
import { existsSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface Repo {
  repo_id: string;
  root_path: string;
  origin_url: string | null;
  last_indexed_commit: string | null;
  last_indexed_at: number | null;
  metadata: string | null; // JSON string
  created_at: number;
}

export interface FileRecord {
  file_id: number;
  repo_id: string;
  path: string;
  commit_hash: string;
  language: string | null;
  content_hash: string;
  size_bytes: number | null;
  indexed_at: number;
}

export interface Symbol {
  symbol_id: number;
  file_id: number;
  repo_id: string;
  name: string;
  qualified_name: string | null;
  kind: string;
  start_line: number;
  end_line: number;
  start_col: number | null;
  end_col: number | null;
  signature: string | null;
  doc_comment: string | null;
  modifiers: string | null; // JSON string
}

export interface Edge {
  edge_id: number;
  repo_id: string;
  from_symbol_id: number | null;
  to_symbol_id: number | null;
  from_file_id: number | null;
  to_file_id: number | null;
  edge_type: string;
  line_number: number | null;
  metadata: string | null; // JSON string
}

export interface Memory {
  memory_id: number;
  repo_id: string;
  commit_hash: string;
  session_id: string | null;
  type: string;
  content: string;
  embedding_id: string | null;
  file_refs: string | null; // JSON string
  metadata: string | null; // JSON string
  created_at: number;
}

export interface Chunk {
  chunk_id: number;
  file_id: number;
  repo_id: string;
  commit_hash: string;
  content: string;
  start_line: number;
  end_line: number;
  embedding_id: string | null;
  chunk_type: string | null;
  context_before: string | null;
  context_after: string | null;
  indexed_at: number;
}

export interface GraphMetric {
  metric_id: number;
  repo_id: string;
  commit_hash: string;
  entity_type: string;
  entity_id: string;
  metric_type: string;
  metric_value: number;
  computed_at: number;
}

export interface LSPCacheEntry {
  cache_id: number;
  repo_id: string;
  file_path: string;
  content_hash: string;
  method: string;
  position_line: number | null;
  position_char: number | null;
  response: string; // JSON string
  created_at: number;
  access_count: number;
  last_accessed_at: number;
}

export class DatabaseClient {
  private db: Database.Database;

  constructor(dbPath: string) {
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
  }

  /**
   * Initialize database with schema
   */
  initialize(): void {
    const schemaCandidates = [
      process.env.MCP_SCHEMA_PATH,
      join(__dirname, '../../../schema/database.sql'),
      join(process.cwd(), 'schema', 'database.sql'),
      '/schema/database.sql',
    ].filter((candidate): candidate is string => Boolean(candidate));

    const schemaPath = schemaCandidates.find((candidate) =>
      existsSync(candidate)
    );

    if (!schemaPath) {
      throw new Error(
        `Schema file not found. Tried: ${schemaCandidates.join(', ')}`
      );
    }

    const schema = readFileSync(schemaPath, 'utf-8');
    this.db.exec(schema);
  }

  /**
   * Execute multiple statements in a transaction
   */
  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  /**
   * Close the database connection
   */
  close(): void {
    this.db.close();
  }

  // ========================================================================
  // REPOS
  // ========================================================================

  insertRepo(repo: Omit<Repo, 'created_at'>): void {
    const stmt = this.db.prepare(`
      INSERT INTO repos (repo_id, root_path, origin_url, last_indexed_commit, last_indexed_at, metadata)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      repo.repo_id,
      repo.root_path,
      repo.origin_url,
      repo.last_indexed_commit,
      repo.last_indexed_at,
      repo.metadata
    );
  }

  getRepo(repo_id: string): Repo | undefined {
    const stmt = this.db.prepare('SELECT * FROM repos WHERE repo_id = ?');
    return stmt.get(repo_id) as Repo | undefined;
  }

  updateRepoLastIndexed(repo_id: string, commit_hash: string): void {
    const stmt = this.db.prepare(`
      UPDATE repos
      SET last_indexed_commit = ?, last_indexed_at = strftime('%s', 'now')
      WHERE repo_id = ?
    `);
    stmt.run(commit_hash, repo_id);
  }

  getAllRepos(): Repo[] {
    const stmt = this.db.prepare('SELECT * FROM repos');
    return stmt.all() as Repo[];
  }

  // ========================================================================
  // FILES
  // ========================================================================

  insertFile(file: Omit<FileRecord, 'file_id' | 'indexed_at'>): number {
    const stmt = this.db.prepare(`
      INSERT INTO files (repo_id, path, commit_hash, language, content_hash, size_bytes)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      file.repo_id,
      file.path,
      file.commit_hash,
      file.language,
      file.content_hash,
      file.size_bytes
    );
    return info.lastInsertRowid as number;
  }

  getFile(file_id: number): FileRecord | undefined {
    const stmt = this.db.prepare('SELECT * FROM files WHERE file_id = ?');
    return stmt.get(file_id) as FileRecord | undefined;
  }

  getFileByPath(
    repo_id: string,
    path: string,
    commit_hash?: string | null
  ): FileRecord | undefined {
    if (commit_hash) {
      const stmt = this.db.prepare(`
        SELECT * FROM files WHERE repo_id = ? AND path = ? AND commit_hash = ?
      `);
      return stmt.get(repo_id, path, commit_hash) as FileRecord | undefined;
    }

    const stmt = this.db.prepare(`
      SELECT * FROM files
      WHERE repo_id = ? AND path = ?
      ORDER BY indexed_at DESC
      LIMIT 1
    `);
    return stmt.get(repo_id, path) as FileRecord | undefined;
  }

  getFilesByRepo(repo_id: string, commit_hash: string): FileRecord[] {
    const stmt = this.db.prepare(`
      SELECT * FROM files WHERE repo_id = ? AND commit_hash = ?
    `);
    return stmt.all(repo_id, commit_hash) as FileRecord[];
  }

  deleteFilesByPath(repo_id: string, path: string): void {
    const stmt = this.db.prepare('DELETE FROM files WHERE repo_id = ? AND path = ?');
    stmt.run(repo_id, path);
  }

  // ========================================================================
  // SYMBOLS
  // ========================================================================

  insertSymbol(symbol: Omit<Symbol, 'symbol_id'>): number {
    const stmt = this.db.prepare(`
      INSERT INTO symbols (file_id, repo_id, name, qualified_name, kind, start_line, end_line,
                          start_col, end_col, signature, doc_comment, modifiers)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      symbol.file_id,
      symbol.repo_id,
      symbol.name,
      symbol.qualified_name,
      symbol.kind,
      symbol.start_line,
      symbol.end_line,
      symbol.start_col,
      symbol.end_col,
      symbol.signature,
      symbol.doc_comment,
      symbol.modifiers
    );
    return info.lastInsertRowid as number;
  }

  findSymbolByName(repo_id: string, name: string, kind?: string): Symbol[] {
    let query = 'SELECT * FROM symbols WHERE repo_id = ? AND name = ?';
    const params: (string | number)[] = [repo_id, name];

    if (kind) {
      query += ' AND kind = ?';
      params.push(kind);
    }

    const stmt = this.db.prepare(query);
    return stmt.all(...params) as Symbol[];
  }

  findSymbolByQualifiedName(repo_id: string, qualified_name: string): Symbol | undefined {
    const stmt = this.db.prepare(`
      SELECT * FROM symbols WHERE repo_id = ? AND qualified_name = ?
    `);
    return stmt.get(repo_id, qualified_name) as Symbol | undefined;
  }

  getSymbolsByFile(file_id: number): Symbol[] {
    const stmt = this.db.prepare('SELECT * FROM symbols WHERE file_id = ?');
    return stmt.all(file_id) as Symbol[];
  }

  deleteSymbolsByFile(file_id: number): void {
    const stmt = this.db.prepare('DELETE FROM symbols WHERE file_id = ?');
    stmt.run(file_id);
  }

  // ========================================================================
  // EDGES
  // ========================================================================

  insertEdge(edge: Omit<Edge, 'edge_id'>): number {
    const stmt = this.db.prepare(`
      INSERT INTO edges (repo_id, from_symbol_id, to_symbol_id, from_file_id, to_file_id,
                        edge_type, line_number, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      edge.repo_id,
      edge.from_symbol_id,
      edge.to_symbol_id,
      edge.from_file_id,
      edge.to_file_id,
      edge.edge_type,
      edge.line_number,
      edge.metadata
    );
    return info.lastInsertRowid as number;
  }

  getEdgesFromSymbol(symbol_id: number): Edge[] {
    const stmt = this.db.prepare('SELECT * FROM edges WHERE from_symbol_id = ?');
    return stmt.all(symbol_id) as Edge[];
  }

  getEdgesToSymbol(symbol_id: number): Edge[] {
    const stmt = this.db.prepare('SELECT * FROM edges WHERE to_symbol_id = ?');
    return stmt.all(symbol_id) as Edge[];
  }

  getEdgesByType(repo_id: string, edge_type: string): Edge[] {
    const stmt = this.db.prepare('SELECT * FROM edges WHERE repo_id = ? AND edge_type = ?');
    return stmt.all(repo_id, edge_type) as Edge[];
  }

  deleteEdgesByFile(file_id: number): void {
    const stmt = this.db.prepare(`
      DELETE FROM edges WHERE from_file_id = ? OR to_file_id = ?
    `);
    stmt.run(file_id, file_id);
  }

  // ========================================================================
  // MEMORIES
  // ========================================================================

  insertMemory(memory: Omit<Memory, 'memory_id' | 'created_at'>): number {
    const stmt = this.db.prepare(`
      INSERT INTO memories (repo_id, commit_hash, session_id, type, content, embedding_id, file_refs, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      memory.repo_id,
      memory.commit_hash,
      memory.session_id,
      memory.type,
      memory.content,
      memory.embedding_id,
      memory.file_refs,
      memory.metadata
    );
    return info.lastInsertRowid as number;
  }

  getMemoriesByRepo(repo_id: string, limit = 50): Memory[] {
    const stmt = this.db.prepare(`
      SELECT * FROM memories WHERE repo_id = ? ORDER BY created_at DESC LIMIT ?
    `);
    return stmt.all(repo_id, limit) as Memory[];
  }

  getMemoriesBySession(session_id: string): Memory[] {
    const stmt = this.db.prepare(`
      SELECT * FROM memories WHERE session_id = ? ORDER BY created_at ASC
    `);
    return stmt.all(session_id) as Memory[];
  }

  // ========================================================================
  // CHUNKS
  // ========================================================================

  insertChunk(chunk: Omit<Chunk, 'chunk_id' | 'indexed_at'>): number {
    const stmt = this.db.prepare(`
      INSERT INTO chunks (file_id, repo_id, commit_hash, content, start_line, end_line,
                         embedding_id, chunk_type, context_before, context_after)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      chunk.file_id,
      chunk.repo_id,
      chunk.commit_hash,
      chunk.content,
      chunk.start_line,
      chunk.end_line,
      chunk.embedding_id,
      chunk.chunk_type,
      chunk.context_before,
      chunk.context_after
    );
    return info.lastInsertRowid as number;
  }

  getChunksByFile(file_id: number): Chunk[] {
    const stmt = this.db.prepare('SELECT * FROM chunks WHERE file_id = ?');
    return stmt.all(file_id) as Chunk[];
  }

  getChunkById(chunk_id: number): Chunk | undefined {
    const stmt = this.db.prepare('SELECT * FROM chunks WHERE chunk_id = ?');
    return stmt.get(chunk_id) as Chunk | undefined;
  }

  deleteChunksByFile(file_id: number): void {
    const stmt = this.db.prepare('DELETE FROM chunks WHERE file_id = ?');
    stmt.run(file_id);
  }

  // ========================================================================
  // GRAPH METRICS
  // ========================================================================

  upsertGraphMetric(metric: Omit<GraphMetric, 'metric_id' | 'computed_at'>): void {
    const stmt = this.db.prepare(`
      INSERT INTO graph_metrics (repo_id, commit_hash, entity_type, entity_id, metric_type, metric_value)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(repo_id, commit_hash, entity_type, entity_id, metric_type)
      DO UPDATE SET metric_value = excluded.metric_value, computed_at = strftime('%s', 'now')
    `);
    stmt.run(
      metric.repo_id,
      metric.commit_hash,
      metric.entity_type,
      metric.entity_id,
      metric.metric_type,
      metric.metric_value
    );
  }

  getGraphMetric(
    repo_id: string,
    commit_hash: string,
    entity_type: string,
    entity_id: string,
    metric_type: string
  ): GraphMetric | undefined {
    const stmt = this.db.prepare(`
      SELECT * FROM graph_metrics
      WHERE repo_id = ? AND commit_hash = ? AND entity_type = ? AND entity_id = ? AND metric_type = ?
    `);
    return stmt.get(repo_id, commit_hash, entity_type, entity_id, metric_type) as
      | GraphMetric
      | undefined;
  }

  getTopMetrics(
    repo_id: string,
    commit_hash: string,
    metric_type: string,
    limit = 10
  ): GraphMetric[] {
    const stmt = this.db.prepare(`
      SELECT * FROM graph_metrics
      WHERE repo_id = ? AND commit_hash = ? AND metric_type = ?
      ORDER BY metric_value DESC LIMIT ?
    `);
    return stmt.all(repo_id, commit_hash, metric_type, limit) as GraphMetric[];
  }

  // ========================================================================
  // LSP CACHE
  // ========================================================================

  upsertLSPCache(cache: Omit<LSPCacheEntry, 'cache_id' | 'created_at' | 'access_count' | 'last_accessed_at'>): void {
    const stmt = this.db.prepare(`
      INSERT INTO lsp_cache (repo_id, file_path, content_hash, method, position_line, position_char, response)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(repo_id, file_path, content_hash, method, position_line, position_char)
      DO UPDATE SET response = excluded.response, access_count = access_count + 1, last_accessed_at = strftime('%s', 'now')
    `);
    stmt.run(
      cache.repo_id,
      cache.file_path,
      cache.content_hash,
      cache.method,
      cache.position_line,
      cache.position_char,
      cache.response
    );
  }

  getLSPCache(
    repo_id: string,
    file_path: string,
    content_hash: string,
    method: string,
    position_line?: number,
    position_char?: number
  ): LSPCacheEntry | undefined {
    const stmt = this.db.prepare(`
      SELECT * FROM lsp_cache
      WHERE repo_id = ? AND file_path = ? AND content_hash = ? AND method = ?
        AND (position_line IS ? OR position_line = ?)
        AND (position_char IS ? OR position_char = ?)
    `);
    const entry = stmt.get(
      repo_id,
      file_path,
      content_hash,
      method,
      position_line ?? null,
      position_line ?? null,
      position_char ?? null,
      position_char ?? null
    ) as LSPCacheEntry | undefined;

    if (entry) {
      // Update access stats
      const updateStmt = this.db.prepare(`
        UPDATE lsp_cache SET access_count = access_count + 1, last_accessed_at = strftime('%s', 'now')
        WHERE cache_id = ?
      `);
      updateStmt.run(entry.cache_id);
    }

    return entry;
  }

  cleanOldLSPCache(maxAge: number = 7 * 24 * 60 * 60): void {
    const stmt = this.db.prepare(`
      DELETE FROM lsp_cache WHERE last_accessed_at < strftime('%s', 'now') - ?
    `);
    stmt.run(maxAge);
  }

  // ========================================================================
  // INDEXING SUPPORT
  // ========================================================================

  updateRepoIndexedCommit(repo_id: string, commit_hash: string): void {
    const stmt = this.db.prepare(`
      UPDATE repos SET last_indexed_commit = ?, last_indexed_at = strftime('%s', 'now')
      WHERE repo_id = ?
    `);
    stmt.run(commit_hash, repo_id);
  }

  updateFileIndexedAt(file_id: number, timestamp: number): void {
    const stmt = this.db.prepare(`
      UPDATE files SET indexed_at = ? WHERE file_id = ?
    `);
    stmt.run(timestamp, file_id);
  }

  updateFileMetadata(
    file_id: number,
    content_hash: string,
    size_bytes: number | null,
    language: string | null
  ): void {
    const stmt = this.db.prepare(`
      UPDATE files
      SET content_hash = ?, size_bytes = ?, language = ?, indexed_at = strftime('%s', 'now')
      WHERE file_id = ?
    `);
    stmt.run(content_hash, size_bytes, language, file_id);
  }


  deleteSymbol(symbol_id: number): void {
    // Delete edges involving this symbol first
    const edgeStmt = this.db.prepare(`
      DELETE FROM edges WHERE from_symbol_id = ? OR to_symbol_id = ?
    `);
    edgeStmt.run(symbol_id, symbol_id);

    // Delete the symbol
    const stmt = this.db.prepare(`
      DELETE FROM symbols WHERE symbol_id = ?
    `);
    stmt.run(symbol_id);
  }

  deleteChunk(chunk_id: number): void {
    const stmt = this.db.prepare(`
      DELETE FROM chunks WHERE chunk_id = ?
    `);
    stmt.run(chunk_id);
  }

  deleteEmbedding(embedding_id: string | number): void {
    const stmt = this.db.prepare(`
      DELETE FROM embeddings WHERE embedding_id = ?
    `);
    stmt.run(embedding_id);
  }




  // ========================================================================
  // EMBEDDINGS
  // ========================================================================

  insertEmbedding(embedding: { repo_id: string; embedding: string }): number {
    const stmt = this.db.prepare(`
      INSERT INTO embeddings (repo_id, embedding)
      VALUES (?, ?)
    `);
    const info = stmt.run(embedding.repo_id, embedding.embedding);
    return info.lastInsertRowid as number;
  }


  deleteFile(file_id: number): void {
    // Delete all related data first
    const symbols = this.getSymbolsByFile(file_id);
    for (const symbol of symbols) {
      this.deleteSymbol(symbol.symbol_id);
    }

    const chunks = this.getChunksByFile(file_id);
    for (const chunk of chunks) {
      if (chunk.embedding_id) {
        this.deleteEmbedding(chunk.embedding_id);
      }
      this.deleteChunk(chunk.chunk_id);
    }

    this.deleteEdgesByFile(file_id);

    // Delete the file record
    const stmt = this.db.prepare(`
      DELETE FROM files WHERE file_id = ?
    `);
    stmt.run(file_id);
  }

  updateEdge(edge_id: number, updates: Partial<Edge>): void {
    const fields = [];
    const values = [];

    if (updates.to_file_id !== undefined) {
      fields.push('to_file_id = ?');
      values.push(updates.to_file_id);
    }

    if (updates.to_symbol_id !== undefined) {
      fields.push('to_symbol_id = ?');
      values.push(updates.to_symbol_id);
    }

    if (updates.metadata !== undefined) {
      fields.push('metadata = ?');
      values.push(updates.metadata);
    }

    if (fields.length === 0) {
      return;
    }

    values.push(edge_id);

    const stmt = this.db.prepare(`
      UPDATE edges SET ${fields.join(', ')} WHERE edge_id = ?
    `);
    stmt.run(...values);
  }



  getFilesByRepoId(repo_id: string): FileRecord[] {
    const stmt = this.db.prepare(`
      SELECT * FROM files WHERE repo_id = ?
    `);
    return stmt.all(repo_id) as FileRecord[];
  }
}
