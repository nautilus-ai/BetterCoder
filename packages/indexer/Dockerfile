# Python Indexer Service Dockerfile
FROM pytorch/pytorch:2.5.1-cuda12.4-cudnn9-runtime

LABEL maintainer="MCP Code Intelligence"
LABEL description="Python indexer service with GPU support"

# Install system dependencies with retry logic
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    git \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Copy requirements first for better layer caching
COPY requirements.txt .

# Install Python dependencies
# Note: torch is already in the base image, but we install other deps
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt

# Download embedding model during build
# Use the correct model name corresponding to src/embeddings/model.py
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('jinaai/jina-embeddings-v2-base-code', trust_remote_code=True)" || true

# Copy application code
COPY src/ ./src/

# Create non-root user
RUN useradd -m -u 1000 indexer && \
    chown -R indexer:indexer /app

USER indexer

# Expose port
EXPOSE 8765

# Health check (increased start period for model loading)
HEALTHCHECK --interval=30s --timeout=30s --start-period=120s --retries=5 \
    CMD curl -f http://localhost:8765/health || exit 1

# Run the service
CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8765"]
