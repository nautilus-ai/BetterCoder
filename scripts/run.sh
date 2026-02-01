#!/bin/bash

# MCP Code Intelligence Server - Run Script
# Convenient script to start services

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

error() {
    echo -e "${COLOR_RED}[ERROR]${COLOR_RESET} $1"
}

run_docker() {
    info "Starting services with Docker Compose..."

    if ! command -v docker &> /dev/null; then
        error "Docker is not installed"
        exit 1
    fi

    docker-compose up -d

    success "Services started!"
    echo ""
    info "Status: docker-compose ps"
    info "Logs: docker-compose logs -f"
    info "Stop: docker-compose down"
    echo ""
}

run_manual() {
    info "Starting services manually..."

    # Check if built
    if [ ! -f "packages/server/dist/index.js" ]; then
        error "Server not built. Run: cd packages/server && npm run build"
        exit 1
    fi

    if [ ! -d "packages/indexer/venv" ]; then
        error "Python venv not found. Run: cd packages/indexer && python -m venv venv && source venv/bin/activate && pip install -r requirements.txt"
        exit 1
    fi

    # Create tmux session or use separate terminals
    if command -v tmux &> /dev/null; then
        info "Starting in tmux session 'mcp-server'..."

        # Kill existing session if it exists
        tmux kill-session -t mcp-server 2>/dev/null || true

        # Create new session
        tmux new-session -d -s mcp-server -n indexer

        # Start indexer in first pane
        tmux send-keys -t mcp-server:indexer "cd $(pwd)/packages/indexer" C-m
        tmux send-keys -t mcp-server:indexer "source venv/bin/activate" C-m
        tmux send-keys -t mcp-server:indexer "python src/main.py" C-m

        # Create second pane for server
        tmux split-window -t mcp-server:indexer -h

        # Start MCP server in second pane
        tmux send-keys -t mcp-server:indexer "cd $(pwd)/packages/server" C-m
        tmux send-keys -t mcp-server:indexer "node dist/index.js" C-m

        success "Services started in tmux session!"
        echo ""
        info "Attach to session: tmux attach -t mcp-server"
        info "Detach: Ctrl+B then D"
        info "Kill session: tmux kill-session -t mcp-server"
        echo ""

        # Ask if user wants to attach
        read -p "Attach to session now? [y/N]: " attach
        if [ "$attach" == "y" ] || [ "$attach" == "Y" ]; then
            tmux attach -t mcp-server
        fi
    else
        error "tmux not found. Please run services in separate terminals:"
        echo ""
        echo "  Terminal 1:"
        echo "    cd packages/indexer"
        echo "    source venv/bin/activate"
        echo "    python src/main.py"
        echo ""
        echo "  Terminal 2:"
        echo "    cd packages/server"
        echo "    node dist/index.js"
        echo ""
        exit 1
    fi
}

stop_docker() {
    info "Stopping Docker services..."
    docker-compose down
    success "Services stopped"
}

stop_manual() {
    info "Stopping manual services..."

    if command -v tmux &> /dev/null; then
        tmux kill-session -t mcp-server 2>/dev/null && success "tmux session killed" || info "No tmux session found"
    fi

    # Kill processes by port
    lsof -ti:8765 | xargs kill -9 2>/dev/null && info "Killed indexer (port 8765)" || true

    success "Services stopped"
}

show_status() {
    info "Checking service status..."
    echo ""

    # Check if Docker is running
    if docker-compose ps 2>/dev/null | grep -q "Up"; then
        echo "Docker services:"
        docker-compose ps
        echo ""
    fi

    # Check manual services
    if lsof -i:8765 &>/dev/null; then
        success "Indexer running on port 8765"
    else
        error "Indexer not running"
    fi

    if tmux has-session -t mcp-server 2>/dev/null; then
        success "tmux session 'mcp-server' is active"
    else
        info "No tmux session found"
    fi

    echo ""
}

show_logs() {
    if docker-compose ps 2>/dev/null | grep -q "Up"; then
        info "Showing Docker logs (Ctrl+C to exit)..."
        docker-compose logs -f
    else
        error "Docker services not running"
        exit 1
    fi
}

show_help() {
    echo "MCP Code Intelligence Server - Run Script"
    echo ""
    echo "Usage: $0 [command]"
    echo ""
    echo "Commands:"
    echo "  start-docker   - Start with Docker Compose"
    echo "  start-manual   - Start manually (requires tmux)"
    echo "  stop-docker    - Stop Docker services"
    echo "  stop-manual    - Stop manual services"
    echo "  status         - Show service status"
    echo "  logs           - Show Docker logs"
    echo "  restart-docker - Restart Docker services"
    echo "  help           - Show this help"
    echo ""
    echo "No command: Interactive menu"
    echo ""
}

show_menu() {
    echo ""
    echo "MCP Code Intelligence Server"
    echo ""
    echo "Choose an action:"
    echo ""
    echo "  1) Start (Docker)"
    echo "  2) Start (Manual)"
    echo "  3) Stop (Docker)"
    echo "  4) Stop (Manual)"
    echo "  5) Show Status"
    echo "  6) Show Logs (Docker)"
    echo "  7) Exit"
    echo ""
    read -p "Enter choice [1-7]: " choice

    case $choice in
        1) run_docker ;;
        2) run_manual ;;
        3) stop_docker ;;
        4) stop_manual ;;
        5) show_status ;;
        6) show_logs ;;
        7) exit 0 ;;
        *) error "Invalid choice"; exit 1 ;;
    esac
}

# Main
case "$1" in
    start-docker)
        run_docker
        ;;
    start-manual)
        run_manual
        ;;
    stop-docker)
        stop_docker
        ;;
    stop-manual)
        stop_manual
        ;;
    restart-docker)
        stop_docker
        run_docker
        ;;
    status)
        show_status
        ;;
    logs)
        show_logs
        ;;
    help|--help|-h)
        show_help
        ;;
    *)
        show_menu
        ;;
esac
