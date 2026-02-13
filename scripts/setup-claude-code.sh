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

info "MCP Code Intelligence Server - Claude Code Setup (Docker mode)"
echo ""

# Check if Docker containers are running
if ! docker ps --format '{{.Names}}' | grep -q 'bettercoder-server'; then
    warn "bettercoder-server container is not running."
    info "Starting Docker services..."
    docker compose -f "$PROJECT_ROOT/docker-compose.yml" up -d
    info "Waiting for services to be ready..."
    sleep 10
fi

if docker ps --format '{{.Names}}' | grep -q 'bettercoder-server'; then
    success "bettercoder-server container is running"
else
    error "Failed to start bettercoder-server container. Run 'docker compose up -d' manually."
    exit 1
fi

# Check if 'claude' CLI is available and use it for MCP setup (preferred method)
if command -v claude &> /dev/null; then
    info "Found Claude CLI. Using 'claude mcp add' to register server..."

    claude mcp add better-coder \
        -- docker exec -i bettercoder-server node dist/index.js

    success "Claude Code MCP server registered via CLI!"
else
    # Fallback: manually edit config file
    warn "Claude CLI not found. Falling back to manual config file setup..."

    CLAUDE_CONFIG="$HOME/.claude.json"
    if [ ! -f "$CLAUDE_CONFIG" ]; then
        error "Claude Code config not found at $CLAUDE_CONFIG. Please run 'claude' first."
        exit 1
    fi

    info "Found Claude Code config: $CLAUDE_CONFIG"

    if command -v python3 &> /dev/null; then
        info "Using python3 to update config..."
        python3 -c "
import json, sys
with open('$CLAUDE_CONFIG', 'r') as f:
    config = json.load(f)

proj_key = '$PROJECT_ROOT'
if proj_key not in config.get('projects', {}):
    print('Project not found in config. Run claude in the project directory first.', file=sys.stderr)
    sys.exit(1)

config['projects'][proj_key]['mcpServers']['better-coder'] = {
    'type': 'stdio',
    'command': 'docker',
    'args': ['exec', '-i', 'bettercoder-server', 'node', 'dist/index.js']
}

with open('$CLAUDE_CONFIG', 'w') as f:
    json.dump(config, f, indent=2)
"
        if [ $? -eq 0 ]; then
            success "Claude Code configuration updated!"
        else
            error "Failed to update config."
            exit 1
        fi
    else
        warn "python3 not found. Please manually update $CLAUDE_CONFIG"
        echo ""
        echo "Set mcpServers.better-coder to:"
        echo '  {'
        echo '    "type": "stdio",'
        echo '    "command": "docker",'
        echo '    "args": ["exec", "-i", "bettercoder-server", "node", "dist/index.js"]'
        echo '  }'
        echo ""
        exit 0
    fi
fi

echo ""
info "Configuration added:"
echo "  Server: better-coder"
echo "  Command: docker exec -i bettercoder-server node dist/index.js"
echo ""

info "Next steps:"
echo ""
echo "1. Ensure Docker services are running:"
echo "   docker compose -f $PROJECT_ROOT/docker-compose.yml up -d"
echo ""
echo "2. Start Claude Code:"
echo "   claude"
echo ""
echo "3. Verify the server is connected:"
echo "   In Claude Code, run /mcp and check 'better-coder' is connected"
echo ""
echo "4. Try a command:"
echo "   Ask Claude: 'Bootstrap the repository at /path/to/your/project'"
echo ""

success "Setup complete!"
