# BetterCoder Indexer

Python indexer service for code parsing, embeddings, and vector search.

Part of the **BetterCoder** project - AI-powered code understanding through MCP.

## Development

```bash
# Create virtual environment
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Run service
python src/main.py

# Run tests
pytest

# Format code
black src/
ruff check src/

# Type check
mypy src/
```

## Structure

- `src/main.py` - FastAPI service entry point
- `src/api/` - HTTP API routes
- `src/parser/` - Tree-sitter code parsing
- `src/embeddings/` - Local embedding model
- `src/vector/` - FAISS vector store
- `src/graph/` - Symbol graph builder
