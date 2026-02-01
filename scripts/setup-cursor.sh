#!/bin/bash

# Setup script to configure MCP Code Intelligence Server with Cursor AI editor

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

info "MCP Code Intelligence Server - Cursor Setup"
echo ""

# Check if server is built
if [ ! -f "$SERVER_PATH" ]; then
    error "Server not built. Building now..."
    cd "$PROJECT_ROOT/packages/server"
    npm run build
    success "Server built successfully"
fi

# Find Cursor settings
CURSOR_SETTINGS=""
SETTINGS_LOCATIONS=(
    "$HOME/.config/Cursor/User/settings.json"
    "$HOME/Library/Application Support/Cursor/User/settings.json"
    "$APPDATA/Cursor/User/settings.json"
)

for location in "${SETTINGS_LOCATIONS[@]}"; do
    if [ -f "$location" ]; then
        CURSOR_SETTINGS="$location"
        break
    fi
done

if [ -z "$CURSOR_SETTINGS" ]; then
    warn "Cursor settings not found. Creating new settings file..."

    # Try to create in standard location
    if [ "$(uname)" = "Darwin" ]; then
        SETTINGS_DIR="$HOME/Library/Application Support/Cursor/User"
    else
        SETTINGS_DIR="$HOME/.config/Cursor/User"
    fi

    mkdir -p "$SETTINGS_DIR"
    CURSOR_SETTINGS="$SETTINGS_DIR/settings.json"
    echo '{"mcp.servers":{}}' > "$CURSOR_SETTINGS"
fi

info "Found Cursor settings: $CURSOR_SETTINGS"

# Backup existing settings
cp "$CURSOR_SETTINGS" "$CURSOR_SETTINGS.backup"
info "Backed up existing settings to $CURSOR_SETTINGS.backup"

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
  },
  "autoStart": true
}
EOF
)

# Use jq if available, otherwise use manual JSON manipulation
if command -v jq &> /dev/null; then
    info "Using jq to update settings..."

    # Ensure mcp.servers key exists
    if ! jq -e '.["mcp.servers"]' "$CURSOR_SETTINGS" > /dev/null 2>&1; then
        jq '. + {"mcp.servers": {}}' "$CURSOR_SETTINGS" > "$CURSOR_SETTINGS.tmp"
        mv "$CURSOR_SETTINGS.tmp" "$CURSOR_SETTINGS"
    fi

    jq --argjson server "$MCP_CONFIG" '.["mcp.servers"]["code-intelligence"] = $server' "$CURSOR_SETTINGS" > "$CURSOR_SETTINGS.tmp"
    mv "$CURSOR_SETTINGS.tmp" "$CURSOR_SETTINGS"
else
    warn "jq not found. Please manually add the following to $CURSOR_SETTINGS:"
    echo ""
    echo "Add this under 'mcp.servers':"
    echo ""
    echo "  \"code-intelligence\": $MCP_CONFIG"
    echo ""
    exit 0
fi

success "Cursor settings updated!"
echo ""

info "Configuration added:"
echo "  Server: code-intelligence"
echo "  Command: node $SERVER_PATH"
echo "  Data Dir: $HOME/.mcp-code-intelligence"
echo "  Auto Start: enabled"
echo ""

info "Next steps:"
echo ""
echo "1. Start the Python indexer service:"
echo "   cd $PROJECT_ROOT/packages/indexer"
echo "   source venv/bin/activate"
echo "   python src/main.py"
echo ""
echo "2. In a new terminal, start or reload Cursor:"
echo "   - Press Cmd/Ctrl + Shift + P"
echo "   - Type 'Developer: Reload Window'"
echo "   - Press Enter"
echo ""
echo "3. Verify the server is connected:"
echo "   - Look for MCP indicator in Cursor's status bar"
echo "   - Open Command Palette and look for 'code-intelligence' server"
echo ""
echo "4. Try a command in Cursor's chat:"
echo "   @code-intelligence Bootstrap the repository at /path/to/your/project"
echo ""
echo "5. For more usage examples, see:"
echo "   $PROJECT_ROOT/docs/CURSOR_INTEGRATION.md"
echo ""

success "Setup complete! 🎉"
