"""
FAISS vector store for semantic code search

Manages FAISS indices for efficient nearest neighbor search.
"""

from typing import List, Tuple, Optional, Dict
import numpy as np
import faiss
import json
import os
import logging
from pathlib import Path

logger = logging.getLogger(__name__)


class VectorStore:
    """FAISS-based vector store for code embeddings"""

    def __init__(
        self,
        repo_id: str,
        dimension: int = 384,
        index_type: str = "flat",
        storage_dir: str = "./vector_indices"
    ):
        """
        Initialize vector store

        Args:
            repo_id: Repository identifier
            dimension: Embedding dimension
            index_type: FAISS index type ('flat', 'ivf', 'hnsw')
            storage_dir: Directory to store index files
        """
        self.repo_id = repo_id
        self.dimension = dimension
        self.index_type = index_type
        self.storage_dir = Path(storage_dir)
        self.storage_dir.mkdir(parents=True, exist_ok=True)

        # Index file paths
        self.index_path = self.storage_dir / f"{repo_id}.faiss"
        self.mapping_path = self.storage_dir / f"{repo_id}_mapping.json"

        # Chunk ID to index position mapping
        self.chunk_to_index: Dict[int, int] = {}
        self.index_to_chunk: Dict[int, int] = {}

        # Initialize or load index
        if self.index_path.exists():
            self.load()
        else:
            self.index = self._create_index()
            self.next_index = 0

        logger.info(
            f"VectorStore initialized for {repo_id}: "
            f"{self.index.ntotal} vectors, dimension={dimension}"
        )

    def _create_index(self) -> faiss.Index:
        """Create a new FAISS index"""
        if self.index_type == "flat":
            # L2 distance (Euclidean)
            # For normalized embeddings, L2 distance is equivalent to cosine similarity
            index = faiss.IndexFlatL2(self.dimension)

        elif self.index_type == "ivf":
            # Inverted file index (faster for large datasets)
            nlist = 100  # Number of clusters
            quantizer = faiss.IndexFlatL2(self.dimension)
            index = faiss.IndexIVFFlat(quantizer, self.dimension, nlist)
            # Note: IVF index needs training before use

        elif self.index_type == "hnsw":
            # Hierarchical Navigable Small World (very fast, approximate)
            M = 32  # Number of connections per layer
            index = faiss.IndexHNSWFlat(self.dimension, M)

        else:
            raise ValueError(f"Unknown index type: {self.index_type}")

        logger.info(f"Created new {self.index_type} index with dimension {self.dimension}")
        return index

    def add(self, chunk_id: int, embedding: np.ndarray) -> int:
        """
        Add a single embedding to the index

        Args:
            chunk_id: Chunk ID from database
            embedding: Embedding vector of shape (dimension,)

        Returns:
            Index position
        """
        # Ensure embedding is 2D
        if embedding.ndim == 1:
            embedding = embedding.reshape(1, -1)

        # Add to FAISS index
        position = self.index.ntotal
        self.index.add(embedding.astype(np.float32))

        # Update mappings
        self.chunk_to_index[chunk_id] = position
        self.index_to_chunk[position] = chunk_id

        return position

    def add_batch(self, chunk_ids: List[int], embeddings: np.ndarray) -> List[int]:
        """
        Add multiple embeddings in batch

        Args:
            chunk_ids: List of chunk IDs from database
            embeddings: Array of embeddings of shape (n, dimension)

        Returns:
            List of index positions
        """
        if embeddings.shape[0] != len(chunk_ids):
            raise ValueError("Number of embeddings must match number of chunk IDs")

        start_position = self.index.ntotal
        self.index.add(embeddings.astype(np.float32))

        positions = []
        for i, chunk_id in enumerate(chunk_ids):
            position = start_position + i
            self.chunk_to_index[chunk_id] = position
            self.index_to_chunk[position] = chunk_id
            positions.append(position)

        logger.info(f"Added {len(chunk_ids)} vectors to index (total: {self.index.ntotal})")
        return positions

    def search(
        self, query_embedding: np.ndarray, k: int = 10
    ) -> List[Tuple[int, float]]:
        """
        Search for nearest neighbors

        Args:
            query_embedding: Query embedding vector of shape (dimension,)
            k: Number of nearest neighbors to return

        Returns:
            List of (chunk_id, distance) tuples, sorted by distance
        """
        if self.index.ntotal == 0:
            return []

        # Ensure query is 2D
        if query_embedding.ndim == 1:
            query_embedding = query_embedding.reshape(1, -1)

        # Search FAISS index
        k = min(k, self.index.ntotal)  # Can't return more than we have
        distances, indices = self.index.search(query_embedding.astype(np.float32), k)

        # Convert to chunk IDs
        results = []
        for idx, distance in zip(indices[0], distances[0]):
            if idx != -1 and idx in self.index_to_chunk:  # -1 means no result
                chunk_id = self.index_to_chunk[idx]
                # Convert L2 distance to similarity score (inverse)
                # For normalized vectors: similarity ≈ 1 - (distance^2 / 2)
                similarity = 1.0 - (float(distance) / 2.0)
                results.append((chunk_id, similarity))

        return results

    def remove(self, chunk_id: int) -> bool:
        """
        Remove a chunk from the index

        Note: FAISS doesn't support efficient removal, so this just updates mappings.
        For actual removal, rebuild the index.

        Args:
            chunk_id: Chunk ID to remove

        Returns:
            True if removed, False if not found
        """
        if chunk_id not in self.chunk_to_index:
            return False

        position = self.chunk_to_index[chunk_id]
        del self.chunk_to_index[chunk_id]
        del self.index_to_chunk[position]

        logger.warning(
            f"Chunk {chunk_id} removed from mapping but remains in index. "
            "Consider rebuilding index for full removal."
        )
        return True

    def rebuild(self, chunk_ids: List[int], embeddings: np.ndarray):
        """
        Rebuild the index from scratch

        Useful for removing deleted chunks or changing index type.

        Args:
            chunk_ids: List of chunk IDs
            embeddings: Array of embeddings
        """
        logger.info(f"Rebuilding index with {len(chunk_ids)} vectors...")

        # Create new index
        self.index = self._create_index()
        self.chunk_to_index = {}
        self.index_to_chunk = {}

        # Add all vectors
        self.add_batch(chunk_ids, embeddings)

        logger.info("Index rebuild complete")

    def save(self):
        """Save index and mappings to disk"""
        # Save FAISS index
        faiss.write_index(self.index, str(self.index_path))

        # Save mappings
        mapping_data = {
            "chunk_to_index": self.chunk_to_index,
            "index_to_chunk": {str(k): v for k, v in self.index_to_chunk.items()},
            "repo_id": self.repo_id,
            "dimension": self.dimension,
            "index_type": self.index_type,
            "total_vectors": self.index.ntotal
        }

        with open(self.mapping_path, 'w') as f:
            json.dump(mapping_data, f, indent=2)

        logger.info(
            f"Saved index to {self.index_path} ({self.index.ntotal} vectors)"
        )

    def load(self):
        """Load index and mappings from disk"""
        if not self.index_path.exists():
            raise FileNotFoundError(f"Index file not found: {self.index_path}")

        # Load FAISS index
        self.index = faiss.read_index(str(self.index_path))

        # Load mappings
        with open(self.mapping_path, 'r') as f:
            mapping_data = json.load(f)

        self.chunk_to_index = {
            int(k): v for k, v in mapping_data["chunk_to_index"].items()
        }
        self.index_to_chunk = {
            int(k): v for k, v in mapping_data["index_to_chunk"].items()
        }

        logger.info(
            f"Loaded index from {self.index_path} ({self.index.ntotal} vectors)"
        )

    def get_stats(self) -> Dict:
        """Get index statistics"""
        return {
            "repo_id": self.repo_id,
            "dimension": self.dimension,
            "index_type": self.index_type,
            "total_vectors": self.index.ntotal,
            "mapped_chunks": len(self.chunk_to_index),
            "index_size_mb": os.path.getsize(self.index_path) / (1024 * 1024)
            if self.index_path.exists() else 0
        }


# Global store manager
_vector_stores: Dict[str, VectorStore] = {}


def get_vector_store(
    repo_id: str,
    dimension: int = 384,
    storage_dir: str = "./vector_indices"
) -> VectorStore:
    """
    Get or create vector store for a repository

    Args:
        repo_id: Repository identifier
        dimension: Embedding dimension
        storage_dir: Storage directory

    Returns:
        VectorStore instance
    """
    if repo_id not in _vector_stores:
        _vector_stores[repo_id] = VectorStore(
            repo_id=repo_id,
            dimension=dimension,
            storage_dir=storage_dir
        )

    return _vector_stores[repo_id]


def close_all_stores():
    """Save and close all vector stores"""
    for store in _vector_stores.values():
        store.save()
    _vector_stores.clear()
    logger.info("All vector stores closed")
