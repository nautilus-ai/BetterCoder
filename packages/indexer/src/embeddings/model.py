"""
Local embedding model using sentence-transformers

Uses jinaai/jina-embeddings-v2-base-code (768 dimensions, 8192 token context)
specifically trained on source code for superior code understanding.
"""

from typing import List, Optional
import numpy as np
from sentence_transformers import SentenceTransformer
import logging

logger = logging.getLogger(__name__)


class EmbeddingModel:
    """Local embedding model for code and text"""

    def __init__(
        self,
        model_name: str = "jinaai/jina-embeddings-v2-base-code",
        device: Optional[str] = None,
        batch_size: int = 32
    ):
        """
        Initialize embedding model

        Args:
            model_name: HuggingFace model name (default: all-MiniLM-L6-v2)
            device: Device to use ('cuda', 'cpu', or None for auto)
            batch_size: Batch size for encoding
        """
        self.model_name = model_name
        self.batch_size = batch_size

        logger.info(f"Loading embedding model: {model_name}")
        self.model = SentenceTransformer(model_name, device=device, trust_remote_code=True)
        self.dimension = self.model.get_sentence_embedding_dimension()

        logger.info(f"Model loaded. Dimension: {self.dimension}, Device: {self.model.device}")

    def embed(self, texts: List[str]) -> np.ndarray:
        """
        Generate embeddings for a list of texts

        Args:
            texts: List of text strings to embed

        Returns:
            NumPy array of shape (len(texts), dimension)
        """
        if not texts:
            return np.array([])

        # Encode with batching
        embeddings = self.model.encode(
            texts,
            batch_size=self.batch_size,
            show_progress_bar=len(texts) > 100,
            convert_to_numpy=True,
            normalize_embeddings=True  # L2 normalization for cosine similarity
        )

        return embeddings

    def embed_single(self, text: str) -> np.ndarray:
        """
        Generate embedding for a single text

        Args:
            text: Text string to embed

        Returns:
            NumPy array of shape (dimension,)
        """
        embedding = self.model.encode(
            text,
            convert_to_numpy=True,
            normalize_embeddings=True
        )
        return embedding

    def similarity(self, embedding1: np.ndarray, embedding2: np.ndarray) -> float:
        """
        Compute cosine similarity between two embeddings

        Args:
            embedding1: First embedding vector
            embedding2: Second embedding vector

        Returns:
            Cosine similarity score (0-1)
        """
        # Embeddings are already normalized, so dot product = cosine similarity
        return float(np.dot(embedding1, embedding2))

    def batch_similarities(
        self, query_embedding: np.ndarray, embeddings: np.ndarray
    ) -> np.ndarray:
        """
        Compute similarities between a query and multiple embeddings

        Args:
            query_embedding: Query embedding of shape (dimension,)
            embeddings: Array of embeddings of shape (n, dimension)

        Returns:
            Array of similarity scores of shape (n,)
        """
        # Matrix multiplication for batched dot product
        return np.dot(embeddings, query_embedding)

    def warm_up(self):
        """Warm up the model with a dummy inference"""
        logger.info("Warming up embedding model...")
        dummy_text = "This is a test sentence for model warm-up."
        self.embed_single(dummy_text)
        logger.info("Model warm-up complete")


# Global model instance (singleton pattern)
_global_model: Optional[EmbeddingModel] = None


def get_embedding_model(
    model_name: str = "jinaai/jina-embeddings-v2-base-code",
    device: Optional[str] = None
) -> EmbeddingModel:
    """
    Get or create global embedding model instance

    Args:
        model_name: HuggingFace model name
        device: Device to use

    Returns:
        EmbeddingModel instance
    """
    global _global_model

    if _global_model is None:
        _global_model = EmbeddingModel(model_name=model_name, device=device)
        _global_model.warm_up()

    return _global_model


def embed_code_chunks(chunks: List[str]) -> np.ndarray:
    """
    Convenience function to embed code chunks

    Args:
        chunks: List of code chunk strings

    Returns:
        NumPy array of embeddings
    """
    model = get_embedding_model()
    return model.embed(chunks)


def embed_query(query: str) -> np.ndarray:
    """
    Convenience function to embed a search query

    Args:
        query: Search query string

    Returns:
        Query embedding vector
    """
    model = get_embedding_model()
    return model.embed_single(query)
