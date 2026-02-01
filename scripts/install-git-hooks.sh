#!/bin/bash
#
# Install BetterCoder git hooks for automatic re-indexing
#
# This script installs post-commit hooks into your repositories
# to automatically trigger re-indexing after each commit.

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

# Get script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
HOOK_SOURCE="$PROJECT_ROOT/git-hooks/post-commit"

info "BetterCoder Git Hooks Installer"
echo ""

# Check if hook source exists
if [ ! -f "$HOOK_SOURCE" ]; then
    error "Hook source not found: $HOOK_SOURCE"
    exit 1
fi

# Determine target repositories
if [ -n "$1" ]; then
    # Install to specific repository
    TARGET_REPOS=("$1")
else
    # Ask user for repositories
    echo "Where would you like to install the git hooks?"
    echo ""
    echo "1) Current repository only ($(pwd))"
    echo "2) Specific repository (you specify path)"
    echo "3) Global (all repositories for current user)"
    echo ""
    read -p "Choice [1-3]: " CHOICE

    case $CHOICE in
        1)
            TARGET_REPOS=("$(pwd)")
            ;;
        2)
            read -p "Enter repository path: " REPO_PATH
            TARGET_REPOS=("$REPO_PATH")
            ;;
        3)
            info "Installing global git hook template..."
            GLOBAL_HOOKS="$(git config --global core.hooksPath || echo "$HOME/.git-hooks")"

            if [ -z "$(git config --global core.hooksPath)" ]; then
                git config --global core.hooksPath "$HOME/.git-hooks"
                info "Set global hooks path: $HOME/.git-hooks"
            fi

            mkdir -p "$GLOBAL_HOOKS"
            cp "$HOOK_SOURCE" "$GLOBAL_HOOKS/post-commit"
            chmod +x "$GLOBAL_HOOKS/post-commit"

            success "Global hook installed at: $GLOBAL_HOOKS/post-commit"
            success "This hook will apply to all new repositories"
            echo ""
            info "To apply to existing repositories, run this script again and choose option 1 or 2"
            exit 0
            ;;
        *)
            error "Invalid choice"
            exit 1
            ;;
    esac
fi

# Install hooks to target repositories
for REPO in "${TARGET_REPOS[@]}"; do
    info "Installing hook for: $REPO"

    # Check if it's a git repository
    if [ ! -d "$REPO/.git" ]; then
        error "Not a git repository: $REPO"
        continue
    fi

    HOOK_TARGET="$REPO/.git/hooks/post-commit"

    # Backup existing hook if present
    if [ -f "$HOOK_TARGET" ]; then
        warn "Existing hook found, creating backup..."
        cp "$HOOK_TARGET" "$HOOK_TARGET.backup.$(date +%s)"
    fi

    # Copy and make executable
    cp "$HOOK_SOURCE" "$HOOK_TARGET"
    chmod +x "$HOOK_TARGET"

    success "Hook installed: $HOOK_TARGET"
done

echo ""
success "Installation complete!"
echo ""
info "Configuration options (set in your shell):"
echo ""
echo "  # Enable/disable auto-indexing (default: true)"
echo "  export BETTERCODER_AUTO_INDEX=true"
echo ""
echo "  # Server name (default: bettercoder)"
echo "  export BETTERCODER_SERVER=bettercoder"
echo ""
info "The hook will automatically trigger re-indexing after each commit"
info "Re-indexing happens in the background and won't slow down your commits"
echo ""
