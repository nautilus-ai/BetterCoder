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
    logger.info("Starting BetterCoder Indexer Service...")

    # Load embedding model
    global embedding_model
    from .embeddings.model import get_embedding_model

    try:
        embedding_model = get_embedding_model()
        logger.info(f"Embedding model loaded: {embedding_model.model_name}, {embedding_model.dimension}D")
    except Exception as e:
        logger.error(f"Failed to load embedding model: {e}")
        logger.warning("Service will start but embeddings will not be available")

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


class VectorSearchRequest(BaseModel):
    repo_id: str
    query: str
    limit: int = 10


class VectorSearchResult(BaseModel):
    id: int
    score: float


class VectorSearchResponse(BaseModel):
    repo_id: str
    query: str
    results: List[VectorSearchResult]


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


class StoreEmbeddingsRequest(BaseModel):
    repo_id: str
    chunk_ids: List[int]
    embeddings: List[List[float]]


class StoreEmbeddingsResponse(BaseModel):
    repo_id: str
    chunks_stored: int
    total_vectors: int
    message: str


# ============================================================================
# Health Check
# ============================================================================

@app.get("/health", response_model=HealthResponse)
async def health_check():
    """Health check endpoint"""
    # Check actual service status
    embedding_status = "ready" if embedding_model else "not_loaded"

    return HealthResponse(
        status="healthy" if embedding_model else "degraded",
        version="0.2.0",
        services={
            "parser": "ready",
            "embeddings": embedding_status,
            "vector_store": "ready"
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
        # Parse with tree-sitter
        language = request.language.lower()

        if language == 'java':
            from .parser.java import JavaParser
            parser = JavaParser()
            symbols, imports = parser.parse(request.content)
        elif language in ['python', 'py']:
            from .parser.python import PythonParser
            parser = PythonParser()
            symbols, imports = parser.parse(request.content)
        elif language in ['javascript', 'js', 'typescript', 'ts', 'tsx', 'jsx', 'html', 'css']:
            symbols, imports = [], []
        else:
            logger.warning(f"Unsupported language: {request.language}")
            return ParseResponse(
                repo_id=request.repo_id,
                file_path=request.file_path,
                language=request.language,
                symbols=[],
                imports=[]
            )

        # Convert to response format
        symbol_models = [
            Symbol(
                name=sym.name,
                qualified_name=sym.qualified_name,
                kind=sym.kind,
                start_line=sym.start_line,
                end_line=sym.end_line,
                start_col=sym.start_col,
                end_col=sym.end_col,
                signature=sym.signature,
                doc_comment=sym.doc_comment
            )
            for sym in symbols
        ]

        logger.info(f"Parsed {len(symbol_models)} symbols, {len(imports)} imports from {request.file_path}")

        return ParseResponse(
            repo_id=request.repo_id,
            file_path=request.file_path,
            language=request.language,
            symbols=symbol_models,
            imports=imports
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
        # Check if embedding model is loaded
        if not embedding_model:
            raise HTTPException(status_code=503, detail="Embedding model not loaded")

        # Generate actual embeddings
        embeddings_array = embedding_model.embed(request.texts)

        # Convert numpy array to list of lists
        embeddings = embeddings_array.tolist()

        return EmbedResponse(
            embeddings=embeddings,
            dimension=embedding_model.dimension
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Embedding error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/store_embeddings", response_model=StoreEmbeddingsResponse)
async def store_embeddings(request: StoreEmbeddingsRequest):
    """
    Store embeddings in FAISS vector index

    This endpoint receives chunk IDs and their embeddings (already persisted to SQLite),
    adds them to the FAISS vector index, and saves the index to disk.
    """
    logger.info(f"Storing {len(request.chunk_ids)} embeddings for repo {request.repo_id}")

    try:
        # Check if embedding model is loaded (to get dimension)
        if not embedding_model:
            raise HTTPException(status_code=503, detail="Embedding model not loaded")

        # Validate inputs
        if len(request.chunk_ids) != len(request.embeddings):
            raise HTTPException(
                status_code=400,
                detail=f"Mismatch: {len(request.chunk_ids)} chunk IDs but {len(request.embeddings)} embeddings"
            )

        if not request.chunk_ids:
            raise HTTPException(status_code=400, detail="No embeddings to store")

        # Convert embeddings to numpy array
        import numpy as np
        embeddings_array = np.array(request.embeddings, dtype=np.float32)

        # Validate embedding dimension
        if embeddings_array.shape[1] != embedding_model.dimension:
            raise HTTPException(
                status_code=400,
                detail=f"Embedding dimension mismatch: expected {embedding_model.dimension}, got {embeddings_array.shape[1]}"
            )

        # Get or create vector store with correct dimension
        from .vector.store import get_vector_store
        vector_store = get_vector_store(
            repo_id=request.repo_id,
            dimension=embedding_model.dimension,
            storage_dir=os.path.expanduser("~/.bettercoder/vector_indices")
        )

        # Add embeddings to FAISS index
        positions = vector_store.add_batch(request.chunk_ids, embeddings_array)

        # Save index to disk
        vector_store.save()

        logger.info(
            f"Stored {len(request.chunk_ids)} embeddings for repo {request.repo_id}. "
            f"Total vectors in index: {vector_store.index.ntotal}"
        )

        return StoreEmbeddingsResponse(
            repo_id=request.repo_id,
            chunks_stored=len(request.chunk_ids),
            total_vectors=vector_store.index.ntotal,
            message=f"Successfully stored {len(request.chunk_ids)} embeddings"
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Store embeddings error: {e}")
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
        vector_store = get_vector_store(
            repo_id=request.repo_id,
            dimension=embedding_model.dimension,
            storage_dir=os.path.expanduser("~/.bettercoder/vector_indices")
        )
        initial_results = vector_store.search(query_embedding, k=request.limit * 3)

        if not initial_results:
            return SearchResponse(
                repo_id=request.repo_id,
                query=request.query,
                results=[]
            )

        # 3. Graph-aware reranking
        db_path = os.path.expanduser("~/.bettercoder/bettercoder.db")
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


@app.post("/vector_search", response_model=VectorSearchResponse)
async def vector_search(request: VectorSearchRequest):
    """
    Pure vector similarity search without database joins

    Returns IDs and scores from FAISS index only.
    Useful for searching memories or other non-code entities.
    """
    logger.info(f"Vector search in {request.repo_id}: {request.query}")

    try:
        from .embeddings.model import get_embedding_model
        from .vector.store import get_vector_store

        # Check if embedding model is loaded
        if not embedding_model:
            raise HTTPException(status_code=503, detail="Embedding model not loaded")

        # 1. Embed query
        model = get_embedding_model()
        query_embedding = model.embed_single(request.query)

        # 2. Search FAISS index
        vector_store = get_vector_store(
            repo_id=request.repo_id,
            dimension=embedding_model.dimension,
            storage_dir=os.path.expanduser("~/.bettercoder/vector_indices")
        )
        results = vector_store.search(query_embedding, k=request.limit)

        if not results:
            return VectorSearchResponse(
                repo_id=request.repo_id,
                query=request.query,
                results=[]
            )

        # 3. Format results (id, score pairs)
        formatted_results = [
            VectorSearchResult(id=item_id, score=score)
            for item_id, score in results
        ]

        logger.info(f"Found {len(formatted_results)} results for vector search: {request.query}")

        return VectorSearchResponse(
            repo_id=request.repo_id,
            query=request.query,
            results=formatted_results
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Vector search error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ============================================================================
# Indexing Endpoints
# ============================================================================

@app.post("/index", response_model=IndexResponse)
async def index_file(request: IndexRequest):
    """Index a file (parse + chunk + embed)"""
    logger.info(f"Indexing {request.language} file: {request.file_path}")

    try:
        # Check if embedding model is loaded
        if not embedding_model:
            raise HTTPException(status_code=503, detail="Embedding model not loaded")

        # 1. Parse file -> extract symbols
        parse_response = await parse_code(ParseRequest(
            repo_id=request.repo_id,
            file_path=request.file_path,
            content=request.content,
            language=request.language
        ))
        symbols_count = len(parse_response.symbols)

        # 2. Chunk file -> create code chunks
        chunk_response = await chunk_file(ChunkRequest(
            repo_id=request.repo_id,
            file_path=request.file_path,
            content=request.content,
            language=request.language
        ))
        chunks_count = len(chunk_response.chunks)

        # 3. Embed chunks -> store in FAISS
        if chunks_count > 0:
            from .vector.store import get_vector_store

            # Extract chunk content
            chunk_texts = [chunk.content for chunk in chunk_response.chunks]

            # Generate embeddings
            embeddings_array = embedding_model.embed(chunk_texts)

            # Get or create vector store for this repo
            vector_store = get_vector_store(request.repo_id)

            # Embeddings generated successfully
            # Note: The caller (Node.js server) is responsible for:
            # 1. Persisting chunks to SQLite database
            # 2. Calling /store_embeddings to add to FAISS index
            # This endpoint only generates and returns the data.
            logger.info(f"Generated {len(embeddings_array)} embeddings for {request.file_path}")

        logger.info(
            f"Indexed {request.file_path}: {symbols_count} symbols, {chunks_count} chunks"
        )

        return IndexResponse(
            repo_id=request.repo_id,
            file_path=request.file_path,
            symbols_count=symbols_count,
            chunks_count=chunks_count,
            message=f"Successfully indexed: {symbols_count} symbols, {chunks_count} chunks"
        )
    except HTTPException:
        raise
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
        db_path = os.path.expanduser("~/.bettercoder/bettercoder.db")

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


class BuildReferencesRequest(BaseModel):
    repo_id: str
    file_id: int
    file_path: str
    content: str
    language: str


class BuildReferencesResponse(BaseModel):
    edges_created: int


@app.post("/graph/build_references", response_model=BuildReferencesResponse)
async def build_references(request: BuildReferencesRequest):
    """Build reference edges for a file"""
    logger.info(f"Building references for {request.file_path} ({request.language})")

    try:
        from .graph.builder import get_graph_builder
        import sqlite3
        import os

        # Get database path
        db_path = os.path.expanduser("~/.bettercoder/bettercoder.db")

        if not os.path.exists(db_path):
            raise HTTPException(status_code=404, detail="Database not found")

        # Connect to database
        conn = sqlite3.connect(db_path) # Not strictly needed if builder handles it, but good for validation
        conn.close()

        # Build references
        builder = get_graph_builder()
        edges = builder.build_reference_edges(
            request.repo_id,
            request.content,
            request.file_id,
            request.language
        )

        inserted_count = 0
        if edges:
            inserted_count = builder.insert_edges(edges)

        logger.info(f"Created {inserted_count} reference edges for {request.file_path}")

        return BuildReferencesResponse(
            edges_created=inserted_count
        )
    except Exception as e:
        logger.error(f"Build references error: {e}")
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
