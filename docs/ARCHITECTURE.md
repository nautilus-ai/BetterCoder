# Architecture Documentation

## System Design

### Component Overview

The MCP Code Intelligence Server consists of two main components:

1. **MCP Server (Node.js/TypeScript)**: Handles MCP protocol, LSP bridge, memory management, graph queries
2. **Indexer Service (Python)**: Handles parsing, embeddings, vector search

### Communication Flow

```
Agent → MCP Server → SQLite (metadata)
                  → Python Indexer Service → FAISS (vectors)
                  → LSP Servers (JDT LS, Pyright)
```

---

## Project Structure

```
mcp-code-intelligence/
├── packages/
│   ├── server/                    # Node.js/TypeScript MCP server
│   │   ├── src/
│   │   │   ├── index.ts          # MCP server entry point
│   │   │   ├── tools/            # MCP tool implementations
│   │   │   │   ├── memory.ts     # memory.* tools
│   │   │   │   ├── context.ts    # context.* tools
│   │   │   │   ├── symbol.ts     # symbol.* tools
│   │   │   │   └── lsp.ts        # lsp.* tools
│   │   │   ├── storage/          # Database layer
│   │   │   │   ├── db.ts         # SQLite client
│   │   │   │   ├── schema.sql    # Database schema
│   │   │   │   └── migrations/   # Schema migrations
│   │   │   ├── lsp/              # LSP bridge
│   │   │   │   ├── manager.ts    # LSP lifecycle manager
│   │   │   │   ├── client.ts     # Base LSP client
│   │   │   │   ├── java.ts       # Eclipse JDT LS wrapper
│   │   │   │   └── python.ts     # Pyright wrapper
│   │   │   ├── indexer-client.ts # IPC client to Python service
│   │   │   └── repo.ts           # Repo identity logic
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── README.md
│   │
│   └── indexer/                   # Python indexer service
│       ├── src/
│       │   ├── main.py           # HTTP/JSON-RPC service entry
│       │   ├── api/
│       │   │   └── routes.py     # API routes
│       │   ├── parser/           # Code parsing
│       │   │   ├── tree_sitter.py # Base Tree-sitter wrapper
│       │   │   ├── java.py       # Java symbol extraction
│       │   │   └── python.py     # Python symbol extraction
│       │   ├── embeddings/       # Embeddings
│       │   │   ├── model.py      # Local embedding model
│       │   │   └── chunker.py    # Code chunking strategies
│       │   ├── vector/           # Vector store
│       │   │   └── store.py      # FAISS index manager
│       │   └── graph/            # Graph builder
│       │       └── builder.py    # Build symbol graph
│       ├── requirements.txt
│       ├── pyproject.toml
│       └── README.md
│
├── schema/
│   ├── database.sql              # SQLite schema
│   └── migrations/               # Schema version migrations
│
├── docs/
│   ├── PLAN.md                   # Implementation plan
│   ├── ARCHITECTURE.md           # This file
│   ├── API.md                    # MCP tool API reference
│   └── DEVELOPMENT.md            # Dev setup guide
│
├── tests/
│   ├── server/                   # MCP server tests
│   └── indexer/                  # Python indexer tests
│
├── examples/
│   └── agent-workflow.md         # Example agent usage
│
├── .gitignore
└── README.md
```

---

## Data Storage

### SQLite Schema

**Design Principles:**
- Single SQLite file per system (shared by MCP server and indexer)
- Repo-scoped: all tables include `repo_id`
- Commit-anchored: versioned data includes `commit_hash`
- Efficient indexes for common queries

**Core Tables:**

#### `repos`
Tracks indexed repositories.

```sql
CREATE TABLE repos (
    repo_id TEXT PRIMARY KEY,        -- hash(root_path + origin_url)
    root_path TEXT NOT NULL,
    origin_url TEXT,
    last_indexed_commit TEXT,
    last_indexed_at INTEGER,
    metadata JSON
);
```

#### `files`
Indexed files with content hashes for staleness detection.

```sql
CREATE TABLE files (
    file_id INTEGER PRIMARY KEY,
    repo_id TEXT NOT NULL,
    path TEXT NOT NULL,
    commit_hash TEXT NOT NULL,
    language TEXT,
    content_hash TEXT,              -- SHA256 for staleness
    indexed_at INTEGER,
    UNIQUE(repo_id, path, commit_hash),
    FOREIGN KEY(repo_id) REFERENCES repos(repo_id)
);
CREATE INDEX idx_files_repo ON files(repo_id, commit_hash);
```

#### `symbols`
Functions, classes, methods extracted via Tree-sitter.

```sql
CREATE TABLE symbols (
    symbol_id INTEGER PRIMARY KEY,
    file_id INTEGER NOT NULL,
    repo_id TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,             -- class, function, method, variable
    start_line INTEGER,
    end_line INTEGER,
    signature TEXT,                 -- type signature if available
    FOREIGN KEY(file_id) REFERENCES files(file_id),
    FOREIGN KEY(repo_id) REFERENCES repos(repo_id)
);
CREATE INDEX idx_symbols_repo_name ON symbols(repo_id, name);
CREATE INDEX idx_symbols_file ON symbols(file_id);
```

#### `edges`
Symbol relationships (imports, references, calls).

```sql
CREATE TABLE edges (
    edge_id INTEGER PRIMARY KEY,
    repo_id TEXT NOT NULL,
    from_symbol_id INTEGER,
    to_symbol_id INTEGER,
    from_file_id INTEGER,
    to_file_id INTEGER,
    edge_type TEXT NOT NULL,        -- import, reference, call, extends
    FOREIGN KEY(from_symbol_id) REFERENCES symbols(symbol_id),
    FOREIGN KEY(to_symbol_id) REFERENCES symbols(symbol_id),
    FOREIGN KEY(repo_id) REFERENCES repos(repo_id)
);
CREATE INDEX idx_edges_repo ON edges(repo_id);
CREATE INDEX idx_edges_from ON edges(from_symbol_id);
CREATE INDEX idx_edges_to ON edges(to_symbol_id);
```

#### `memories`
Conversation memory, commit-anchored.

```sql
CREATE TABLE memories (
    memory_id INTEGER PRIMARY KEY,
    repo_id TEXT NOT NULL,
    commit_hash TEXT NOT NULL,
    session_id TEXT,
    type TEXT NOT NULL,             -- conversation, summary, decision
    content TEXT NOT NULL,
    embedding_id TEXT,              -- reference to vector store
    file_refs JSON,                 -- ["src/foo.py", ...] for staleness
    created_at INTEGER,
    FOREIGN KEY(repo_id) REFERENCES repos(repo_id)
);
CREATE INDEX idx_memories_repo_commit ON memories(repo_id, commit_hash);
CREATE INDEX idx_memories_created ON memories(created_at DESC);
```

#### `chunks`
Code chunks for vector search.

```sql
CREATE TABLE chunks (
    chunk_id INTEGER PRIMARY KEY,
    file_id INTEGER NOT NULL,
    repo_id TEXT NOT NULL,
    commit_hash TEXT NOT NULL,
    content TEXT NOT NULL,
    start_line INTEGER,
    end_line INTEGER,
    embedding_id TEXT,              -- reference to FAISS index position
    FOREIGN KEY(file_id) REFERENCES files(file_id),
    FOREIGN KEY(repo_id) REFERENCES repos(repo_id)
);
CREATE INDEX idx_chunks_repo ON chunks(repo_id, commit_hash);
CREATE INDEX idx_chunks_file ON chunks(file_id);
```

---

### Vector Store (FAISS)

**Storage:**
- One FAISS index per repo: `{repo_id}.faiss`
- Mapping file: `{repo_id}_mapping.json` (chunk_id → FAISS index position)

**Index Type:**
- `IndexFlatL2` for MVP (exact search, ~100k vectors)
- Future: `IndexIVFFlat` or `IndexHNSW` for larger repos

**Embedding Model:**
- `all-MiniLM-L6-v2` (384 dimensions, fast, local)
- Pluggable design for future model upgrades

---

## Component Details

### MCP Server (Node.js/TypeScript)

**Responsibilities:**
- Implement MCP protocol
- Route tool calls to appropriate handlers
- Manage LSP server lifecycle
- Query SQLite for metadata
- Call Python indexer service for embeddings/parsing

**Key Classes:**

#### `MCPServer`
Main server class using `@modelcontextprotocol/sdk`.

```typescript
class MCPServer {
  private db: Database;
  private lspManager: LSPManager;
  private indexerClient: IndexerClient;

  async handleToolCall(tool: string, params: any): Promise<any> {
    if (tool.startsWith('memory.')) return this.handleMemory(tool, params);
    if (tool.startsWith('context.')) return this.handleContext(tool, params);
    if (tool.startsWith('symbol.')) return this.handleSymbol(tool, params);
    if (tool.startsWith('lsp.')) return this.handleLSP(tool, params);
  }
}
```

#### `LSPManager`
Manages LSP server instances per language/repo.

```typescript
class LSPManager {
  private servers: Map<string, LSPClient> = new Map();

  async getServer(language: string, rootPath: string): Promise<LSPClient> {
    const key = `${language}:${rootPath}`;
    if (!this.servers.has(key)) {
      this.servers.set(key, await this.spawn(language, rootPath));
    }
    return this.servers.get(key)!;
  }

  private async spawn(language: string, rootPath: string): Promise<LSPClient> {
    switch (language) {
      case 'java': return new JavaLSPClient(rootPath);
      case 'python': return new PythonLSPClient(rootPath);
      default: throw new Error(`Unsupported: ${language}`);
    }
  }
}
```

#### `IndexerClient`
HTTP client to Python indexer service.

```typescript
class IndexerClient {
  async embed(texts: string[]): Promise<number[][]> {
    return this.post('/embed', { texts });
  }

  async parseFile(repo_id: string, file: string, language: string): Promise<Symbol[]> {
    return this.post('/parse', { repo_id, file, language });
  }

  async search(repo_id: string, query: string, limit: number): Promise<SearchResult[]> {
    return this.post('/search', { repo_id, query, limit });
  }
}
```

---

### Indexer Service (Python)

**Responsibilities:**
- Parse code with Tree-sitter
- Extract symbols and build graph
- Chunk code for embeddings
- Run local embedding model
- Manage FAISS index
- Provide HTTP API for MCP server

**Key Modules:**

#### `parser/tree_sitter.py`
Base Tree-sitter wrapper.

```python
class TreeSitterParser:
    def __init__(self, language: str):
        self.parser = Parser()
        self.parser.set_language(LANGUAGES[language])

    def parse(self, source: str) -> Tree:
        return self.parser.parse(bytes(source, "utf8"))
```

#### `parser/java.py`
Java-specific symbol extraction.

```python
class JavaParser(TreeSitterParser):
    def extract_symbols(self, source: str) -> List[Symbol]:
        tree = self.parse(source)
        symbols = []

        # Extract classes
        for node in self.query(tree, "(class_declaration) @class"):
            symbols.append(Symbol(
                name=node.child_by_field_name("name").text,
                kind="class",
                start_line=node.start_point[0],
                end_line=node.end_point[0]
            ))

        # Extract methods, imports, etc.
        ...
        return symbols
```

#### `embeddings/model.py`
Local embedding model.

```python
from sentence_transformers import SentenceTransformer

class EmbeddingModel:
    def __init__(self, model_name="all-MiniLM-L6-v2"):
        self.model = SentenceTransformer(model_name)

    def embed(self, texts: List[str]) -> np.ndarray:
        return self.model.encode(texts, convert_to_numpy=True)
```

#### `vector/store.py`
FAISS index manager.

```python
import faiss
import json

class VectorStore:
    def __init__(self, repo_id: str, dimension=384):
        self.repo_id = repo_id
        self.index = faiss.IndexFlatL2(dimension)
        self.mapping = {}  # chunk_id → index position

    def add(self, chunk_id: int, embedding: np.ndarray):
        pos = self.index.ntotal
        self.index.add(embedding.reshape(1, -1))
        self.mapping[chunk_id] = pos

    def search(self, query_embedding: np.ndarray, k=10) -> List[int]:
        distances, indices = self.index.search(query_embedding.reshape(1, -1), k)
        return [self.reverse_mapping[i] for i in indices[0]]

    def save(self):
        faiss.write_index(self.index, f"{self.repo_id}.faiss")
        with open(f"{self.repo_id}_mapping.json", "w") as f:
            json.dump(self.mapping, f)
```

---

## Key Algorithms

### Repo Identity

```python
def compute_repo_id(root_path: str, origin_url: str) -> str:
    """Generate stable repo identifier."""
    canonical_path = os.path.realpath(root_path)
    data = f"{canonical_path}:{origin_url or ''}"
    return hashlib.sha256(data.encode()).hexdigest()[:16]
```

### Memory Staleness Detection

```typescript
function isMemoryStale(memory: Memory, currentCommit: string): boolean {
  const fileRefs = JSON.parse(memory.file_refs || '[]');

  for (const filePath of fileRefs) {
    const currentHash = getFileHash(memory.repo_id, filePath, currentCommit);
    const memoryHash = getFileHash(memory.repo_id, filePath, memory.commit_hash);

    if (currentHash !== memoryHash) {
      return true;  // File changed since memory was created
    }
  }

  return false;
}
```

### Graph-Aware Reranking

```python
def rerank_with_graph(results: List[SearchResult], repo_id: str) -> List[SearchResult]:
    """Boost results that are graph-adjacent to top results."""
    if not results:
        return results

    # Get files from top 3 results
    top_files = [r.file for r in results[:3]]

    # Find graph-adjacent files (imports, references)
    adjacent = get_adjacent_files(repo_id, top_files, depth=1)

    # Boost scores for adjacent files
    for result in results:
        if result.file in adjacent:
            result.score *= 1.5  # 50% boost

    return sorted(results, key=lambda r: r.score, reverse=True)
```

---

## Performance Considerations

### Latency Targets

- `context.bootstrap`: < 300ms (precomputed graph centrality)
- `context.search`: < 500ms (FAISS ANN search + rerank)
- `symbol.definition`: < 100ms (indexed query)
- `lsp.definition`: < 200ms (LSP roundtrip + cache)

### Caching Strategy

1. **LSP responses**: Cache per file+version (content hash)
2. **Graph centrality**: Precompute on index, store in DB
3. **Embeddings**: Never recompute unless chunk changes
4. **Memory summaries**: Cache rolling summaries per commit

### Incremental Updates

```python
def incremental_index(repo_id: str, changed_files: List[str]):
    """Only re-index changed files."""
    for file_path in changed_files:
        # Remove old symbols/chunks
        delete_file_data(repo_id, file_path)

        # Re-parse and insert
        symbols = parse_file(file_path)
        chunks = chunk_file(file_path)

        insert_symbols(repo_id, file_path, symbols)
        insert_chunks(repo_id, file_path, chunks)

        # Update graph edges
        update_edges(repo_id, symbols)
```

---

## Security & Privacy

- **Local-only by default**: No data leaves the machine
- **Repo isolation**: Strict `repo_id` scoping prevents cross-repo leaks
- **No credentials in memory**: Don't store auth tokens or secrets
- **File permissions**: Respect OS-level file permissions

---

## Error Handling

### LSP Server Failures

```typescript
class LSPClient {
  private restartCount = 0;

  async request(method: string, params: any): Promise<any> {
    try {
      return await this.server.request(method, params);
    } catch (err) {
      if (this.restartCount < 3) {
        this.restartCount++;
        await this.restart();
        return this.request(method, params);  // Retry
      }
      throw err;
    }
  }
}
```

### Indexer Service Downtime

```typescript
class IndexerClient {
  async search(query: string): Promise<SearchResult[]> {
    try {
      return await this.post('/search', { query });
    } catch (err) {
      // Fallback to keyword search in SQLite
      return fallbackKeywordSearch(query);
    }
  }
}
```

---

## Future Optimizations

- **Parallel indexing**: Use worker threads for large repos
- **Incremental embeddings**: Only re-embed changed chunks
- **Index pruning**: Remove symbols from deleted files
- **Multi-repo support**: Shared LSP servers across repos
- **Remote caching**: Optional Redis for team sharing

---

**Last Updated:** 2026-01-31
