# Repository Indexing Guide

Complete guide to understanding and managing repository indexing in the MCP Code Intelligence Server.

---

## 🎯 Overview

Each repository is indexed separately and identified by a unique `repo_id`. The indexing system maintains:
- **Symbol database** (SQLite) - Definitions, references, graph
- **Vector embeddings** (FAISS) - Semantic search
- **LSP cache** - Type information

---

## 🔑 Repository Identification

### How repo_id is Generated

Every repository gets a unique identifier based on:
```
repo_id = SHA256(canonical_path + origin_url)[0:16]
```

**Example:**
```
Repository: /home/user/projects/my-app
Origin URL: git@github.com:user/my-app.git
repo_id: a3f5c8b2d1e4f7a9
```

This means:
- ✅ Same repo on different machines → different `repo_id` (different paths)
- ✅ Same repo cloned twice → different `repo_id` (different paths)
- ✅ Same path but different remote → different `repo_id`

### View Your Repository ID

```bash
# Using context.bootstrap tool
Use context.bootstrap for /path/to/your/repo

# Returns:
{
  "repo_id": "a3f5c8b2d1e4f7a9",
  "root_path": "/path/to/your/repo",
  "current_commit": "abc123...",
  "indexing": {
    "is_indexed": false,
    "last_indexed_commit": null,
    "needs_reindex": false
  }
}
```

---

## 📊 Indexing Lifecycle

### 1. First Use - Bootstrap

**What happens:**
- Creates repository entry in database
- Scans git-tracked files
- Analyzes file structure
- Checks indexing status
- **Does NOT index yet**

```bash
# In Claude Code or Cursor
Use context.bootstrap for /path/to/my-project
```

**Result:**
```json
{
  "repo_id": "a3f5c8b2d1e4f7a9",
  "indexing": {
    "is_indexed": false,
    "last_indexed_commit": null,
    "needs_reindex": false
  },
  "files": {
    "total": 245,
    "by_language": {
      "java": 120,
      "python": 45
    }
  },
  "summary": "Repository is not yet indexed. Run indexing to enable semantic search and symbol queries. 245 files found."
}
```

### 2. Triggering Indexing

**Option A: Automatic (on first search)**

When you run `context.search` for the first time, the indexer service will automatically index files as needed:

```bash
# This will trigger indexing if not done
Use context.search to find "authentication logic" in /path/to/my-project
```

**What happens:**
- Python indexer service receives search request
- Detects repository not indexed
- Indexes relevant files automatically
- Performs the search
- Caches embeddings for future searches

**Option B: Manual Pre-indexing (Recommended for large repos)**

For large repositories, you can pre-index to avoid delays during first search:

```bash
# Start indexing via indexer service API
curl -X POST http://127.0.0.1:8765/index \
  -H "Content-Type: application/json" \
  -d '{
    "repo_id": "a3f5c8b2d1e4f7a9",
    "file_path": "src/Main.java",
    "content": "...",
    "language": "java"
  }'
```

Or use the initialization tool (if you add it as an MCP tool - see below).

### 3. Incremental Updates

**When code changes:**
- Git watcher detects file modifications
- Only changed files are re-indexed
- Embeddings updated incrementally
- Graph edges recalculated

**Automatic re-indexing triggers:**
- New commit detected (when `current_commit` ≠ `last_indexed_commit`)
- File modifications detected
- Periodic background indexing (if `MCP_AUTO_INDEX=true`)

**Check if re-indexing needed:**
```bash
Use context.bootstrap for /path/to/my-project

# Look for:
"indexing": {
  "is_indexed": true,
  "last_indexed_commit": "abc123",
  "needs_reindex": true  # ← Repository has changed
}
```

---

## 🗂️ Multi-Repository Management

### Each Repository is Isolated

The system can index and manage **multiple repositories simultaneously**:

```
Database Structure:
├── repos table
│   ├── repo_id: a3f5c8b2d1e4f7a9 → /path/to/project-a
│   ├── repo_id: b6e8f3a1c5d2e9f7 → /path/to/project-b
│   └── repo_id: c9f2a7b4d6e1f3a8 → /path/to/project-c
│
├── files table
│   ├── file_id: 1, repo_id: a3f5... → project-a/src/Main.java
│   ├── file_id: 2, repo_id: a3f5... → project-a/src/User.java
│   ├── file_id: 3, repo_id: b6e8... → project-b/app.py
│   └── ...
│
├── symbols table
│   ├── symbol_id: 1, file_id: 1 → Main class
│   ├── symbol_id: 2, file_id: 2 → User class
│   └── ...
│
└── Vector Stores (FAISS)
    ├── repo_a3f5c8b2.index → Project A embeddings
    ├── repo_b6e8f3a1.index → Project B embeddings
    └── repo_c9f2a7b4.index → Project C embeddings
```

### Working with Multiple Repositories

```bash
# Bootstrap multiple projects
Use context.bootstrap for /path/to/frontend
Use context.bootstrap for /path/to/backend
Use context.bootstrap for /path/to/shared-lib

# Each gets its own repo_id
# frontend:   repo_id: aaa111...
# backend:    repo_id: bbb222...
# shared-lib: repo_id: ccc333...

# Search in specific repositories
Use context.search to find "API endpoint" in /path/to/backend
Use context.search to find "React component" in /path/to/frontend

# Symbols are also repository-specific
Use symbol.definition to find "AuthService" in /path/to/backend
```

### Repository Isolation Benefits

✅ **No conflicts**: Same class names in different repos don't collide
✅ **Independent indexing**: Each repo indexes at its own pace
✅ **Clean separation**: Frontend and backend symbols kept separate
✅ **Efficient search**: Only searches relevant repository

---

## ⚙️ Configuration

### Supported Languages

Currently indexed:
```bash
# Java
*.java

# Python
*.py
```

**Configurable in:**
```json
// config.json or environment
{
  "indexing": {
    "supported_languages": ["java", "python"]
  }
}
```

Future support planned: TypeScript, JavaScript, Go, Rust

### Indexing Options

**Environment Variables:**
```bash
# Auto-indexing
export MCP_AUTO_INDEX=true              # Enable automatic indexing
export MCP_AUTO_INDEX_INTERVAL=300000   # Re-index every 5 minutes

# Batch processing
export MCP_BATCH_SIZE=10                # Files to process in parallel

# File size limits
export MCP_MAX_FILE_SIZE=1048576        # 1MB max (default)

# Data storage
export MCP_DATA_DIR=~/.mcp-code-intelligence
```

**Config File (`~/.mcp-code-intelligence/config.json`):**
```json
{
  "indexing": {
    "auto_index": true,
    "auto_index_interval": 300000,
    "batch_size": 10,
    "max_file_size": 1048576,
    "supported_languages": ["java", "python"]
  }
}
```

---

## 🔍 Checking Indexing Status

### 1. Via context.bootstrap

```bash
Use context.bootstrap for /path/to/repo
```

**Response shows:**
- `is_indexed`: Whether repository has been indexed
- `last_indexed_commit`: Last commit that was indexed
- `needs_reindex`: Whether current commit differs from indexed commit

### 2. Via diagnostics.repo_stats

```bash
Use diagnostics.repo_stats for repo_id a3f5c8b2d1e4f7a9
```

**Returns detailed statistics:**
```json
{
  "repo_id": "a3f5c8b2d1e4f7a9",
  "files": {
    "total": 245,
    "indexed": 240,
    "pending": 5
  },
  "symbols": {
    "classes": 89,
    "functions": 523,
    "total": 612
  },
  "chunks": {
    "total": 1823,
    "avg_per_file": 7.6
  },
  "graph": {
    "edges": 1456,
    "import_edges": 234,
    "reference_edges": 1222
  },
  "last_indexed": "2026-02-01T10:30:00Z",
  "index_age_hours": 2.5
}
```

### 3. Via diagnostics.health

```bash
Use diagnostics.health
```

**Shows indexer service status:**
```json
{
  "status": "healthy",
  "components": {
    "indexer": {
      "status": "healthy",
      "response_time_ms": 45,
      "repositories_indexed": 3
    }
  }
}
```

---

## 🚀 Best Practices

### For New Repositories

```bash
# 1. Bootstrap first (fast - just metadata)
Use context.bootstrap for /path/to/new-project

# 2. Let first search trigger indexing (lazy approach)
Use context.search to find "main entry point" in /path/to/new-project

# Or 2. Pre-index for better performance (proactive approach)
# [Future: Add an index.full tool to MCP]
```

### For Large Repositories (10k+ files)

```bash
# 1. Reduce batch size to avoid memory issues
export MCP_BATCH_SIZE=5

# 2. Increase file size limit if needed
export MCP_MAX_FILE_SIZE=2097152  # 2MB

# 3. Enable auto-indexing for background updates
export MCP_AUTO_INDEX=true
export MCP_AUTO_INDEX_INTERVAL=600000  # Every 10 minutes

# 4. Use workspace-specific cache
export MCP_DATA_DIR=/path/to/project/.mcp-cache
```

### For Active Development

```bash
# Enable incremental indexing
export MCP_AUTO_INDEX=true

# This ensures:
# - Git changes detected automatically
# - Only modified files re-indexed
# - Search results stay fresh
```

### For Multiple Workspaces

```bash
# Option 1: Shared data directory (default)
export MCP_DATA_DIR=~/.mcp-code-intelligence
# All repos indexed in one database

# Option 2: Workspace-specific directories
export MCP_DATA_DIR=${PWD}/.mcp-cache
# Each workspace has isolated index
```

---

## 🧪 Example Workflows

### Workflow 1: Starting with a New Codebase

```bash
# Step 1: Bootstrap to see repository structure
Use context.bootstrap for /home/user/my-app

# Output shows:
# - 340 Java files, 120 Python files
# - Not yet indexed
# - Top files by recent activity

# Step 2: Search triggers automatic indexing
Use context.search to find "database connection pool" in /home/user/my-app

# Indexer processes files in background
# First search may take 30-60 seconds for large repos
# Subsequent searches are instant (<500ms)

# Step 3: Verify indexing complete
Use context.bootstrap for /home/user/my-app

# Output now shows:
# - is_indexed: true
# - last_indexed_commit: current commit
# - Top files by centrality (most connected)
```

### Workflow 2: Working on Multiple Projects

```bash
# Bootstrap all your projects
Use context.bootstrap for /home/user/frontend
Use context.bootstrap for /home/user/backend
Use context.bootstrap for /home/user/mobile

# Each gets unique repo_id:
# frontend: f3a5c2b1...
# backend:  b6e8d4a7...
# mobile:   m9c2f8e1...

# Search stays scoped to each repo
Use context.search to find "user authentication" in /home/user/backend
# Only searches backend repo

Use context.search to find "login form" in /home/user/frontend
# Only searches frontend repo
```

### Workflow 3: Monitoring Index Health

```bash
# Check overall system health
Use diagnostics.health

# Check specific repository stats
Use diagnostics.repo_stats for repo_id f3a5c2b1

# View indexing performance
Use diagnostics.metrics

# Look at recent indexing logs
Use diagnostics.logs with limit 50
```

---

## ❓ FAQ

### How do I know if my repository needs indexing?

```bash
Use context.bootstrap for /path/to/repo

# Check the response:
"indexing": {
  "is_indexed": false,        # ← Not indexed yet
  "needs_reindex": false
}
```

### How long does indexing take?

**Typical times:**
- Small repo (100 files): 5-10 seconds
- Medium repo (1,000 files): 30-60 seconds
- Large repo (10,000 files): 5-10 minutes

**Factors:**
- File count and size
- CPU speed
- Disk I/O
- Batch size configuration

### Can I index non-Java/Python repositories?

Currently, only Java and Python are fully supported. Other languages will be ignored during indexing.

**Future support:** TypeScript, JavaScript, Go, Rust (planned)

### What happens if I change branches?

```bash
# Branch switch detected as commit change
git checkout feature-branch

# Bootstrap shows:
"indexing": {
  "is_indexed": true,
  "last_indexed_commit": "abc123",  # Old branch
  "needs_reindex": true              # ← Current commit different
}

# Next search will trigger re-indexing of changed files
```

### How do I force a full re-index?

```bash
# Option 1: Delete the repository from database
# (Currently requires direct DB access - future MCP tool planned)

# Option 2: Change repo_id by renaming remote
git remote rename origin old-origin
git remote add origin <new-url>

# New repo_id generated, treated as new repository
```

### Where is the index data stored?

```bash
# Default location
~/.mcp-code-intelligence/
├── code-intelligence.db          # SQLite database
└── vectors/
    ├── repo_a3f5c8b2.faiss       # FAISS index
    └── repo_b6e8f3a1.faiss

# Check current location
echo $MCP_DATA_DIR
```

### Can I delete old repository indexes?

Yes, but currently requires manual database access:

```bash
# Future MCP tool (planned):
Use index.delete for repo_id a3f5c8b2d1e4f7a9

# Manual approach (current):
# 1. Find repo_id via context.bootstrap
# 2. Delete from database:
sqlite3 ~/.mcp-code-intelligence/code-intelligence.db
> DELETE FROM repos WHERE repo_id = 'a3f5c8b2d1e4f7a9';
> DELETE FROM files WHERE repo_id = 'a3f5c8b2d1e4f7a9';
# ... etc
```

---

## 🔧 Troubleshooting

### Repository not indexing

**Check indexer service:**
```bash
curl http://127.0.0.1:8765/health

# Should return:
{"status": "healthy", ...}
```

**Check logs:**
```bash
Use diagnostics.logs with limit 50

# Look for indexing errors
```

### Search returns no results

**Verify repository is indexed:**
```bash
Use context.bootstrap for /path/to/repo

# Check:
"is_indexed": true  # Should be true
```

**Check file language support:**
```bash
# Only .java and .py files are indexed
# Make sure your search targets supported files
```

### Index seems stale

**Check if re-indexing needed:**
```bash
Use context.bootstrap for /path/to/repo

# Look for:
"needs_reindex": true
```

**Trigger re-index:**
```bash
# Commit your changes (updates current_commit)
git commit -am "Changes"

# Next search will trigger re-indexing
Use context.search to find "..." in /path/to/repo
```

---

## 📝 Summary

**Key Takeaways:**

1. Each repository gets a unique `repo_id` based on path + origin URL
2. Repositories are indexed separately with isolated data
3. `context.bootstrap` shows status but doesn't index
4. First `context.search` triggers automatic indexing
5. Only changed files are re-indexed (incremental updates)
6. Multiple repositories can be managed simultaneously
7. Currently supports Java and Python files only

**Quick Commands:**

```bash
# Check status
Use context.bootstrap for /path/to/repo

# Trigger indexing (via search)
Use context.search to find "query" in /path/to/repo

# Monitor health
Use diagnostics.health
Use diagnostics.repo_stats for repo_id <id>

# View logs
Use diagnostics.logs with limit 50
```

---

**Ready to index your repositories!** 🚀

For more information:
- [API Reference](API.md) - All available tools
- [Examples](EXAMPLES.md) - Real-world workflows
- [Architecture](ARCHITECTURE.md) - Technical deep dive
