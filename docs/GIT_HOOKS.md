# Git Hooks for Automatic Re-Indexing

BetterCoder supports automatic incremental re-indexing after each git commit through a git hook integration system.

## How It Works

```
┌─────────────┐       ┌──────────────┐       ┌─────────────────┐       ┌──────────────┐
│ git commit  │  -->  │ post-commit  │  -->  │ Trigger File    │  -->  │ Server       │
│             │       │ Hook         │       │ ~/.bettercoder/ │       │ Re-indexes   │
└─────────────┘       └──────────────┘       └─────────────────┘       └──────────────┘
```

**Step 1: Git Commit**
When you commit changes to your repository, git automatically runs the `post-commit` hook.

**Step 2: Post-Commit Hook**
The hook creates a trigger file containing the commit hash:
- File location: `~/.bettercoder/triggers/<repo-hash>.trigger`
- File content: The commit hash (e.g., `abc123def456`)
- The hook runs in the background and doesn't slow down your commit

**Step 3: Trigger File Watcher**
The BetterCoder server watches the triggers directory and detects new trigger files.

**Step 4: Incremental Re-Indexing**
The server:
1. Reads the commit hash from the trigger file
2. Identifies which repository it belongs to
3. Compares with the last indexed commit
4. Runs incremental indexing to update only changed files
5. Deletes the trigger file when done

## Installation

### Option 1: Current Repository Only

Install the git hook in your current repository:

```bash
cd /path/to/your/repo
/path/to/BetterCoder/scripts/install-git-hooks.sh
# Choose option 1
```

### Option 2: Specific Repository

Install the git hook in a specific repository:

```bash
/path/to/BetterCoder/scripts/install-git-hooks.sh
# Choose option 2
# Enter the repository path when prompted
```

### Option 3: Global (All Repositories)

Install the git hook globally for all repositories:

```bash
/path/to/BetterCoder/scripts/install-git-hooks.sh
# Choose option 3
```

This sets up the hook template at `~/.git-hooks/post-commit` and configures git to use it for all repositories.

**Note:** Global hooks only apply to new repositories. For existing repositories, run the script again and choose option 1 or 2.

## Configuration

### Enable/Disable Auto-Indexing

Set environment variables in your shell profile (`~/.bashrc`, `~/.zshrc`, etc.):

```bash
# Enable auto-indexing (default)
export BETTERCODER_AUTO_INDEX=true

# Disable auto-indexing
export BETTERCODER_AUTO_INDEX=false

# Configure server name (if running multiple instances)
export BETTERCODER_SERVER=bettercoder
```

### Disable for a Single Commit

```bash
BETTERCODER_AUTO_INDEX=false git commit -m "Skip indexing for this commit"
```

## Manual Installation

If you prefer to install the hook manually:

```bash
# Copy the hook
cp git-hooks/post-commit /path/to/your/repo/.git/hooks/post-commit

# Make it executable
chmod +x /path/to/your/repo/.git/hooks/post-commit
```

## Uninstallation

### Remove from Specific Repository

```bash
rm /path/to/your/repo/.git/hooks/post-commit
```

### Remove Global Hook

```bash
# Remove the hook file
rm ~/.git-hooks/post-commit

# Optionally, unset the global hooks path
git config --global --unset core.hooksPath
```

## How It Differs from Full Re-Indexing

### Initial Indexing (Full)
- Triggered: First time `context.bootstrap` is called
- Scans: All tracked files in the repository
- Time: Seconds to minutes (depending on repo size)
- Use case: New repositories, complete re-index

### Incremental Indexing (Git Hook)
- Triggered: After each git commit
- Scans: Only files changed since last index
- Time: Milliseconds to seconds
- Use case: Keeping index up-to-date during development

## Troubleshooting

### Hook Not Running

**Check if hook is installed:**
```bash
ls -la /path/to/repo/.git/hooks/post-commit
```

**Check if hook is executable:**
```bash
chmod +x /path/to/repo/.git/hooks/post-commit
```

**Check environment variable:**
```bash
echo $BETTERCODER_AUTO_INDEX
# Should print "true" (or nothing, which defaults to true)
```

### Trigger Files Not Being Processed

**Check if server is running:**
```bash
# Server should show this in logs:
# "Starting trigger file watcher"
# "Trigger watcher started successfully"
```

**Check trigger directory:**
```bash
ls -la ~/.bettercoder/triggers/
# Should show .trigger files being created and deleted
```

**Check server logs:**
```bash
# Look for messages like:
# "Processing trigger file"
# "Starting incremental re-indexing"
# "Incremental indexing completed"
```

### Trigger Files Accumulating

If trigger files are not being deleted, it means:
- Server is not running
- Server crashed during processing
- Repository not found in database

**Solution:**
1. Start the server
2. Add the repository via `context.bootstrap`
3. Manually delete old trigger files: `rm ~/.bettercoder/triggers/*.trigger`

### Hook Slowing Down Commits

The hook is designed to be fast (<100ms). If commits are slow:

**Check hook output:**
```bash
# Commit and watch for hook messages
git commit -m "Test"
# Should see:
# [BetterCoder] Commit detected, triggering incremental re-index...
# [BetterCoder] Re-index triggered for commit abc123
```

**Disable if necessary:**
```bash
export BETTERCODER_AUTO_INDEX=false
```

## Advanced: How Repo Hashing Works

The hook uses MD5 hashing to identify repositories:

```bash
# Get repository root
REPO_ROOT=$(git rev-parse --show-toplevel)

# Generate hash (matches server logic)
REPO_HASH=$(echo -n "$REPO_ROOT" | md5sum | cut -d' ' -f1)

# Trigger file name
echo "$COMMIT_HASH" > ~/.bettercoder/triggers/$REPO_HASH.trigger
```

The server uses the same hashing logic to match trigger files to repositories.

## Integration with CI/CD

You can use git hooks in CI/CD pipelines for automatic indexing:

```yaml
# .github/workflows/index.yml
name: Index Code on Commit

on:
  push:
    branches: [main, develop]

jobs:
  index:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3

      - name: Trigger BetterCoder Re-Index
        run: |
          REPO_ROOT=$(pwd)
          COMMIT_HASH=$(git rev-parse HEAD)
          REPO_HASH=$(echo -n "$REPO_ROOT" | md5sum | cut -d' ' -f1)

          # Create trigger file on remote server
          ssh user@server "echo '$COMMIT_HASH' > ~/.bettercoder/triggers/$REPO_HASH.trigger"
```

## Best Practices

1. **Install globally** if you work on multiple repositories
2. **Keep server running** for automatic processing
3. **Monitor trigger directory** to ensure files are being processed
4. **Use environment variables** to control behavior per repository
5. **Disable for large merges** if you prefer manual re-indexing

## Examples

### Example: Development Workflow

```bash
# Install hook globally once
~/BetterCoder/scripts/install-git-hooks.sh
# Choose option 3

# Work on your code
cd ~/projects/my-app
vim src/auth.js

# Commit (hook runs automatically)
git commit -m "Add password reset"
# [BetterCoder] Re-index triggered for commit 7a3f2c1

# Continue working - index stays up-to-date
vim src/auth.js
git commit -m "Fix validation bug"
# [BetterCoder] Re-index triggered for commit 9b4e3d2
```

### Example: Selective Indexing

```bash
# Normal commit - indexed automatically
git commit -m "Implement feature"

# Skip indexing for minor changes
BETTERCODER_AUTO_INDEX=false git commit -m "Fix typo in comment"

# Re-enable for next commit
git commit -m "Important refactor"
# [BetterCoder] Re-index triggered
```

## FAQ

**Q: Does the hook slow down my commits?**
A: No. The hook creates a small file (<50 bytes) and exits immediately (<100ms). The actual indexing happens asynchronously in the background.

**Q: What if I commit while offline?**
A: The trigger file is created locally. When the server is next available, it will process all accumulated trigger files.

**Q: Can I use this with GitHub Desktop / GitKraken / other GUI tools?**
A: Yes. Git hooks work with all git clients (CLI, GUI, IDE integrations).

**Q: What happens if the same repository is committed multiple times quickly?**
A: Multiple trigger files are created. The server processes them in order, but if a repository is already at the latest commit, it skips re-indexing.

**Q: Can I see what files were re-indexed?**
A: Yes. Check the server logs for detailed information:
```
Incremental indexing completed: files_updated=5, files_deleted=1, symbols_updated=23
```

**Q: Does this work with git worktrees?**
A: Yes. Each worktree is treated as a separate repository with its own trigger files.
