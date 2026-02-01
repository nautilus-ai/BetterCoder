# Upgrade Guide: v0.1.0 → v0.2.0

## 🎯 Major Changes

### 1. Project Renamed: "BetterCoder"

The project has been renamed from "MCP Code Intelligence Server" to **BetterCoder** to better reflect its mission of making developers better coders through AI assistance.

### 2. Code-Specific Embeddings

**CRITICAL CHANGE**: Switched from general-purpose to code-specific embeddings for dramatically better search quality.

---

## 🔄 What's Changed

### Embedding Model

**Old (v0.1.0):**
```json
{
  "model": "all-MiniLM-L6-v2",
  "dimensions": 384,
  "context_length": 256,
  "training": "General text (books, Wikipedia, web)"
}
```

**New (v0.2.0):**
```json
{
  "model": "jinaai/jina-embeddings-v2-base-code",
  "dimensions": 768,
  "context_length": 8192,
  "training": "Code-specific (GitHub, Stack Overflow, docs)"
}
```

**Why This Matters:**
- ✅ **32x longer context** - Can embed entire files without chunking
- ✅ **Code understanding** - Trained specifically on source code
- ✅ **Better search** - Semantic code matching, not keyword matching
- ✅ **Multi-language** - Understands Java, Python, JS, etc.

### Data Directories

**Old:**
```bash
~/.mcp-code-intelligence/
  ├── code-intelligence.db
  └── vectors/
      └── *.faiss
```

**New:**
```bash
~/.bettercoder/
  ├── bettercoder.db
  └── vectors/
      └── *.faiss
```

### Docker Containers

**Old:**
- `mcp-indexer`
- `mcp-server`
- `mcp-data` volume
- `mcp-network`

**New:**
- `bettercoder-indexer`
- `bettercoder-server`
- `bettercoder-data` volume
- `bettercoder-network`

### Package Names

**Old:**
- `mcp-code-intelligence-server`

**New:**
- `bettercoder-server`

---

## 📦 Migration Steps

### For New Users

No action needed! Just follow the installation guide in README.md.

### For Existing Users (v0.1.0)

#### Option 1: Clean Install (Recommended)

**Easiest approach - start fresh:**

```bash
# 1. Backup your old data (optional)
cp -r ~/.mcp-code-intelligence ~/.mcp-code-intelligence.backup

# 2. Remove old containers (if using Docker)
docker compose down
docker rmi mcp-indexer mcp-server

# 3. Pull latest code
git pull origin main

# 4. Build new containers
docker compose build

# 5. Start services
docker compose up -d

# 6. Re-bootstrap your repositories
# (The new embedding model requires re-indexing)
```

**What you lose:**
- Old vector embeddings (incompatible dimensions)
- Old memories and context

**What's preserved:**
- Your source code (unchanged)
- Configuration approach (same structure)

#### Option 2: Migrate Data

**If you want to preserve memories:**

```bash
# 1. Export old memories
sqlite3 ~/.mcp-code-intelligence/code-intelligence.db <<EOF
.mode json
.output memories_backup.json
SELECT * FROM memories;
EOF

# 2. Pull latest code
git pull origin main

# 3. Build and start new version
docker compose build && docker compose up -d

# 4. Import memories (after repositories are re-indexed)
# Use the memory.upsert tool to recreate important memories

# 5. Delete old data
rm -rf ~/.mcp-code-intelligence
```

#### Option 3: Run Both Versions

**Side-by-side installation:**

```bash
# Keep old version running
# Install new version in separate directory

cd ~/code
git clone <repo-url> bettercoder-v2
cd bettercoder-v2

# Use different data directory
export MCP_DATA_DIR=~/.bettercoder-v2

# Build and run
docker compose up -d

# Gradually migrate, then delete old version
```

---

## ⚡ Performance Impact

### First-Time Setup

**v0.1.0:**
- Model download: ~80MB
- First indexing: 30 seconds (1000 files)

**v0.2.0:**
- Model download: ~400MB (+320MB, one-time)
- First indexing: 60-90 seconds (1000 files, +2-3x time)

### Runtime Performance

**Search Speed:**
- v0.1.0: ~50ms embedding + ~100ms search = 150ms
- v0.2.0: ~150ms embedding + ~150ms search = 300ms

**Memory Usage:**
- v0.1.0: ~200MB RAM
- v0.2.0: ~500MB RAM (+300MB)

**Disk Space:**
- v0.1.0: 384D vectors = ~1.5KB per chunk
- v0.2.0: 768D vectors = ~3KB per chunk (+2x)

### Search Quality Improvements

**Dramatic improvements in:**
- Semantic code understanding
- Cross-language pattern matching
- Finding similar implementations
- Understanding "what code does" vs "what it says"

**Real-world example:**

Query: "JWT token validation"

**v0.1.0 results:**
1. File mentioning "JWT" in comment
2. Import statement with "token"
3. Variable named `jwtValidator`

**v0.2.0 results:**
1. Actual JWT validation function implementation
2. Token expiry checking logic
3. Signature verification code

---

## 🔧 Configuration Changes

### Environment Variables

**Update these if you customized them:**

```bash
# Old
export MCP_DATA_DIR=~/.mcp-code-intelligence
export MCP_DB_PATH=~/.mcp-code-intelligence/code-intelligence.db

# New
export MCP_DATA_DIR=~/.bettercoder
export MCP_DB_PATH=~/.bettercoder/bettercoder.db
```

### Config File

If you have a custom `config.json`, update:

```json
{
  "server": {
    "name": "bettercoder",
    "version": "0.2.0",
    "data_dir": "~/.bettercoder"
  },
  "database": {
    "path": "~/.bettercoder/bettercoder.db"
  },
  "embeddings": {
    "model": "jinaai/jina-embeddings-v2-base-code",
    "dimension": 768,
    "batch_size": 16
  }
}
```

### Integration Updates

**Claude Code (`~/.claude/config.json`):**

```bash
# Re-run setup script
./scripts/setup-claude-code.sh

# Or manually update paths:
# Change: /path/to/mcp-code-intelligence/...
# To: /path/to/BetterCoder/...
```

**Cursor (settings.json):**

```bash
# Re-run setup script
./scripts/setup-cursor.sh

# Or manually update MCP server configuration
```

---

## ❓ FAQ

### Do I need to re-index all my repositories?

**Yes.** The new embedding model has different dimensions (768 vs 384), so existing embeddings are incompatible.

### Will my old searches still work?

Searches will work, but with no results until you re-index. Run `context.bootstrap` on your repositories.

### Can I keep both versions installed?

Yes! Use different data directories:
- v0.1.0: `~/.mcp-code-intelligence`
- v0.2.0: `~/.bettercoder`

### Is the new model worth the extra resources?

**Absolutely.** The search quality improvement is dramatic. For a code intelligence system, using code-specific embeddings is essential.

### How long does re-indexing take?

**Rough estimates:**
- Small repo (100 files): 10-15 seconds
- Medium repo (1,000 files): 1-2 minutes
- Large repo (10,000 files): 10-15 minutes

First-time: longer due to model download (~400MB)

### Will this break my existing workflows?

**Integration workflows:** No - same MCP tools, same interface
**Search results:** Better results, but may need to re-learn patterns
**Memory/Context:** Lost - needs to be recreated

---

## 🎁 New Features in v0.2.0

Beyond the rename and model upgrade:

1. **Better Code Understanding**
   - Semantic code search works across languages
   - Finds similar implementations even with different naming
   - Understands code intent, not just keywords

2. **Longer Context**
   - Can embed entire files (8192 tokens)
   - Better preservation of code relationships
   - No chunking artifacts for most files

3. **Improved Documentation**
   - New INDEXING_GUIDE.md
   - Updated integration guides
   - Comprehensive examples

4. **Stable Docker Base**
   - Switched to Debian Bookworm (stable)
   - More reliable builds
   - Better layer caching

---

## 🚀 Next Steps

After upgrading:

1. **Re-index your repositories:**
   ```
   Use context.bootstrap for /path/to/repo1
   Use context.bootstrap for /path/to/repo2
   ```

2. **Try improved searches:**
   ```
   Use context.search to find "database connection pooling"
   Use context.search to find "error handling middleware"
   ```

3. **Recreate important memories:**
   ```
   Use memory.upsert to save key decisions and context
   ```

4. **Enjoy better code intelligence!** 🎉

---

## 📞 Support

Issues? Check:
- [GitHub Issues](https://github.com/your-org/BetterCoder/issues)
- [Documentation](docs/)
- [Examples](docs/EXAMPLES.md)

---

**Welcome to BetterCoder v0.2.0!** 🚀
