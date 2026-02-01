# Claude Code Integration Guide

Complete guide for connecting the MCP Code Intelligence Server with Claude Code.

## 🎯 Quick Start

### Automated Setup (Recommended)

```bash
# Run the setup script
./scripts/setup-claude-code.sh
```

This script will:
- ✅ Build the server if needed
- ✅ Find your Claude Code config
- ✅ Add the MCP server configuration
- ✅ Backup your existing config

### Manual Setup

If you prefer manual setup, follow the detailed steps below.

---

## 📋 Prerequisites

1. **Claude Code installed**
   ```bash
   # Check if installed
   claude --version
   ```

2. **Server built**
   ```bash
   cd packages/server
   npm run build
   ```

3. **Indexer dependencies installed**
   ```bash
   cd packages/indexer
   python -m venv venv
   source venv/bin/activate
   pip install -r requirements.txt
   ```

---

## ⚙️ Configuration

### Step 1: Locate Claude Code Config

Claude Code's config is typically at:
- `~/.claude/config.json` (Linux/macOS)
- `%USERPROFILE%\.claude\config.json` (Windows)

Create it if it doesn't exist:
```bash
mkdir -p ~/.claude
echo '{"mcpServers":{}}' > ~/.claude/config.json
```

### Step 2: Add MCP Server Configuration

Edit `~/.claude/config.json`:

```json
{
  "mcpServers": {
    "code-intelligence": {
      "command": "node",
      "args": [
        "/path/to/BetterCoder/packages/server/dist/index.js"
      ],
      "env": {
        "MCP_DATA_DIR": "/home/yourusername/.mcp-code-intelligence",
        "MCP_INDEXER_URL": "http://127.0.0.1:8765",
        "LOG_LEVEL": "info",
        "MCP_LSP_JAVA_ENABLED": "false",
        "MCP_LSP_PYTHON_ENABLED": "false"
      }
    }
  }
}
```

**Replace:**
- `/path/to/BetterCoder` → Your actual project path
- `/home/yourusername` → Your home directory

**Get absolute path:**
```bash
# From the project root
echo "$(pwd)/packages/server/dist/index.js"
```

### Step 3: Start the Indexer Service

The indexer must be running before using the MCP server:

```bash
# Terminal 1: Start indexer
cd /path/to/BetterCoder/packages/indexer
source venv/bin/activate
python src/main.py

# Wait for: "Indexer service ready"
```

Or use Docker:
```bash
docker-compose up -d indexer
```

### Step 4: Start Claude Code

```bash
# Terminal 2: Start Claude Code
claude

# Claude Code will automatically load the MCP server
```

---

## 🧪 Testing the Connection

### 1. Check Server Status

In Claude Code, ask:
```
What MCP servers are available?
```

You should see `code-intelligence` listed.

### 2. Test Bootstrap Tool

```
Use the context.bootstrap tool on /path/to/your/project
```

Expected response: Repository info, file counts, recent changes

### 3. Test Semantic Search

```
Use context.search to find "authentication logic" in /path/to/your/project
```

Expected response: Relevant code chunks with scores

### 4. Test Symbol Navigation

```
Use symbol.definition to find the "UserService" class in /path/to/your/project
```

Expected response: File path, line number, signature

---

## 📖 Using the Tools

### Memory Tools

```
# Store a decision
Use memory.upsert to save: "Decided to use JWT authentication with refresh tokens"
for /path/to/project as a decision

# Search memories
Use memory.search to find "authentication" decisions in /path/to/project

# Get summary
Use memory.summarize for /path/to/project
```

### Context Tools

```
# Get initial context
Use context.bootstrap for /path/to/project

# Semantic search
Use context.search to find "database connection pool" in /path/to/project

# Find related files
Use context.related to find files related to src/UserController.java in /path/to/project
```

### Symbol Tools

```
# Find definition
Use symbol.definition to find "UserService" in /path/to/project

# Find references
Use symbol.references to find all uses of "UserService" in /path/to/project

# Build dependency graph
Use symbol.graph starting from "UserService" with depth 2 in /path/to/project
```

### LSP Tools (if enabled)

```
# Go to definition
Use lsp.definition at line 15, character 20 in src/Main.java of /path/to/project

# Get hover info
Use lsp.hover at line 15, character 20 in src/Main.java of /path/to/project
```

### Diagnostics Tools

```
# Check system health
Use diagnostics.health

# Get performance metrics
Use diagnostics.metrics

# View recent logs
Use diagnostics.logs with limit 50

# Get repository stats
Use diagnostics.repo_stats for repo_id abc123...
```

---

## 🔧 Configuration Options

### Environment Variables

All configurable via the `env` section in config.json:

```json
{
  "env": {
    "MCP_DATA_DIR": "~/.mcp-code-intelligence",
    "MCP_DB_PATH": "~/.mcp-code-intelligence/code-intelligence.db",
    "MCP_INDEXER_URL": "http://127.0.0.1:8765",
    "MCP_INDEXER_TIMEOUT": "30000",

    "MCP_LSP_JAVA_ENABLED": "true",
    "MCP_LSP_PYTHON_ENABLED": "true",
    "JAVA_HOME": "/usr/lib/jvm/java-17-openjdk",
    "JDT_LS_PATH": "/path/to/jdt-language-server",

    "MCP_AUTO_INDEX": "false",
    "MCP_BATCH_SIZE": "10",

    "LOG_LEVEL": "info",
    "LOG_FILE": "/var/log/mcp-server.log"
  }
}
```

### Multiple MCP Servers

You can run multiple MCP servers simultaneously:

```json
{
  "mcpServers": {
    "code-intelligence": {
      "command": "node",
      "args": ["/path/to/code-intelligence/dist/index.js"]
    },
    "other-server": {
      "command": "python",
      "args": ["/path/to/other-server/main.py"]
    }
  }
}
```

---

## 🐛 Troubleshooting

### Server Not Found

**Problem:** Claude Code doesn't see the server

**Solutions:**
```bash
# 1. Check config syntax
cat ~/.claude/config.json | jq .

# 2. Verify server path
ls -la /path/to/BetterCoder/packages/server/dist/index.js

# 3. Restart Claude Code
# Exit and restart
```

### Indexer Connection Failed

**Problem:** "Indexer service unavailable"

**Solutions:**
```bash
# 1. Check if indexer is running
curl http://127.0.0.1:8765/health

# 2. Check indexer logs
# Look at the terminal running the indexer

# 3. Restart indexer
# Ctrl+C and restart: python src/main.py
```

### Permission Errors

**Problem:** "Cannot access database"

**Solutions:**
```bash
# Fix permissions
chmod 755 ~/.mcp-code-intelligence
chmod 644 ~/.mcp-code-intelligence/*.db
```

### Server Crashes

**Problem:** MCP server exits immediately

**Solutions:**
```bash
# 1. Check logs
LOG_LEVEL=debug node packages/server/dist/index.js

# 2. Verify dependencies
cd packages/server
npm install

# 3. Rebuild
npm run build
```

### Tools Not Working

**Problem:** Tools return errors

**Check diagnostics:**
```bash
# In Claude Code
Use diagnostics.health
Use diagnostics.metrics
```

---

## 📊 Performance Tuning

### For Large Repositories

```json
{
  "env": {
    "MCP_BATCH_SIZE": "5",
    "MCP_MAX_FILE_SIZE": "524288",
    "MCP_INDEXER_TIMEOUT": "60000"
  }
}
```

### For Better Caching

```json
{
  "env": {
    "MCP_AUTO_INDEX": "true",
    "MCP_AUTO_INDEX_INTERVAL": "300000"
  }
}
```

---

## 🚀 Example Workflows

### New Repository Exploration

```
1. Bootstrap the repo: context.bootstrap /path/to/repo
2. Check memories: memory.summarize /path/to/repo
3. Find main entry: symbol.definition "main" in /path/to/repo
4. Explore structure: context.related src/Main.java in /path/to/repo
```

### Feature Implementation

```
1. Find relevant code: context.search "user authentication" in /path/to/repo
2. Check dependencies: symbol.graph "AuthService" depth 2 in /path/to/repo
3. Store decision: memory.upsert "Added OAuth2 support" as decision
4. Verify: diagnostics.repo_stats for the repo
```

### Bug Investigation

```
1. Search error: context.search "NullPointerException handleRequest" in /path/to/repo
2. Find usages: symbol.references "handleRequest" in /path/to/repo
3. Get type info: lsp.hover at suspected line
4. Check related: context.related to the buggy file
```

---

## 📝 Best Practices

### 1. Keep Indexer Running

Start indexer before Claude Code session:
```bash
# Use screen or tmux
screen -S indexer
cd packages/indexer && source venv/bin/activate && python src/main.py
# Detach: Ctrl+A then D
```

### 2. Index Repositories Proactively

Bootstrap repos you'll work on:
```
Use context.bootstrap for /path/to/repo1
Use context.bootstrap for /path/to/repo2
```

### 3. Store Important Decisions

After making changes:
```
Use memory.upsert to save decisions
```

### 4. Check System Health Regularly

```
Use diagnostics.health
# If degraded, check diagnostics.logs
```

### 5. Use Semantic Search

Instead of grep, use context.search:
```
context.search finds code by MEANING, not just keywords
```

---

## 🔄 Updates and Maintenance

### Updating the Server

```bash
# Pull latest changes
git pull

# Rebuild
cd packages/server
npm install
npm run build

# Update indexer
cd ../indexer
source venv/bin/activate
pip install --upgrade -r requirements.txt

# Restart Claude Code
```

### Backing Up Data

```bash
# Backup database and configs
cp -r ~/.mcp-code-intelligence ~/.mcp-code-intelligence.backup
cp ~/.claude/config.json ~/.claude/config.json.backup
```

---

## 🔄 Optional: Automatic Re-Indexing with Git Hooks

BetterCoder can automatically keep your code index up-to-date by integrating with git hooks.

### How It Works

When you commit changes, a post-commit hook triggers incremental re-indexing in the background. This ensures Claude Code always works with the latest code without manual intervention.

### Installation

**Option 1: Global (All Repositories)**

```bash
cd /path/to/BetterCoder
./scripts/install-git-hooks.sh
# Choose option 3 for global installation
```

This installs the hook for all git repositories on your machine.

**Option 2: Specific Repository**

```bash
cd /path/to/BetterCoder
./scripts/install-git-hooks.sh
# Choose option 1 or 2 for specific repositories
```

### Configuration

Control auto-indexing behavior with environment variables:

```bash
# Add to ~/.bashrc or ~/.zshrc

# Enable auto-indexing (default: true)
export BETTERCODER_AUTO_INDEX=true

# Disable for specific commits
BETTERCODER_AUTO_INDEX=false git commit -m "Skip indexing"
```

### What Gets Indexed

- **Changed files** - Only files modified since last commit
- **Deleted files** - Removed from index automatically
- **New files** - Added to index if they're in supported languages

### Performance

- Hook execution: <100ms (just creates a trigger file)
- Actual indexing: Runs in background, doesn't block commits
- Incremental updates: Only processes changed files

### Verification

After committing, you should see:

```bash
$ git commit -m "Update auth logic"
[BetterCoder] Commit detected, triggering incremental re-index...
[BetterCoder] Re-index triggered for commit 7a3f2c1
[main 7a3f2c1] Update auth logic
```

Check the BetterCoder server logs to confirm indexing completed:

```
Incremental indexing completed: files_updated=3, symbols_updated=12
```

### Troubleshooting

**Hook not running?**
```bash
# Check if installed
ls -la .git/hooks/post-commit

# Make executable
chmod +x .git/hooks/post-commit
```

**Trigger files accumulating?**
```bash
# Check trigger directory
ls ~/.bettercoder/triggers/

# Ensure server is running (it processes these files)
```

For detailed documentation, see [Git Hooks Guide](GIT_HOOKS.md).

---

## 📚 Additional Resources

- [API Reference](API.md) - Complete tool documentation
- [Examples](EXAMPLES.md) - Real-world workflows
- [Development Guide](DEVELOPMENT.md) - Contributing and customization
- [Git Hooks Guide](GIT_HOOKS.md) - Automatic re-indexing setup

---

## ✨ Quick Reference Card

```bash
# Setup
./scripts/setup-claude-code.sh

# Start indexer
cd packages/indexer && source venv/bin/activate && python src/main.py

# Start Claude Code
claude

# Test connection
"Use diagnostics.health"

# Common commands
"Use context.bootstrap for /path/to/repo"
"Use context.search to find 'authentication' in /path/to/repo"
"Use memory.upsert to save a decision"
"Use diagnostics.metrics"
```

---

**Ready to enhance Claude Code with deep code intelligence!** 🚀
