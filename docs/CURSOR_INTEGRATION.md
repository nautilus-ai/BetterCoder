# Cursor Integration Guide

Complete guide for connecting the MCP Code Intelligence Server with Cursor AI editor.

## 🎯 Quick Start

### Automated Setup

```bash
# Run the setup script
./scripts/setup-cursor.sh
```

### Manual Setup

Follow the steps below to manually configure Cursor.

---

## 📋 Prerequisites

1. **Cursor installed**
   - Download from https://cursor.sh
   - Version 0.29+ (with MCP support)

2. **Server built**
   ```bash
   cd packages/server
   npm run build
   ```

3. **Indexer running**
   ```bash
   cd packages/indexer
   source venv/bin/activate
   python src/main.py
   ```

---

## ⚙️ Configuration

### Step 1: Open Cursor Settings

**Method 1: Via Command Palette**
- Press `Cmd/Ctrl + Shift + P`
- Type "Preferences: Open User Settings (JSON)"
- Press Enter

**Method 2: Via Settings UI**
- Open Settings (`Cmd/Ctrl + ,`)
- Search for "MCP"
- Click "Edit in settings.json"

### Step 2: Add MCP Server Configuration

Add to your `settings.json`:

```json
{
  "mcp.servers": {
    "code-intelligence": {
      "command": "node",
      "args": [
        "/path/to/BetterCoder/packages/server/dist/index.js"
      ],
      "env": {
        "MCP_DATA_DIR": "/home/yourusername/.mcp-code-intelligence",
        "MCP_INDEXER_URL": "http://127.0.0.1:8765",
        "LOG_LEVEL": "info"
      },
      "autoStart": true
    }
  }
}
```

**Replace paths with your actual paths:**
```bash
# Get absolute path
echo "$(pwd)/packages/server/dist/index.js"
```

### Step 3: Reload Cursor

- Press `Cmd/Ctrl + Shift + P`
- Type "Developer: Reload Window"
- Press Enter

---

## 🧪 Testing the Connection

### 1. Check MCP Status

Look for the MCP indicator in Cursor's status bar (bottom right).

### 2. Open Command Palette

Press `Cmd/Ctrl + Shift + P` and look for MCP tools:
- You should see `code-intelligence` server listed

### 3. Test Bootstrap Tool

In Cursor's chat/command interface:
```
@code-intelligence Bootstrap the repository at /path/to/your/project
```

### 4. Test Semantic Search

```
@code-intelligence Search for "authentication logic" in /path/to/your/project
```

---

## 🎯 Using the Tools in Cursor

### In Chat Mode

**Ask Cursor to use the tools:**

```
Use the code intelligence server to bootstrap /path/to/my/project
```

```
Find the definition of UserService using code intelligence
```

```
Search for database connection code in my project
```

**Cursor will automatically:**
- Detect available MCP tools
- Call the appropriate tool
- Display results in chat

### With AI Commands

**Use `@` mentions:**

```
@code-intelligence context.bootstrap /path/to/project
```

```
@code-intelligence context.search "JWT authentication" in /path/to/project
```

```
@code-intelligence memory.upsert "Implemented OAuth2" as decision
```

### In Code Editor

**Right-click context menu:**
1. Right-click on code
2. Select "Ask Cursor"
3. Type: "Use code intelligence to find all references to this function"

---

## 📚 Available Tools in Cursor

### Memory Tools

```
@code-intelligence memory.upsert
  Save: "Decided to use PostgreSQL for user data"
  Type: decision
  Files: src/config/database.ts

@code-intelligence memory.search
  Query: "database decisions"
  Limit: 5

@code-intelligence memory.summarize
  Get overview of all stored memories
```

### Context Tools

```
@code-intelligence context.bootstrap
  Get initial repository context
  Returns: file stats, recent changes, key files

@code-intelligence context.search
  Query: "error handling middleware"
  Limit: 10
  Returns: relevant code chunks with scores

@code-intelligence context.related
  File: src/controllers/UserController.ts
  Depth: 2
  Returns: related files via imports/references
```

### Symbol Tools

```
@code-intelligence symbol.definition
  Name: UserService
  Returns: file path, line number, signature

@code-intelligence symbol.references
  Name: UserService
  Returns: all usages across codebase

@code-intelligence symbol.graph
  Symbol: UserService
  Depth: 2
  Returns: dependency graph as JSON
```

### LSP Tools (if enabled)

```
@code-intelligence lsp.definition
  File: src/Main.java
  Line: 15
  Character: 20

@code-intelligence lsp.hover
  Get type information and documentation
```

### Diagnostics Tools

```
@code-intelligence diagnostics.health
  Check system health

@code-intelligence diagnostics.metrics
  View performance statistics

@code-intelligence diagnostics.logs
  See recent log entries
```

---

## 🎨 Cursor-Specific Features

### 1. Inline Code Assistance

While coding, ask Cursor:
```
Find similar code patterns using code intelligence
```

### 2. Codebase Chat

In the chat sidebar:
```
@code-intelligence bootstrap this project and tell me about the architecture
```

### 3. Multi-file Editing

```
Use code intelligence to find all files related to authentication,
then help me refactor the JWT implementation
```

### 4. Code Review

```
@code-intelligence find all references to deprecated API
then show me the migration path
```

---

## 🔧 Advanced Configuration

### Custom Keybindings

Add to `keybindings.json`:

```json
[
  {
    "key": "ctrl+shift+i",
    "command": "cursor.chat",
    "args": {
      "text": "@code-intelligence context.bootstrap"
    }
  },
  {
    "key": "ctrl+shift+f",
    "command": "cursor.chat",
    "args": {
      "text": "@code-intelligence context.search"
    }
  }
]
```

### Workspace-Specific Settings

In `.vscode/settings.json` (works with Cursor):

```json
{
  "mcp.servers": {
    "code-intelligence": {
      "command": "node",
      "args": ["${workspaceFolder}/../BetterCoder/packages/server/dist/index.js"],
      "env": {
        "MCP_DATA_DIR": "${workspaceFolder}/.mcp-cache"
      }
    }
  }
}
```

### Multiple Projects

```json
{
  "mcp.servers": {
    "code-intelligence-main": {
      "command": "node",
      "args": ["/path/to/server1/dist/index.js"]
    },
    "code-intelligence-test": {
      "command": "node",
      "args": ["/path/to/server2/dist/index.js"],
      "env": {
        "MCP_INDEXER_URL": "http://127.0.0.1:8766"
      }
    }
  }
}
```

---

## 🐛 Troubleshooting

### MCP Server Not Starting

**Check Cursor logs:**
1. `Cmd/Ctrl + Shift + P`
2. "Developer: Toggle Developer Tools"
3. Go to Console tab
4. Look for MCP-related errors

**Common issues:**
```bash
# 1. Server not built
cd packages/server && npm run build

# 2. Wrong path in config
# Use absolute paths, not relative

# 3. Node.js not in PATH
which node  # Should output path
```

### Indexer Not Reachable

```bash
# Test indexer manually
curl http://127.0.0.1:8765/health

# Should return: {"status":"healthy",...}
```

### Server Keeps Restarting

**Disable auto-restart temporarily:**
```json
{
  "mcp.servers": {
    "code-intelligence": {
      "autoStart": false
    }
  }
}
```

Start manually via command palette.

### Performance Issues

**Optimize for large codebases:**
```json
{
  "mcp.servers": {
    "code-intelligence": {
      "env": {
        "MCP_BATCH_SIZE": "5",
        "MCP_MAX_FILE_SIZE": "524288"
      }
    }
  }
}
```

---

## 💡 Example Workflows

### New Codebase Exploration

1. Open project in Cursor
2. Open chat: `Cmd/Ctrl + L`
3. Type:
   ```
   @code-intelligence bootstrap this project
   ```
4. Ask:
   ```
   Based on the bootstrap results, what's the project structure?
   ```

### Feature Implementation

1. Search for similar code:
   ```
   @code-intelligence search for "API endpoint handler" in this project
   ```
2. Check dependencies:
   ```
   @code-intelligence find all references to ApiHandler
   ```
3. Store decision:
   ```
   @code-intelligence save decision: "Using Express middleware pattern for all endpoints"
   ```

### Code Refactoring

1. Find all usages:
   ```
   @code-intelligence find definition of OldClass
   @code-intelligence find all references to OldClass
   ```
2. Check related files:
   ```
   @code-intelligence find related files to src/OldClass.java
   ```
3. Verify changes:
   ```
   @code-intelligence search for any remaining references
   ```

### Bug Investigation

1. Search error context:
   ```
   @code-intelligence search "NullPointerException" in logs
   ```
2. Find suspicious code:
   ```
   @code-intelligence find definition of handleRequest
   ```
3. Check call graph:
   ```
   @code-intelligence build dependency graph for handleRequest
   ```

---

## 🚀 Performance Tips

### 1. Pre-index Repositories

Before opening in Cursor:
```bash
# Bootstrap repos you'll work on
node dist/index.js --bootstrap /path/to/repo
```

### 2. Use Workspace Cache

```json
{
  "env": {
    "MCP_DATA_DIR": "${workspaceFolder}/.mcp-cache"
  }
}
```

### 3. Limit Search Scope

When searching:
```
@code-intelligence search in src/ directory only
```

### 4. Enable Caching

```json
{
  "env": {
    "MCP_AUTO_INDEX": "true",
    "MCP_AUTO_INDEX_INTERVAL": "300000"
  }
}
```

---

## 📊 Monitoring in Cursor

### Check Health

```
@code-intelligence diagnostics.health
```

### View Metrics

```
@code-intelligence diagnostics.metrics
```

### Debug Logs

```
@code-intelligence diagnostics.logs limit 20
```

---

## 🔄 Updates

### Updating the Server

```bash
# Pull changes
git pull

# Rebuild
cd packages/server
npm install
npm run build

# Reload Cursor
Cmd/Ctrl + Shift + P → "Developer: Reload Window"
```

---

## 🔄 Optional: Automatic Re-Indexing with Git Hooks

Keep your code index synchronized with commits automatically.

### How It Works

When you commit changes in Cursor (or via command line), a post-commit hook triggers incremental re-indexing in the background. This ensures Cursor's AI always works with up-to-date code intelligence.

### Installation

**Option 1: Global (All Repositories)**

```bash
cd /path/to/BetterCoder
./scripts/install-git-hooks.sh
# Choose option 3 for global installation
```

**Option 2: Specific Repository**

```bash
cd /path/to/BetterCoder
./scripts/install-git-hooks.sh
# Choose option 1 or 2 for specific repositories
```

### Configuration

Add to your shell profile (`~/.bashrc` or `~/.zshrc`):

```bash
# Enable auto-indexing (default: true)
export BETTERCODER_AUTO_INDEX=true

# Disable for specific commits if needed
BETTERCODER_AUTO_INDEX=false git commit -m "Skip indexing"
```

### Benefits for Cursor

- **Always Current** - Code intelligence stays synced with your latest commits
- **No Manual Steps** - Indexing happens automatically in the background
- **Fast Commits** - Hook adds <100ms, actual indexing runs async
- **Smart Updates** - Only changed files are re-indexed

### Workflow Example

```bash
# Edit code in Cursor
# Make changes to src/auth.js

# Commit via Cursor's git integration or terminal
git commit -m "Add password reset feature"
# [BetterCoder] Re-index triggered for commit 7a3f2c1

# Continue using Cursor - index updates in background
# Within seconds, your changes are searchable:
@code-intelligence context.search "password reset"
# Returns the newly added code!
```

### Verification

Check that indexing is working:

```bash
# After committing, check server logs
# Should show:
# "Processing trigger file"
# "Incremental indexing completed: files_updated=2, symbols_updated=8"

# Or check Cursor chat
@code-intelligence diagnostics.repo_stats
# Should show updated last_indexed_commit matching your latest commit
```

### Troubleshooting

**Hook not executing?**
```bash
# Verify installation
ls -la /path/to/repo/.git/hooks/post-commit

# Make executable if needed
chmod +x /path/to/repo/.git/hooks/post-commit
```

**Index not updating?**
```bash
# Ensure BetterCoder server is running
@code-intelligence diagnostics.health

# Check trigger directory
ls ~/.bettercoder/triggers/
# Files should appear briefly and then be processed
```

For complete documentation, see [Git Hooks Guide](GIT_HOOKS.md).

---

## 📚 Additional Resources

- [API Reference](API.md) - All available tools
- [Examples](EXAMPLES.md) - Detailed workflows
- [Troubleshooting](DEVELOPMENT.md#troubleshooting)
- [Git Hooks Guide](GIT_HOOKS.md) - Automatic re-indexing setup

---

## ✨ Quick Reference

```bash
# Setup
./scripts/setup-cursor.sh

# Start indexer
cd packages/indexer && source venv/bin/activate && python src/main.py

# In Cursor chat
@code-intelligence context.bootstrap /path/to/project
@code-intelligence context.search "query"
@code-intelligence memory.upsert "decision"
@code-intelligence diagnostics.health
```

---

**Cursor is now enhanced with deep code intelligence!** 🚀
