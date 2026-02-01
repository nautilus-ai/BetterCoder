"""
MCP Code Intelligence Indexer Service

FastAPI-based service for code parsing, embeddings, and vector search.
"""

import logging
import os
from contextlib import asynccontextmanager
from typing import List, Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
import uvicorn

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s"
)
logger = logging.getLogger(__name__)

# Models will be loaded on startup
embedding_model = None
vector_stores = {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Lifecycle manager for the FastAPI app"""
    logger.info("Starting MCP Code Intelligence Indexer Service...")

    # TODO: Load embedding model
    # global embedding_model
    # from .embeddings.model import EmbeddingModel
    # embedding_model = EmbeddingModel()
    # logger.info("Embedding model loaded")

    logger.info("Indexer service ready")
    yield

    logger.info("Shutting down indexer service...")
    # Cleanup resources
    vector_stores.clear()


# Create FastAPI app
app = FastAPI(
    title="MCP Code Intelligence Indexer",
    description="Code parsing, embeddings, and vector search service",
    version="0.1.0",
    lifespan=lifespan
)


# ============================================================================
# Request/Response Models
# ============================================================================

class HealthResponse(BaseModel):
    status: str
    version: str
    services: dict


class ParseRequest(BaseModel):
    repo_id: str
    file_path: str
    content: str
    language: str


class Symbol(BaseModel):
    name: str
    qualified_name: Optional[str] = None
    kind: str
    start_line: int
    end_line: int
    start_col: Optional[int] = None
    end_col: Optional[int] = None
    signature: Optional[str] = None
    doc_comment: Optional[str] = None


class ParseResponse(BaseModel):
    repo_id: str
    file_path: str
    language: str
    symbols: List[Symbol]
    imports: List[str]


class EmbedRequest(BaseModel):
    texts: List[str]


class EmbedResponse(BaseModel):
    embeddings: List[List[float]]
    dimension: int


class SearchRequest(BaseModel):
    repo_id: str
    query: str
    limit: int = 10


class SearchResult(BaseModel):
    chunk_id: int
    content: str
    file_path: str
    start_line: int
    end_line: int
    score: float


class SearchResponse(BaseModel):
    repo_id: str
    query: str
    results: List[SearchResult]


class IndexRequest(BaseModel):
    repo_id: str
    file_path: str
    content: str
    language: str
    commit_hash: str


class IndexResponse(BaseModel):
    repo_id: str
    file_path: str
    symbols_count: int
    chunks_count: int
    message: str


class CodeChunk(BaseModel):
    start_line: int
    end_line: int
    content: str
    symbol_name: Optional[str] = None


class ChunkRequest(BaseModel):
    repo_id: str
    file_path: str
    content: str
    language: str


class ChunkResponse(BaseModel):
    repo_id: str
    file_path: str
    chunks: List[CodeChunk]


class GraphMetricsRequest(BaseModel):
    repo_id: str


class GraphMetricsResponse(BaseModel):
    centrality: Optional[dict] = None
    pagerank: Optional[dict] = None


# ============================================================================
# Health Check
# ============================================================================

@app.get("/health", response_model=HealthResponse)
async def health_check():
    """Health check endpoint"""
    return HealthResponse(
        status="healthy",
        version="0.1.0",
        services={
            "parser": "ready",
            "embeddings": "pending",
            "vector_store": "pending"
        }
    )


# ============================================================================
# Parsing Endpoints
# ============================================================================

@app.post("/parse", response_model=ParseResponse)
async def parse_code(request: ParseRequest):
    """Parse code and extract symbols"""
    logger.info(f"Parsing {request.language} file: {request.file_path}")

    try:
        # TODO: Implement actual parsing
        # from .parser.tree_sitter import parse_file
        # symbols = parse_file(request.content, request.language)

        # Placeholder response
        return ParseResponse(
            repo_id=request.repo_id,
            file_path=request.file_path,
            language=request.language,
            symbols=[],
            imports=[]
        )
    except Exception as e:
        logger.error(f"Parse error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ============================================================================
# Embedding Endpoints
# ============================================================================

@app.post("/embed", response_model=EmbedResponse)
async def embed_texts(request: EmbedRequest):
    """Generate embeddings for text chunks"""
    logger.info(f"Embedding {len(request.texts)} texts")

    try:
        # TODO: Implement actual embedding
        # if not embedding_model:
        #     raise HTTPException(status_code=503, detail="Embedding model not loaded")
        # embeddings = embedding_model.embed(request.texts)

        # Placeholder response (384 dimensions for all-MiniLM-L6-v2)
        dimension = 384
        embeddings = [[0.0] * dimension for _ in request.texts]

        return EmbedResponse(
            embeddings=embeddings,
            dimension=dimension
        )
    except Exception as e:
        logger.error(f"Embedding error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ============================================================================
# Search Endpoints
# ============================================================================

@app.post("/search", response_model=SearchResponse)
async def search_code(request: SearchRequest):
    """Semantic code search with graph-aware reranking"""
    logger.info(f"Searching repo {request.repo_id}: {request.query}")

    try:
        from .embeddings.model import get_embedding_model
        from .vector.store import get_vector_store
        from .vector.reranker import rerank_with_graph
        import sqlite3

        # 1. Embed query
        model = get_embedding_model()
        query_embedding = model.embed_single(request.query)

        # 2. Search FAISS index (get more results for reranking)
        vector_store = get_vector_store(request.repo_id)
        initial_results = vector_store.search(query_embedding, k=request.limit * 3)

        if not initial_results:
            return SearchResponse(
                repo_id=request.repo_id,
                query=request.query,
                results=[]
            )

        # 3. Graph-aware reranking
        db_path = os.path.expanduser("~/.mcp-code-intelligence/code-intelligence.db")
        reranked_results = rerank_with_graph(
            initial_results,
            request.repo_id,
            db_path,
            boost_factor=1.5
        )

        # 4. Retrieve chunks from database
        conn = sqlite3.connect(db_path)
        cursor = conn.cursor()

        results = []
        for chunk_id, score in reranked_results[:request.limit]:
            cursor.execute("""
                SELECT c.content, f.path, c.start_line, c.end_line
                FROM chunks c
                JOIN files f ON c.file_id = f.file_id
                WHERE c.chunk_id = ?
            """, (chunk_id,))

            row = cursor.fetchone()
            if row:
                content, file_path, start_line, end_line = row
                results.append(SearchResult(
                    chunk_id=chunk_id,
                    content=content,
                    file_path=file_path,
                    start_line=start_line,
                    end_line=end_line,
                    score=score
                ))

        conn.close()

        logger.info(
            f"Found {len(results)} results for query: {request.query} "
            f"(reranked from {len(initial_results)} initial results)"
        )

        return SearchResponse(
            repo_id=request.repo_id,
            query=request.query,
            results=results
        )
    except Exception as e:
        logger.error(f"Search error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ============================================================================
# Indexing Endpoints
# ============================================================================

@app.post("/index", response_model=IndexResponse)
async def index_file(request: IndexRequest):
    """Index a file (parse + chunk + embed)"""
    logger.info(f"Indexing {request.language} file: {request.file_path}")

    try:
        # TODO: Implement full indexing pipeline
        # 1. Parse file -> extract symbols
        # 2. Chunk file -> create code chunks
        # 3. Embed chunks -> store in FAISS
        # 4. Build graph -> create edges

        # Placeholder response
        return IndexResponse(
            repo_id=request.repo_id,
            file_path=request.file_path,
            symbols_count=0,
            chunks_count=0,
            message="Indexing not yet implemented (placeholder)"
        )
    except Exception as e:
        logger.error(f"Indexing error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/chunk", response_model=ChunkResponse)
async def chunk_file(request: ChunkRequest):
    """Chunk a file into code chunks"""
    logger.info(f"Chunking {request.language} file: {request.file_path}")

    try:
        from .embeddings.chunker import get_chunker

        # Chunk the file
        chunker = get_chunker()
        chunks = chunker.chunk_file(request.file_path, request.content, request.language)

        # Convert to response format
        chunk_models = [
            CodeChunk(
                start_line=chunk.start_line,
                end_line=chunk.end_line,
                content=chunk.content,
                symbol_name=chunk.symbol_name
            )
            for chunk in chunks
        ]

        logger.info(f"Created {len(chunk_models)} chunks for {request.file_path}")

        return ChunkResponse(
            repo_id=request.repo_id,
            file_path=request.file_path,
            chunks=chunk_models
        )
    except Exception as e:
        logger.error(f"Chunking error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ============================================================================
# Graph Endpoints
# ============================================================================

@app.post("/graph/metrics", response_model=GraphMetricsResponse)
async def compute_graph_metrics(request: GraphMetricsRequest):
    """Compute graph metrics for a repository"""
    logger.info(f"Computing graph metrics for repo: {request.repo_id}")

    try:
        from .graph.builder import get_graph_builder
        import sqlite3
        import os

        # Get database path
        db_path = os.path.expanduser("~/.mcp-code-intelligence/code-intelligence.db")

        if not os.path.exists(db_path):
            raise HTTPException(status_code=404, detail="Database not found")

        # Connect to database
        conn = sqlite3.connect(db_path)

        # Build graph and compute metrics
        builder = get_graph_builder()
        centrality = builder.compute_file_centrality(request.repo_id, conn)

        conn.close()

        logger.info(f"Computed centrality for {len(centrality)} files")

        return GraphMetricsResponse(
            centrality=centrality
        )
    except Exception as e:
        logger.error(f"Graph metrics error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ============================================================================
# Main Entry Point
# ============================================================================

def main():
    """Run the indexer service"""
    uvicorn.run(
        "main:app",
        host="127.0.0.1",
        port=8765,
        log_level="info",
        reload=True  # Enable auto-reload during development
    )


if __name__ == "__main__":
    main()
