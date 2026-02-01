"""
Graph-aware reranking for semantic search results

Boosts results that are graph-adjacent to top results.
"""

from typing import List, Set, Tuple, Dict
import sqlite3
import logging

logger = logging.getLogger(__name__)


class GraphReranker:
    """Reranks search results using graph proximity"""

    def __init__(self, db_path: str):
        """
        Initialize reranker

        Args:
            db_path: Path to SQLite database
        """
        self.db_path = db_path

    def rerank(
        self,
        results: List[Tuple[int, float]],
        repo_id: str,
        boost_factor: float = 1.5,
        top_k_for_graph: int = 3
    ) -> List[Tuple[int, float]]:
        """
        Rerank results using graph proximity

        Strategy:
        1. Take top K results as "anchor" results
        2. Find files that are graph-adjacent to anchors (via imports/references)
        3. Boost scores of results from those adjacent files

        Args:
            results: List of (chunk_id, score) tuples from vector search
            repo_id: Repository identifier
            boost_factor: Multiplier for boosting adjacent results (default: 1.5)
            top_k_for_graph: Number of top results to use as anchors (default: 3)

        Returns:
            Reranked list of (chunk_id, score) tuples
        """
        if not results or len(results) <= top_k_for_graph:
            return results

        try:
            # Get file IDs for top K results
            anchor_file_ids = self._get_file_ids_for_chunks(
                [chunk_id for chunk_id, _ in results[:top_k_for_graph]]
            )

            if not anchor_file_ids:
                return results

            # Find graph-adjacent files
            adjacent_file_ids = self._get_adjacent_files(repo_id, anchor_file_ids)

            if not adjacent_file_ids:
                return results

            # Boost results from adjacent files
            reranked = []
            for chunk_id, score in results:
                file_id = self._get_file_id_for_chunk(chunk_id)

                if file_id in adjacent_file_ids and file_id not in anchor_file_ids:
                    # Boost score for graph-adjacent results
                    boosted_score = score * boost_factor
                    reranked.append((chunk_id, boosted_score))
                    logger.debug(
                        f"Boosted chunk {chunk_id} (file {file_id}) "
                        f"from {score:.3f} to {boosted_score:.3f}"
                    )
                else:
                    reranked.append((chunk_id, score))

            # Re-sort by score
            reranked.sort(key=lambda x: x[1], reverse=True)

            logger.info(
                f"Reranked {len(results)} results. "
                f"Anchors: {len(anchor_file_ids)}, Adjacent: {len(adjacent_file_ids)}"
            )

            return reranked

        except Exception as e:
            logger.error(f"Reranking failed: {e}. Returning original results.")
            return results

    def _get_file_ids_for_chunks(self, chunk_ids: List[int]) -> Set[int]:
        """Get file IDs for a list of chunks"""
        if not chunk_ids:
            return set()

        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()

        try:
            placeholders = ','.join('?' * len(chunk_ids))
            cursor.execute(f"""
                SELECT DISTINCT file_id
                FROM chunks
                WHERE chunk_id IN ({placeholders})
            """, chunk_ids)

            file_ids = {row[0] for row in cursor.fetchall()}
            return file_ids

        finally:
            conn.close()

    def _get_file_id_for_chunk(self, chunk_id: int) -> int:
        """Get file ID for a single chunk"""
        file_ids = self._get_file_ids_for_chunks([chunk_id])
        return list(file_ids)[0] if file_ids else -1

    def _get_adjacent_files(self, repo_id: str, file_ids: Set[int]) -> Set[int]:
        """
        Get files adjacent to given files in the graph

        Finds files connected via:
        - Imports (file A imports file B)
        - References (symbol in file A references symbol in file B)
        - Inheritance (class in file A extends class in file B)

        Args:
            repo_id: Repository identifier
            file_ids: Set of anchor file IDs

        Returns:
            Set of adjacent file IDs
        """
        if not file_ids:
            return set()

        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()

        adjacent = set()

        try:
            file_ids_list = list(file_ids)
            placeholders = ','.join('?' * len(file_ids_list))

            # Find outgoing edges (files that anchors import/reference)
            cursor.execute(f"""
                SELECT DISTINCT to_file_id
                FROM edges
                WHERE repo_id = ?
                  AND from_file_id IN ({placeholders})
                  AND to_file_id IS NOT NULL
                  AND edge_type IN ('import', 'reference', 'extends')
            """, [repo_id] + file_ids_list)

            for row in cursor.fetchall():
                adjacent.add(row[0])

            # Find incoming edges (files that import/reference anchors)
            cursor.execute(f"""
                SELECT DISTINCT from_file_id
                FROM edges
                WHERE repo_id = ?
                  AND to_file_id IN ({placeholders})
                  AND from_file_id IS NOT NULL
                  AND edge_type IN ('import', 'reference', 'extends')
            """, [repo_id] + file_ids_list)

            for row in cursor.fetchall():
                adjacent.add(row[0])

            # Remove anchor files themselves
            adjacent -= file_ids

            logger.debug(
                f"Found {len(adjacent)} adjacent files for {len(file_ids)} anchors"
            )

            return adjacent

        finally:
            conn.close()


def rerank_with_graph(
    results: List[Tuple[int, float]],
    repo_id: str,
    db_path: str,
    boost_factor: float = 1.5
) -> List[Tuple[int, float]]:
    """
    Convenience function to rerank results

    Args:
        results: List of (chunk_id, score) tuples
        repo_id: Repository identifier
        db_path: Path to SQLite database
        boost_factor: Score multiplier for adjacent results

    Returns:
        Reranked results
    """
    reranker = GraphReranker(db_path)
    return reranker.rerank(results, repo_id, boost_factor=boost_factor)
