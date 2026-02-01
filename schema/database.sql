-- MCP Code Intelligence Server - SQLite Schema
-- Version: 1.0.0
-- Description: Repository-scoped code intelligence with memory, symbols, and graph

-- ============================================================================
-- REPOSITORIES
-- ============================================================================

CREATE TABLE IF NOT EXISTS repos (
    repo_id TEXT PRIMARY KEY,                -- hash(root_path + origin_url)
    root_path TEXT NOT NULL,                 -- Absolute path to repo root
    origin_url TEXT,                         -- Git remote origin URL
    last_indexed_commit TEXT,                -- Last commit hash that was indexed
    last_indexed_at INTEGER,                 -- Unix timestamp of last index
    metadata JSON,                           -- Additional repo metadata
    created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);

-- ============================================================================
-- FILES
-- ============================================================================

CREATE TABLE IF NOT EXISTS files (
    file_id INTEGER PRIMARY KEY AUTOINCREMENT,
    repo_id TEXT NOT NULL,
    path TEXT NOT NULL,                      -- Relative path from repo root
    commit_hash TEXT NOT NULL,               -- Commit this file state represents
    language TEXT,                           -- java, python, etc.
    content_hash TEXT NOT NULL,              -- SHA256 of file content for staleness
    size_bytes INTEGER,
    indexed_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
    UNIQUE(repo_id, path, commit_hash),
    FOREIGN KEY(repo_id) REFERENCES repos(repo_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_files_repo ON files(repo_id, commit_hash);
CREATE INDEX IF NOT EXISTS idx_files_path ON files(repo_id, path);
CREATE INDEX IF NOT EXISTS idx_files_language ON files(language);
CREATE INDEX IF NOT EXISTS idx_files_content_hash ON files(content_hash);

-- ============================================================================
-- SYMBOLS
-- ============================================================================

CREATE TABLE IF NOT EXISTS symbols (
    symbol_id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_id INTEGER NOT NULL,
    repo_id TEXT NOT NULL,
    name TEXT NOT NULL,                      -- Symbol name (class, function, etc.)
    qualified_name TEXT,                     -- Fully qualified name (e.g., com.example.Foo)
    kind TEXT NOT NULL,                      -- class, interface, function, method, variable, etc.
    start_line INTEGER NOT NULL,
    end_line INTEGER NOT NULL,
    start_col INTEGER,
    end_col INTEGER,
    signature TEXT,                          -- Type signature or function signature
    doc_comment TEXT,                        -- Extracted documentation
    modifiers JSON,                          -- public, private, static, etc.
    FOREIGN KEY(file_id) REFERENCES files(file_id) ON DELETE CASCADE,
    FOREIGN KEY(repo_id) REFERENCES repos(repo_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_symbols_repo_name ON symbols(repo_id, name);
CREATE INDEX IF NOT EXISTS idx_symbols_qualified_name ON symbols(repo_id, qualified_name);
CREATE INDEX IF NOT EXISTS idx_symbols_file ON symbols(file_id);
CREATE INDEX IF NOT EXISTS idx_symbols_kind ON symbols(repo_id, kind);

-- ============================================================================
-- EDGES (Symbol Relationships)
-- ============================================================================

CREATE TABLE IF NOT EXISTS edges (
    edge_id INTEGER PRIMARY KEY AUTOINCREMENT,
    repo_id TEXT NOT NULL,
    from_symbol_id INTEGER,                  -- Source symbol (can be NULL for file-level)
    to_symbol_id INTEGER,                    -- Target symbol (can be NULL for file-level)
    from_file_id INTEGER,                    -- Source file
    to_file_id INTEGER,                      -- Target file
    edge_type TEXT NOT NULL,                 -- import, reference, call, extends, implements
    line_number INTEGER,                     -- Line where relationship occurs
    metadata JSON,                           -- Additional edge data
    FOREIGN KEY(from_symbol_id) REFERENCES symbols(symbol_id) ON DELETE CASCADE,
    FOREIGN KEY(to_symbol_id) REFERENCES symbols(symbol_id) ON DELETE CASCADE,
    FOREIGN KEY(from_file_id) REFERENCES files(file_id) ON DELETE CASCADE,
    FOREIGN KEY(to_file_id) REFERENCES files(file_id) ON DELETE CASCADE,
    FOREIGN KEY(repo_id) REFERENCES repos(repo_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_edges_repo ON edges(repo_id);
CREATE INDEX IF NOT EXISTS idx_edges_from_symbol ON edges(from_symbol_id);
CREATE INDEX IF NOT EXISTS idx_edges_to_symbol ON edges(to_symbol_id);
CREATE INDEX IF NOT EXISTS idx_edges_from_file ON edges(from_file_id);
CREATE INDEX IF NOT EXISTS idx_edges_to_file ON edges(to_file_id);
CREATE INDEX IF NOT EXISTS idx_edges_type ON edges(repo_id, edge_type);

-- ============================================================================
-- MEMORIES (Conversation Context)
-- ============================================================================

CREATE TABLE IF NOT EXISTS memories (
    memory_id INTEGER PRIMARY KEY AUTOINCREMENT,
    repo_id TEXT NOT NULL,
    commit_hash TEXT NOT NULL,               -- Commit when memory was created
    session_id TEXT,                         -- Optional session grouping
    type TEXT NOT NULL,                      -- conversation, summary, decision, task
    content TEXT NOT NULL,                   -- Memory content
    embedding_id TEXT,                       -- Reference to vector store position
    file_refs JSON,                          -- ["src/foo.py", ...] for staleness detection
    metadata JSON,                           -- Additional memory data
    created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
    FOREIGN KEY(repo_id) REFERENCES repos(repo_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_memories_repo_commit ON memories(repo_id, commit_hash);
CREATE INDEX IF NOT EXISTS idx_memories_created ON memories(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memories_session ON memories(session_id);

CREATE INDEX IF NOT EXISTS idx_memories_type ON memories(repo_id, type);

-- ============================================================================
-- EMBEDDINGS (Vector Storage)
-- ============================================================================

CREATE TABLE IF NOT EXISTS embeddings (
    embedding_id INTEGER PRIMARY KEY AUTOINCREMENT,
    repo_id TEXT NOT NULL,
    embedding JSON NOT NULL,                 -- JSON string of vector array
    created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
    FOREIGN KEY(repo_id) REFERENCES repos(repo_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_embeddings_repo ON embeddings(repo_id);

-- ============================================================================
-- CHUNKS (Code Chunks for Vector Search)
-- ============================================================================

CREATE TABLE IF NOT EXISTS chunks (
    chunk_id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_id INTEGER NOT NULL,
    repo_id TEXT NOT NULL,
    commit_hash TEXT NOT NULL,
    content TEXT NOT NULL,                   -- Actual code chunk text
    start_line INTEGER NOT NULL,
    end_line INTEGER NOT NULL,
    embedding_id TEXT,                       -- Reference to FAISS index position
    chunk_type TEXT,                         -- function, class, block, etc.
    context_before TEXT,                     -- Preceding context (imports, comments)
    context_after TEXT,                      -- Following context
    indexed_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
    FOREIGN KEY(file_id) REFERENCES files(file_id) ON DELETE CASCADE,
    FOREIGN KEY(repo_id) REFERENCES repos(repo_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_chunks_repo ON chunks(repo_id, commit_hash);
CREATE INDEX IF NOT EXISTS idx_chunks_file ON chunks(file_id);
CREATE INDEX IF NOT EXISTS idx_chunks_embedding ON chunks(embedding_id);

-- ============================================================================
-- GRAPH METRICS (Precomputed Graph Statistics)
-- ============================================================================

CREATE TABLE IF NOT EXISTS graph_metrics (
    metric_id INTEGER PRIMARY KEY AUTOINCREMENT,
    repo_id TEXT NOT NULL,
    commit_hash TEXT NOT NULL,
    entity_type TEXT NOT NULL,               -- file, symbol
    entity_id TEXT NOT NULL,                 -- file_id or symbol_id
    metric_type TEXT NOT NULL,               -- centrality, page_rank, degree, etc.
    metric_value REAL NOT NULL,
    computed_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
    FOREIGN KEY(repo_id) REFERENCES repos(repo_id) ON DELETE CASCADE,
    UNIQUE(repo_id, commit_hash, entity_type, entity_id, metric_type)
);

CREATE INDEX IF NOT EXISTS idx_graph_metrics_repo ON graph_metrics(repo_id, commit_hash);
CREATE INDEX IF NOT EXISTS idx_graph_metrics_entity ON graph_metrics(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_graph_metrics_value ON graph_metrics(repo_id, metric_type, metric_value DESC);

-- ============================================================================
-- CACHE (LSP Response Cache)
-- ============================================================================

CREATE TABLE IF NOT EXISTS lsp_cache (
    cache_id INTEGER PRIMARY KEY AUTOINCREMENT,
    repo_id TEXT NOT NULL,
    file_path TEXT NOT NULL,
    content_hash TEXT NOT NULL,              -- Hash of file content
    method TEXT NOT NULL,                    -- textDocument/definition, hover, etc.
    position_line INTEGER,
    position_char INTEGER,
    response JSON NOT NULL,                  -- Cached LSP response
    created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
    access_count INTEGER DEFAULT 1,
    last_accessed_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
    FOREIGN KEY(repo_id) REFERENCES repos(repo_id) ON DELETE CASCADE,
    UNIQUE(repo_id, file_path, content_hash, method, position_line, position_char)
);

CREATE INDEX IF NOT EXISTS idx_lsp_cache_lookup ON lsp_cache(repo_id, file_path, content_hash, method);
CREATE INDEX IF NOT EXISTS idx_lsp_cache_access ON lsp_cache(last_accessed_at);

-- ============================================================================
-- SCHEMA VERSION
-- ============================================================================

CREATE TABLE IF NOT EXISTS schema_version (
    version TEXT PRIMARY KEY,
    applied_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);

INSERT OR IGNORE INTO schema_version (version) VALUES ('1.0.0');

-- ============================================================================
-- VIEWS
-- ============================================================================

-- View: File graph centrality (most connected files)
CREATE VIEW IF NOT EXISTS v_file_centrality AS
SELECT
    f.repo_id,
    f.file_id,
    f.path,
    f.language,
    COUNT(DISTINCT e.edge_id) as connection_count,
    gm.metric_value as centrality_score
FROM files f
LEFT JOIN edges e ON (f.file_id = e.from_file_id OR f.file_id = e.to_file_id)
LEFT JOIN graph_metrics gm ON (
    gm.entity_type = 'file'
    AND gm.entity_id = CAST(f.file_id AS TEXT)
    AND gm.metric_type = 'centrality'
)
GROUP BY f.file_id
ORDER BY connection_count DESC;

-- View: Symbol usage statistics
CREATE VIEW IF NOT EXISTS v_symbol_usage AS
SELECT
    s.repo_id,
    s.symbol_id,
    s.name,
    s.qualified_name,
    s.kind,
    f.path as file_path,
    COUNT(DISTINCT e.edge_id) as reference_count
FROM symbols s
JOIN files f ON s.file_id = f.file_id
LEFT JOIN edges e ON s.symbol_id = e.to_symbol_id AND e.edge_type = 'reference'
GROUP BY s.symbol_id
ORDER BY reference_count DESC;

-- View: Recent memories with staleness
CREATE VIEW IF NOT EXISTS v_recent_memories AS
SELECT
    m.memory_id,
    m.repo_id,
    m.commit_hash,
    m.type,
    m.content,
    m.file_refs,
    m.created_at,
    datetime(m.created_at, 'unixepoch') as created_at_human,
    r.last_indexed_commit,
    CASE
        WHEN m.commit_hash = r.last_indexed_commit THEN 0
        ELSE 1
    END as potentially_stale
FROM memories m
JOIN repos r ON m.repo_id = r.repo_id
ORDER BY m.created_at DESC;
