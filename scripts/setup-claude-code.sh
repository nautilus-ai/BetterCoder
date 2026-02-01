#!/bin/bash

# Setup script to configure MCP Code Intelligence Server with Claude Code

set -e

COLOR_RESET='\033[0m'
COLOR_GREEN='\033[0;32m'
COLOR_BLUE='\033[0;34m'
COLOR_YELLOW='\033[1;33m'
COLOR_RED='\033[0;31m'

info() {
    echo -e "${COLOR_BLUE}[INFO]${COLOR_RESET} $1"
}

success() {
    echo -e "${COLOR_GREEN}[SUCCESS]${COLOR_RESET} $1"
}

warn() {
    echo -e "${COLOR_YELLOW}[WARN]${COLOR_RESET} $1"
}

error() {
    echo -e "${COLOR_RED}[ERROR]${COLOR_RESET} $1"
}

# Get the absolute path to this script's directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
SERVER_PATH="$PROJECT_ROOT/packages/server/dist/index.js"

info "MCP Code Intelligence Server - Claude Code Setup"
echo ""

# Check if server is built
if [ ! -f "$SERVER_PATH" ]; then
    error "Server not built. Building now..."
    cd "$PROJECT_ROOT/packages/server"
    npm run build
    success "Server built successfully"
fi

# Find Claude Code config
CLAUDE_CONFIG=""
if [ -f "$HOME/.claude/config.json" ]; then
    CLAUDE_CONFIG="$HOME/.claude/config.json"
elif [ -f "$HOME/.config/claude/config.json" ]; then
    CLAUDE_CONFIG="$HOME/.config/claude/config.json"
else
    warn "Claude Code config not found. Creating new config..."
    mkdir -p "$HOME/.claude"
    CLAUDE_CONFIG="$HOME/.claude/config.json"
    echo '{"mcpServers":{}}' > "$CLAUDE_CONFIG"
fi

info "Found Claude Code config: $CLAUDE_CONFIG"

# Backup existing config
cp "$CLAUDE_CONFIG" "$CLAUDE_CONFIG.backup"
info "Backed up existing config to $CLAUDE_CONFIG.backup"

# Create MCP server configuration
MCP_CONFIG=$(cat <<EOF
{
  "command": "node",
  "args": [
    "$SERVER_PATH"
  ],
  "env": {
    "MCP_DATA_DIR": "$HOME/.mcp-code-intelligence",
    "MCP_INDEXER_URL": "http://127.0.0.1:8765",
    "LOG_LEVEL": "info"
  }
}
EOF
)

# Use jq if available, otherwise use manual JSON manipulation
if command -v jq &> /dev/null; then
    info "Using jq to update config..."
    jq --argjson server "$MCP_CONFIG" '.mcpServers["code-intelligence"] = $server' "$CLAUDE_CONFIG" > "$CLAUDE_CONFIG.tmp"
    mv "$CLAUDE_CONFIG.tmp" "$CLAUDE_CONFIG"
else
    warn "jq not found. Please manually add the following to $CLAUDE_CONFIG:"
    echo ""
    echo "Add this under 'mcpServers':"
    echo ""
    echo "  \"code-intelligence\": $MCP_CONFIG"
    echo ""
    exit 0
fi

success "Claude Code configuration updated!"
echo ""

info "Configuration added:"
echo "  Server: code-intelligence"
echo "  Command: node $SERVER_PATH"
echo "  Data Dir: $HOME/.mcp-code-intelligence"
echo ""

info "Next steps:"
echo ""
echo "1. Start the Python indexer service:"
echo "   cd $PROJECT_ROOT/packages/indexer"
echo "   source venv/bin/activate"
echo "   python src/main.py"
echo ""
echo "2. In a new terminal, start Claude Code:"
echo "   claude"
echo ""
echo "3. Verify the server is connected:"
echo "   In Claude Code, you should see 'code-intelligence' server available"
echo ""
echo "4. Try a command:"
echo "   Ask Claude: 'Bootstrap the repository at /path/to/your/project'"
echo ""

success "Setup complete! 🎉"
