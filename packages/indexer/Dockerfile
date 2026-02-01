# Python Indexer Service Dockerfile
FROM python:3.11-slim

LABEL maintainer="MCP Code Intelligence"
LABEL description="Python indexer service for code parsing, embeddings, and vector search"

# Install system dependencies
RUN apt-get update && apt-get install -y \
    build-essential \
    git \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Copy requirements first for better layer caching
COPY requirements.txt .

# Install Python dependencies
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt

# Download embedding model during build (optional - speeds up first run)
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('all-MiniLM-L6-v2')" || true

# Copy application code
COPY src/ ./src/
COPY vendor/ ./vendor/ 2>/dev/null || true

# Build Tree-sitter parsers
RUN python -c "from tree_sitter import Language; Language.build_library('build/languages.so', ['vendor/tree-sitter-java', 'vendor/tree-sitter-python'])" || echo "Tree-sitter build skipped - install parsers manually"

# Create non-root user
RUN useradd -m -u 1000 indexer && \
    chown -R indexer:indexer /app

USER indexer

# Expose port
EXPOSE 8765

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD curl -f http://localhost:8765/health || exit 1

# Run the service
CMD ["python", "src/main.py"]
