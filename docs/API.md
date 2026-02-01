# MCP Code Intelligence Server - API Documentation

Complete reference for all 16 MCP tools provided by the Code Intelligence Server.

## Table of Contents

- [Memory Tools](#memory-tools)
- [Context Tools](#context-tools)
- [Symbol Tools](#symbol-tools)
- [LSP Tools](#lsp-tools)
- [Diagnostics Tools](#diagnostics-tools)

---

## Memory Tools

Long-term conversation memory anchored to repository and commit.

### memory.upsert

Store conversation memory for later recall.

**Arguments:**
- `repo_path` (string, required): Path to the repository
- `content` (string, required): Memory content to store
- `type` (string, required): Type of memory
  - `conversation`: General conversation notes
  - `summary`: Summary of work done
  - `decision`: Important decisions made
  - `task`: TODO items or pending tasks
- `file_refs` (array of strings, optional): Files mentioned in this memory
- `session_id` (string, optional): Session identifier for grouping

**Returns:**
```json
{
  "memory_id": 123,
  "repo_id": "abc123...",
  "commit_hash": "1a2b3c4d...",
  "staleness_score": 0.0
}
```

**Example:**
```typescript
await tool('memory.upsert', {
  repo_path: '/path/to/repo',
  content: 'Implemented JWT authentication with refresh tokens',
  type: 'decision',
  file_refs: ['src/auth/JwtService.java', 'src/config/SecurityConfig.java'],
  session_id: 'feature-auth'
});
```

---

### memory.search

Search repository memory with semantic similarity.

**Arguments:**
- `repo_path` (string, required): Path to the repository
- `query` (string, required): Search query
- `limit` (number, optional): Maximum results (default: 10)

**Returns:**
```json
{
  "memories": [
    {
      "memory_id": 123,
      "content": "Implemented JWT authentication...",
      "type": "decision",
      "similarity": 0.95,
      "staleness_score": 0.1,
      "adjusted_score": 0.90,
      "is_stale": false,
      "commit_hash": "1a2b3c4d...",
      "created_at": "2026-01-15T10:30:00Z"
    }
  ],
  "fresh_count": 8,
  "stale_count": 2
}
```

**Example:**
```typescript
await tool('memory.search', {
  repo_path: '/path/to/repo',
  query: 'authentication security decisions',
  limit: 5
});
```

---

### memory.summarize

Get rolling summary of repository context.

**Arguments:**
- `repo_path` (string, required): Path to the repository

**Returns:**
```json
{
  "memory_stats": {
    "total": 45,
    "fresh": 40,
    "stale": 5,
    "by_type": {
      "conversation": 20,
      "decision": 15,
      "summary": 5,
      "task": 5
    }
  },
  "key_decisions": [
    "Implemented JWT authentication",
    "Migrated to PostgreSQL"
  ],
  "active_tasks": [
    "Add email validation",
    "Write integration tests"
  ],
  "context_summary": "Working on authentication and database migration..."
}
```

**Example:**
```typescript
await tool('memory.summarize', {
  repo_path: '/path/to/repo'
});
```

---

## Context Tools

Repository-wide context and navigation.

### context.bootstrap

Get initial context when starting a new session.

**Arguments:**
- `repo_path` (string, required): Path to the repository

**Returns:**
```json
{
  "repo_id": "abc123...",
  "root_path": "/path/to/repo",
  "origin_url": "https://github.com/user/repo.git",
  "current_commit": "1a2b3c4d...",
  "is_dirty": false,
  "files": {
    "by_language": {
      "java": 45,
      "python": 12
    },
    "recent_changes": [
      "src/Main.java",
      "src/config/AppConfig.java"
    ],
    "top_by_centrality": [
      {"file": "src/Main.java", "score": 0.95},
      {"file": "src/utils/Helper.java", "score": 0.87}
    ]
  },
  "key_insights": [
    "Most active: src/Main.java",
    "Central hub: src/utils/Helper.java"
  ]
}
```

**Example:**
```typescript
await tool('context.bootstrap', {
  repo_path: '/path/to/repo'
});
```

---

### context.search

Semantic code search across the repository.

**Arguments:**
- `repo_path` (string, required): Path to the repository
- `query` (string, required): Search query
- `limit` (number, optional): Maximum results (default: 10)

**Returns:**
```json
{
  "results": [
    {
      "file_path": "src/auth/JwtService.java",
      "start_line": 45,
      "end_line": 65,
      "content": "public String generateToken(User user) {...}",
      "score": 0.92,
      "symbol_name": "generateToken"
    }
  ],
  "reranked": true
}
```

**Example:**
```typescript
await tool('context.search', {
  repo_path: '/path/to/repo',
  query: 'JWT token generation validation',
  limit: 5
});
```

---

### context.related

Find files related to a given file via imports/references.

**Arguments:**
- `repo_path` (string, required): Path to the repository
- `file_path` (string, required): Relative path to the file
- `depth` (number, optional): Traversal depth (default: 1, max: 3)

**Returns:**
```json
{
  "related_files": [
    {
      "file_path": "src/service/UserService.java",
      "edge_type": "import",
      "distance": 1
    },
    {
      "file_path": "src/model/User.java",
      "edge_type": "import",
      "distance": 2
    }
  ],
  "by_edge_type": {
    "import": 5,
    "reference": 3
  }
}
```

**Example:**
```typescript
await tool('context.related', {
  repo_path: '/path/to/repo',
  file_path: 'src/controller/UserController.java',
  depth: 2
});
```

---

## Symbol Tools

Symbol-level code navigation and analysis.

### symbol.definition

Find the definition of a symbol (class, method, function).

**Arguments:**
- `repo_path` (string, required): Path to the repository
- `name` (string, required): Symbol name
- `context_file` (string, optional): Prefer symbols from this file

**Returns:**
```json
{
  "symbols": [
    {
      "name": "UserService",
      "qualified_name": "com.app.service.UserService",
      "kind": "class",
      "file_path": "src/service/UserService.java",
      "start_line": 10,
      "end_line": 85,
      "signature": "@Service public class UserService",
      "doc_comment": "Service layer for user management"
    }
  ]
}
```

**Example:**
```typescript
await tool('symbol.definition', {
  repo_path: '/path/to/repo',
  name: 'UserService'
});
```

---

### symbol.references

Find all references to a symbol.

**Arguments:**
- `repo_path` (string, required): Path to the repository
- `name` (string, required): Symbol name

**Returns:**
```json
{
  "references": [
    {
      "file_path": "src/controller/UserController.java",
      "line": 15,
      "context": "private UserService userService;"
    },
    {
      "file_path": "src/config/AppConfig.java",
      "line": 23,
      "context": "return new UserService(userRepo);"
    }
  ],
  "reference_count": 2
}
```

**Example:**
```typescript
await tool('symbol.references', {
  repo_path: '/path/to/repo',
  name: 'UserService'
});
```

---

### symbol.graph

Build a dependency graph starting from a symbol.

**Arguments:**
- `repo_path` (string, required): Path to the repository
- `symbol_name` (string, required): Starting symbol
- `depth` (number, optional): Graph depth (default: 1, max: 3)

**Returns:**
```json
{
  "nodes": [
    {
      "symbol_id": 123,
      "name": "UserController",
      "kind": "class",
      "file_path": "src/controller/UserController.java"
    },
    {
      "symbol_id": 124,
      "name": "UserService",
      "kind": "class",
      "file_path": "src/service/UserService.java"
    }
  ],
  "edges": [
    {
      "from": 123,
      "to": 124,
      "type": "reference"
    }
  ],
  "node_count": 5,
  "edge_count": 4
}
```

**Example:**
```typescript
await tool('symbol.graph', {
  repo_path: '/path/to/repo',
  symbol_name: 'UserController',
  depth: 2
});
```

---

## LSP Tools

IDE-like features via Language Server Protocol.

### lsp.definition

Go-to-definition using LSP.

**Arguments:**
- `repo_path` (string, required): Path to the repository
- `file_path` (string, required): Relative path to the file
- `line` (number, required): Line number (0-indexed)
- `character` (number, required): Character position (0-indexed)

**Returns:**
```json
{
  "definition": [
    {
      "uri": "file:///path/to/repo/src/service/UserService.java",
      "range": {
        "start": {"line": 10, "character": 13},
        "end": {"line": 10, "character": 24}
      }
    }
  ],
  "cached": false
}
```

**Example:**
```typescript
await tool('lsp.definition', {
  repo_path: '/path/to/repo',
  file_path: 'src/controller/UserController.java',
  line: 15,
  character: 20
});
```

---

### lsp.hover

Get documentation and type information.

**Arguments:**
- `repo_path` (string, required): Path to the repository
- `file_path` (string, required): Relative path to the file
- `line` (number, required): Line number (0-indexed)
- `character` (number, required): Character position (0-indexed)

**Returns:**
```json
{
  "hover": {
    "contents": "**UserService**\n\nService layer for user management.\n\n```java\npublic class UserService\n```"
  },
  "cached": true
}
```

**Example:**
```typescript
await tool('lsp.hover', {
  repo_path: '/path/to/repo',
  file_path: 'src/controller/UserController.java',
  line: 15,
  character: 20
});
```

---

### lsp.diagnostics

Get errors and warnings for a file.

**Arguments:**
- `repo_path` (string, required): Path to the repository
- `file_path` (string, required): Relative path to the file

**Returns:**
```json
{
  "message": "Diagnostics are push-based in LSP. Subscribe to notifications or check IDE."
}
```

**Note:** LSP diagnostics are typically push-based. This tool provides information about the diagnostic system.

---

## Diagnostics Tools

System health and performance monitoring.

### diagnostics.health

Get system health status for all components.

**Arguments:** None

**Returns:**
```json
{
  "status": "healthy",
  "timestamp": "2026-02-01T12:00:00Z",
  "components": [
    {
      "name": "database",
      "status": "healthy",
      "message": "Database is operational",
      "details": {"repo_count": 5}
    },
    {
      "name": "indexer",
      "status": "healthy",
      "message": "Indexer service is operational"
    }
  ],
  "summary": {
    "healthy": 4,
    "degraded": 1,
    "unhealthy": 0
  }
}
```

**Example:**
```typescript
await tool('diagnostics.health', {});
```

---

### diagnostics.metrics

Get performance metrics for tools and system.

**Arguments:** None

**Returns:**
```json
{
  "system": {
    "uptime_seconds": 3600,
    "total_requests": 1234,
    "active_requests": 5,
    "memory_usage_mb": 245,
    "cache_hit_rate": "85.3%"
  },
  "tools": [
    {
      "name": "context.search",
      "calls": 150,
      "avg_duration_ms": 300,
      "success_rate": "98.7%"
    }
  ],
  "indexing": {
    "files_indexed": 1250,
    "symbols_extracted": 8500
  }
}
```

**Example:**
```typescript
await tool('diagnostics.metrics', {});
```

---

### diagnostics.logs

Get recent log entries.

**Arguments:**
- `limit` (number, optional): Number of logs to retrieve (default: 100)

**Returns:**
```json
{
  "count": 50,
  "logs": [
    {
      "timestamp": "2026-02-01T12:34:56Z",
      "level": "INFO",
      "message": "Tool call completed",
      "context": {"tool": "context.search", "duration_ms": 234}
    }
  ]
}
```

**Example:**
```typescript
await tool('diagnostics.logs', {
  limit: 50
});
```

---

### diagnostics.repo_stats

Get statistics for a repository.

**Arguments:**
- `repo_id` (string, required): Repository ID

**Returns:**
```json
{
  "repo_id": "abc123...",
  "root_path": "/path/to/repo",
  "statistics": {
    "files": 1250,
    "symbols": 8500,
    "chunks": 15000,
    "import_edges": 3200,
    "memories": 45
  },
  "languages": ["java", "python"]
}
```

**Example:**
```typescript
await tool('diagnostics.repo_stats', {
  repo_id: 'abc123def456'
});
```

---

## Error Handling

All tools return errors in a consistent format:

```json
{
  "content": [
    {
      "type": "text",
      "text": "Error: Repository not found: /invalid/path"
    }
  ],
  "isError": true
}
```

**Common Error Types:**
- **Repository not found**: Invalid `repo_path`
- **File not found**: Invalid `file_path`
- **Symbol not found**: Symbol doesn't exist
- **LSP server not available**: Language server not running
- **Indexer service unavailable**: Python indexer not reachable
- **Invalid arguments**: Missing or malformed arguments

---

## Performance Targets

- `context.bootstrap`: < 300ms
- `context.search`: < 500ms
- `symbol.definition`: < 100ms
- `lsp.definition`: < 200ms
- `memory.search`: < 300ms

Actual performance depends on repository size and system resources.

---

## Best Practices

### 1. Start Every Session with Bootstrap

```typescript
// Always start with context
const context = await tool('context.bootstrap', { repo_path });

// Then check memories
const memories = await tool('memory.summarize', { repo_path });
```

### 2. Store Important Decisions

```typescript
// After making a decision, store it
await tool('memory.upsert', {
  repo_path,
  content: 'Decided to use PostgreSQL instead of MySQL',
  type: 'decision',
  file_refs: ['src/config/database.properties']
});
```

### 3. Use Symbol Tools for Navigation

```typescript
// Find definition first
const def = await tool('symbol.definition', { repo_path, name: 'UserService' });

// Then find references
const refs = await tool('symbol.references', { repo_path, name: 'UserService' });

// Build full graph if needed
const graph = await tool('symbol.graph', { repo_path, symbol_name: 'UserService', depth: 2 });
```

### 4. Leverage Related Files

```typescript
// Before editing a file, check what it affects
const related = await tool('context.related', {
  repo_path,
  file_path: 'src/service/UserService.java',
  depth: 2
});
```

### 5. Monitor System Health

```typescript
// Periodically check health
const health = await tool('diagnostics.health', {});

if (health.status !== 'healthy') {
  // Handle degraded components
}
```

---

## Tool Selection Guide

**For code understanding:**
- Start: `context.bootstrap`
- Search code: `context.search`
- Find definition: `symbol.definition`
- Explore dependencies: `symbol.graph`

**For feature implementation:**
- Find files: `context.search`
- Navigate: `symbol.definition`, `lsp.definition`
- Check impact: `context.related`, `symbol.references`
- Store decision: `memory.upsert`

**For debugging:**
- Search errors: `context.search`
- Find usage: `symbol.references`
- Navigate code: `lsp.definition`, `lsp.hover`
- Build call graph: `symbol.graph`

**For code review:**
- Related files: `context.related`
- Find changes: `context.bootstrap` (recent_changes)
- Check symbols: `symbol.definition`
- Recall decisions: `memory.search`

---

**Version:** 0.1.0
**Last Updated:** 2026-02-01
