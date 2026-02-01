#!/bin/bash

# MCP Code Intelligence Server - Installation Script
# Supports both manual and Docker installation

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

banner() {
    echo ""
    echo "╔═══════════════════════════════════════════════════════════════╗"
    echo "║                                                               ║"
    echo "║        MCP Code Intelligence Server - Installation          ║"
    echo "║                                                               ║"
    echo "╚═══════════════════════════════════════════════════════════════╝"
    echo ""
}

check_command() {
    if command -v $1 &> /dev/null; then
        success "$1 is installed"
        return 0
    else
        warn "$1 is not installed"
        return 1
    fi
}

install_docker() {
    banner
    info "Installing with Docker Compose..."
    echo ""

    # Check Docker and Docker Compose
    if ! check_command docker; then
        error "Docker is not installed. Please install Docker first."
        echo "Visit: https://docs.docker.com/get-docker/"
        exit 1
    fi

    if ! check_command docker-compose && ! docker compose version &> /dev/null; then
        error "Docker Compose is not installed."
        echo "Visit: https://docs.docker.com/compose/install/"
        exit 1
    fi

    info "Building Docker images..."
    docker-compose build

    info "Starting services..."
    docker-compose up -d

    echo ""
    success "Docker installation complete!"
    echo ""
    info "Services running:"
    echo "  - Indexer Service: http://localhost:8765"
    echo "  - MCP Server: stdio"
    echo ""
    info "Check status: docker-compose ps"
    info "View logs: docker-compose logs -f"
    info "Stop: docker-compose down"
    echo ""
}

install_manual() {
    banner
    info "Installing manually..."
    echo ""

    # Check prerequisites
    info "Checking prerequisites..."

    local missing_deps=0

    if ! check_command node; then
        error "Node.js 18+ is required"
        ((missing_deps++))
    else
        node_version=$(node -v | cut -d'v' -f2 | cut -d'.' -f1)
        if [ $node_version -lt 18 ]; then
            error "Node.js 18+ is required (found v$node_version)"
            ((missing_deps++))
        fi
    fi

    if ! check_command python3; then
        error "Python 3.9+ is required"
        ((missing_deps++))
    else
        python_version=$(python3 -c 'import sys; print(".".join(map(str, sys.version_info[:2])))')
        python_major=$(echo $python_version | cut -d'.' -f1)
        python_minor=$(echo $python_version | cut -d'.' -f2)
        if [ $python_major -lt 3 ] || ([ $python_major -eq 3 ] && [ $python_minor -lt 9 ]); then
            error "Python 3.9+ is required (found $python_version)"
            ((missing_deps++))
        fi
    fi

    if ! check_command git; then
        warn "Git is recommended but not required"
    fi

    if [ $missing_deps -gt 0 ]; then
        error "Missing required dependencies. Please install them first."
        exit 1
    fi

    echo ""
    info "Installing Node.js dependencies..."
    cd packages/server
    npm install
    success "Node.js dependencies installed"

    info "Building TypeScript..."
    npm run build
    success "TypeScript build complete"

    echo ""
    info "Installing Python dependencies..."
    cd ../indexer

    if [ ! -d "venv" ]; then
        info "Creating Python virtual environment..."
        python3 -m venv venv
    fi

    info "Activating virtual environment..."
    source venv/bin/activate

    info "Installing packages..."
    pip install --upgrade pip
    pip install -r requirements.txt
    success "Python dependencies installed"

    info "Downloading embedding model (this may take a few minutes)..."
    python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('all-MiniLM-L6-v2')" || warn "Embedding model download failed - will download on first run"

    cd ../..

    echo ""
    success "Manual installation complete!"
    echo ""
    info "To run the services:"
    echo ""
    echo "  Terminal 1 (Indexer):"
    echo "    cd packages/indexer"
    echo "    source venv/bin/activate"
    echo "    python src/main.py"
    echo ""
    echo "  Terminal 2 (MCP Server):"
    echo "    cd packages/server"
    echo "    node dist/index.js"
    echo ""
}

create_config() {
    info "Creating default configuration..."

    mkdir -p ~/.mcp-code-intelligence

    if [ ! -f ~/.mcp-code-intelligence/config.json ]; then
        cp config.example.json ~/.mcp-code-intelligence/config.json
        success "Created config at ~/.mcp-code-intelligence/config.json"
    else
        info "Config already exists at ~/.mcp-code-intelligence/config.json"
    fi
}

show_menu() {
    banner
    echo "Choose installation method:"
    echo ""
    echo "  1) Docker Compose (recommended - easiest)"
    echo "  2) Manual installation (for development)"
    echo "  3) Exit"
    echo ""
    read -p "Enter choice [1-3]: " choice

    case $choice in
        1)
            install_docker
            ;;
        2)
            install_manual
            create_config
            ;;
        3)
            info "Installation cancelled"
            exit 0
            ;;
        *)
            error "Invalid choice"
            exit 1
            ;;
    esac
}

# Main
if [ "$1" == "docker" ]; then
    install_docker
elif [ "$1" == "manual" ]; then
    install_manual
    create_config
elif [ "$1" == "--help" ] || [ "$1" == "-h" ]; then
    banner
    echo "Usage: $0 [docker|manual]"
    echo ""
    echo "Options:"
    echo "  docker  - Install using Docker Compose"
    echo "  manual  - Install manually"
    echo "  (none)  - Show interactive menu"
    echo ""
    exit 0
else
    show_menu
fi
