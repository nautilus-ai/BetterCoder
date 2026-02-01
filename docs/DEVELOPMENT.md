# Development Setup Guide

Complete guide for setting up and developing the MCP Code Intelligence Server.

## Table of Contents

- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Configuration](#configuration)
- [Running the Server](#running-the-server)
- [Development Workflow](#development-workflow)
- [Testing](#testing)
- [Debugging](#debugging)
- [Contributing](#contributing)

---

## Prerequisites

### Required

- **Node.js**: v18+ (for MCP server)
- **Python**: 3.9+ (for indexer service)
- **Git**: For repository indexing

### Optional

- **Java 17+**: For Java LSP support (Eclipse JDT LS)
- **Pyright**: For Python LSP support (installed via npm)

### System Requirements

- **Memory**: 2GB+ RAM (4GB+ recommended for large repos)
- **Disk**: 500MB+ for installation, varies by indexed repos
- **OS**: Linux, macOS, or Windows

---

## Installation

### 1. Clone Repository

```bash
git clone https://github.com/your-org/mcp-code-intelligence.git
cd mcp-code-intelligence
```

### 2. Install Node.js Dependencies

```bash
cd packages/server
npm install
```

**Dependencies installed:**
- `@modelcontextprotocol/sdk`: MCP protocol implementation
- `better-sqlite3`: SQLite database client
- TypeScript, testing libraries, etc.

### 3. Install Python Dependencies

```bash
cd packages/indexer
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
pip install -r requirements.txt
```

**Dependencies installed:**
- `fastapi`: Web framework for indexer service
- `uvicorn`: ASGI server
- `tree-sitter`: Code parsing
- `sentence-transformers`: Embedding model
- `faiss-cpu`: Vector search
- `torch`: Machine learning backend

### 4. Build Tree-sitter Parsers

```bash
cd packages/indexer
python -c "from tree_sitter import Language; Language.build_library('build/languages.so', ['vendor/tree-sitter-java', 'vendor/tree-sitter-python'])"
```

### 5. Download Embedding Model

First run will download the `all-MiniLM-L6-v2` model (~90MB):

```bash
python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('all-MiniLM-L6-v2')"
```

### 6. Initialize Database

The database is automatically initialized on first run. To manually initialize:

```bash
cd packages/server
npm run build
node dist/index.js --init-db
```

---

## Configuration

### Environment Variables

Create a `.env` file in the project root:

```bash
# Data directory
MCP_DATA_DIR=~/.mcp-code-intelligence

# Database
MCP_DB_PATH=~/.mcp-code-intelligence/code-intelligence.db

# Indexer service
MCP_INDEXER_URL=http://127.0.0.1:8765
MCP_INDEXER_TIMEOUT=30000
MCP_INDEXER_AUTO_START=false

# LSP servers
MCP_LSP_JAVA_ENABLED=true
MCP_LSP_PYTHON_ENABLED=true
JDT_LS_PATH=/path/to/jdt-language-server
JAVA_HOME=/path/to/java

# Indexing
MCP_AUTO_INDEX=false
MCP_AUTO_INDEX_INTERVAL=60000
MCP_BATCH_SIZE=10
MCP_MAX_FILE_SIZE=1048576

# Logging
LOG_LEVEL=info
LOG_FILE=/var/log/mcp-server.log

# Performance
MCP_MAX_CONCURRENT_REQUESTS=100
```

### Configuration File

Alternatively, create `~/.mcp-code-intelligence/config.json`:

```json
{
  "indexer": {
    "url": "http://127.0.0.1:8765",
    "timeout": 30000
  },
  "lsp": {
    "java": {
      "enabled": true,
      "jdt_ls_path": "/path/to/jdt-ls"
    },
    "python": {
      "enabled": true
    }
  },
  "monitoring": {
    "log_level": "debug"
  }
}
```

Copy from example:

```bash
cp config.example.json ~/.mcp-code-intelligence/config.json
```

---

## Running the Server

### Development Mode

**Terminal 1: Start Python Indexer**

```bash
cd packages/indexer
source venv/bin/activate
python src/main.py
```

Server runs on `http://127.0.0.1:8765`

**Terminal 2: Start MCP Server**

```bash
cd packages/server
npm run dev
```

Server runs via stdio (MCP protocol)

### Production Mode

**Build:**

```bash
cd packages/server
npm run build
```

**Run:**

```bash
node dist/index.js
```

### With Auto-Reload

```bash
# Node.js server
npm run dev

# Python indexer (already has auto-reload via uvicorn)
python src/main.py
```

---

## Development Workflow

### Project Structure

```
mcp-code-intelligence/
├── packages/
│   ├── server/              # Node.js MCP server
│   │   ├── src/
│   │   │   ├── tools/       # MCP tool handlers
│   │   │   ├── storage/     # Database client
│   │   │   ├── lsp/         # LSP integration
│   │   │   ├── monitoring/  # Logging & metrics
│   │   │   ├── indexing/    # Indexing system
│   │   │   └── index.ts     # Main entry point
│   │   ├── tests/           # TypeScript tests
│   │   └── package.json
│   │
│   └── indexer/             # Python indexer service
│       ├── src/
│       │   ├── parser/      # Code parsers
│       │   ├── embeddings/  # Embedding & chunking
│       │   ├── vector/      # Vector search
│       │   ├── graph/       # Graph building
│       │   └── main.py      # FastAPI app
│       ├── tests/           # Python tests
│       └── requirements.txt
│
├── docs/                    # Documentation
├── schema/                  # Database schema
└── config.example.json      # Example config
```

### Adding a New Tool

**1. Define tool schema in `src/index.ts`:**

```typescript
{
  name: 'my.tool',
  description: 'Does something useful',
  inputSchema: {
    type: 'object',
    properties: {
      arg1: { type: 'string', description: 'First argument' }
    },
    required: ['arg1']
  }
}
```

**2. Create tool handler in `src/tools/my-tool.ts`:**

```typescript
export async function myTool(
  args: { arg1: string },
  db: DatabaseClient
): Promise<unknown> {
  // Implementation
  return { result: 'Success' };
}
```

**3. Register in request handler:**

```typescript
if (name.startsWith('my.')) {
  return await handleMyTools(name, args, db);
}
```

**4. Add tests:**

```typescript
describe('my.tool', () => {
  it('should work correctly', async () => {
    const result = await myTool({ arg1: 'test' }, db);
    expect(result).toBeDefined();
  });
});
```

### Adding a New Parser

**1. Create parser in `packages/indexer/src/parser/mylang.py`:**

```python
from .tree_sitter import TreeSitterParser, Symbol

class MyLangParser(TreeSitterParser):
    def __init__(self):
        super().__init__('mylang')

    def extract_symbols(self, source_code: str) -> List[Symbol]:
        # Implementation
        pass
```

**2. Register parser:**

```python
# In main.py
PARSERS = {
    'java': JavaParser,
    'python': PythonParser,
    'mylang': MyLangParser
}
```

### Modifying Database Schema

**1. Update `schema/database.sql`:**

```sql
ALTER TABLE files ADD COLUMN new_field TEXT;
```

**2. Update TypeScript interfaces in `src/storage/db.ts`:**

```typescript
export interface File {
  file_id: number;
  repo_id: string;
  file_path: string;
  language: string;
  indexed_at: number | null;
  new_field: string | null; // Add this
}
```

**3. Create migration script:**

```typescript
// migrations/001_add_new_field.ts
db.prepare('ALTER TABLE files ADD COLUMN new_field TEXT').run();
```

**4. Update schema version:**

```sql
UPDATE schema_version SET version = version + 1;
```

---

## Testing

### Run All Tests

```bash
# Node.js tests
cd packages/server
npm test

# Python tests
cd packages/indexer
pytest
```

### Run Specific Tests

```bash
# Single test file
npm test -- tools.test.ts

# Single test suite
npm test -- --testNamePattern="Memory Tools"

# Python single test
pytest tests/test_indexer.py::TestJavaParser::test_parse_class
```

### Coverage

```bash
# Node.js coverage
npm run test:coverage

# Python coverage
pytest --cov=src --cov-report=html
```

### E2E Tests

```bash
npm run test:e2e
```

### Performance Tests

```bash
npm run test:perf
```

---

## Debugging

### Node.js Debugging

**VS Code launch.json:**

```json
{
  "type": "node",
  "request": "launch",
  "name": "Debug MCP Server",
  "program": "${workspaceFolder}/packages/server/src/index.ts",
  "preLaunchTask": "npm: build",
  "outFiles": ["${workspaceFolder}/packages/server/dist/**/*.js"],
  "sourceMaps": true
}
```

**Command line:**

```bash
node --inspect-brk dist/index.js
```

### Python Debugging

**VS Code launch.json:**

```json
{
  "type": "python",
  "request": "launch",
  "name": "Debug Indexer",
  "module": "uvicorn",
  "args": ["src.main:app", "--reload"],
  "cwd": "${workspaceFolder}/packages/indexer"
}
```

### Debug Logging

```bash
# Enable debug logging
LOG_LEVEL=debug npm run dev

# Or in config
{
  "monitoring": {
    "log_level": "debug"
  }
}
```

### Database Inspection

```bash
# Open database
sqlite3 ~/.mcp-code-intelligence/code-intelligence.db

# List tables
.tables

# Show schema
.schema files

# Query data
SELECT * FROM repos;
SELECT COUNT(*) FROM symbols;
```

### Check Health

```typescript
// Use diagnostics tools
await tool('diagnostics.health', {});
await tool('diagnostics.metrics', {});
```

---

## Common Development Tasks

### Rebuild After Changes

```bash
# TypeScript
cd packages/server
npm run build

# Python (auto-reload enabled, no rebuild needed)
```

### Clear Database

```bash
rm -rf ~/.mcp-code-intelligence/code-intelligence.db
# Will be recreated on next run
```

### Reset Vector Index

```bash
rm -rf ~/.mcp-code-intelligence/vector-stores/
```

### Update Dependencies

```bash
# Node.js
cd packages/server
npm update

# Python
cd packages/indexer
pip install --upgrade -r requirements.txt
```

### Format Code

```bash
# TypeScript
npm run format

# Python
black src/
isort src/
```

### Lint Code

```bash
# TypeScript
npm run lint

# Python
pylint src/
mypy src/
```

---

## Performance Profiling

### Node.js Profiling

```bash
node --prof dist/index.js
# Process profile
node --prof-process isolate-*.log > profile.txt
```

### Python Profiling

```python
# Add to main.py
import cProfile
cProfile.run('app.run()', 'profile.stats')

# Analyze
python -m pstats profile.stats
```

### Memory Profiling

```bash
# Node.js
node --inspect --expose-gc dist/index.js

# Python
pip install memory_profiler
python -m memory_profiler src/main.py
```

---

## Troubleshooting

### "Cannot find module" errors

```bash
# Rebuild
npm run build

# Clear node_modules
rm -rf node_modules package-lock.json
npm install
```

### LSP server not starting

```bash
# Check paths
echo $JAVA_HOME
which java
which pyright

# Test LSP manually
/path/to/jdt-ls/bin/jdtls --version
```

### Indexer service connection refused

```bash
# Check if running
curl http://127.0.0.1:8765/health

# Check logs
# Python indexer logs to stdout
```

### Database locked errors

```bash
# Close other connections
# Check for stale processes
ps aux | grep mcp

# WAL mode should prevent most locks
# If persistent, vacuum database
sqlite3 ~/.mcp-code-intelligence/code-intelligence.db "VACUUM;"
```

### Out of memory errors

```bash
# Increase Node.js heap
NODE_OPTIONS="--max-old-space-size=4096" npm run dev

# Reduce batch size in config
{
  "indexing": {
    "batch_size": 5
  }
}
```

---

## Contributing

### Code Style

- **TypeScript**: Follow Prettier + ESLint rules
- **Python**: Follow Black + PEP 8
- **Comments**: Document complex logic
- **Types**: Strict typing in both languages

### Commit Messages

```
feat: Add new tool for X
fix: Resolve issue with Y
docs: Update README
test: Add tests for Z
perf: Optimize query performance
refactor: Simplify code structure
```

### Pull Request Process

1. Fork the repository
2. Create feature branch: `git checkout -b feature/my-feature`
3. Make changes and add tests
4. Run tests: `npm test && pytest`
5. Commit changes
6. Push to fork: `git push origin feature/my-feature`
7. Create pull request

### Testing Requirements

- All new features must have tests
- Maintain >80% code coverage
- All tests must pass
- E2E tests for new tools

---

## Resources

- [MCP SDK Documentation](https://modelcontextprotocol.io)
- [Tree-sitter Documentation](https://tree-sitter.github.io)
- [FAISS Documentation](https://github.com/facebookresearch/faiss)
- [LSP Specification](https://microsoft.github.io/language-server-protocol/)

---

**Happy Coding!** 🚀

For questions or issues, open a GitHub issue or join our Discord.
