"""
Symbol graph builder - creates edges between symbols and files
"""

from typing import List, Dict, Set, Tuple, Optional
from dataclasses import dataclass
import sqlite3


@dataclass
class Edge:
    """Represents a relationship between symbols or files"""
    repo_id: str
    from_symbol_id: Optional[int] = None
    to_symbol_id: Optional[int] = None
    from_file_id: Optional[int] = None
    to_file_id: Optional[int] = None
    edge_type: str = ""  # import, reference, call, extends, implements
    line_number: Optional[int] = None
    metadata: Optional[str] = None  # JSON


class GraphBuilder:
    """Builds symbol dependency graph from parsed code"""

    def __init__(self, db_path: str):
        self.db_path = db_path

    def build_import_edges(self, repo_id: str, file_id: int, imports: List[Dict]) -> List[Edge]:
        """
        Build edges from import statements

        Args:
            repo_id: Repository identifier
            file_id: ID of the file doing the importing
            imports: List of import dictionaries with keys: imported_name, import_path, line_number

        Returns:
            List of edges representing imports
        """
        edges = []
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()

        try:
            for imp in imports:
                imported_name = imp.get("imported_name")
                import_path = imp.get("import_path")
                line_number = imp.get("line_number")

                # Try to find the imported symbol in the same repo
                # First try by qualified name
                cursor.execute("""
                    SELECT s.symbol_id, s.file_id
                    FROM symbols s
                    WHERE s.repo_id = ? AND (
                        s.qualified_name LIKE ? OR
                        s.name = ?
                    )
                    LIMIT 1
                """, (repo_id, f"%{imported_name}", imported_name))

                result = cursor.fetchone()

                if result:
                    to_symbol_id, to_file_id = result

                    # Symbol-level import edge
                    edges.append(Edge(
                        repo_id=repo_id,
                        from_file_id=file_id,
                        to_file_id=to_file_id,
                        from_symbol_id=None,
                        to_symbol_id=to_symbol_id,
                        edge_type="import",
                        line_number=line_number,
                        metadata=f'{{"import_path": "{import_path}"}}'
                    ))
                else:
                    # External import (not in this repo)
                    # Create file-level import edge without target
                    edges.append(Edge(
                        repo_id=repo_id,
                        from_file_id=file_id,
                        to_file_id=None,
                        from_symbol_id=None,
                        to_symbol_id=None,
                        edge_type="import",
                        line_number=line_number,
                        metadata=f'{{"import_path": "{import_path}", "external": true}}'
                    ))

        finally:
            conn.close()

        return edges

    def build_reference_edges(self, repo_id: str, file_content: str, file_id: int, language: str) -> List[Edge]:
        """
        Build reference edges by finding identifier usages in code using Tree-sitter

        Args:
            repo_id: Repository identifier
            file_content: Source code content
            file_id: ID of the file
            language: Programming language (python, java)

        Returns:
            List of edges representing symbol references
        """
        edges = []
        
        try:
            from ..parser.tree_sitter import get_parser
            parser = get_parser(language)
        except (ValueError, ImportError):
            # Unsupported language or parser error
            return []

        # Find all identifier references using AST
        try:
            references = parser.find_references(file_content)
        except Exception as e:
            # Fallback or log error
            print(f"Error parsing references: {e}")
            return []
            
        if not references:
            return []

        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()

        try:
            # Batch lookup of all referenced names
            # We want to find symbols defined in the repo that match the referenced names
            placeholders = ','.join(['?'] * len(set(references)))
            query = f"""
                SELECT symbol_id, name, qualified_name, kind, file_id
                FROM symbols
                WHERE repo_id = ? AND name IN ({placeholders})
            """
            
            # Prepare args: repo_id + unique references
            unique_refs = list(set(references))
            args = [repo_id] + unique_refs
            
            cursor.execute(query, args)
            potential_matches = cursor.fetchall()

            # Create edges for matches
            # Note: This can still produce false positives (e.g. references 'User' -> matches class 'User' AND function 'User' if it exists)
            # A more advanced version would check imports to resolve ambiguity.
            for symbol_id, name, qualified_name, kind, symbol_file_id in potential_matches:
                if symbol_file_id == file_id:
                     continue # Skip self-references (optional, usually we want cross-file refs)

                edges.append(Edge(
                    repo_id=repo_id,
                    from_file_id=file_id,
                    to_file_id=symbol_file_id,
                    from_symbol_id=None,  # We don't know the specific source symbol context easily without more complex AST analysis
                    to_symbol_id=symbol_id,
                    edge_type="reference",
                    line_number=0, # fast lookup doesn't give line number of *usage* easily, would need to map back
                    metadata=None
                ))

        finally:
            conn.close()

        return edges

    def build_inheritance_edges(self, repo_id: str, class_symbol_id: int, base_classes: List[str]) -> List[Edge]:
        """
        Build inheritance edges for classes

        Args:
            repo_id: Repository identifier
            class_symbol_id: ID of the class that extends/implements
            base_classes: List of base class names

        Returns:
            List of edges representing inheritance
        """
        edges = []
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()

        try:
            # Get file_id for the class
            cursor.execute("""
                SELECT file_id FROM symbols WHERE symbol_id = ?
            """, (class_symbol_id,))
            result = cursor.fetchone()
            if not result:
                return edges

            from_file_id = result[0]

            for base_class in base_classes:
                # Find the base class symbol
                cursor.execute("""
                    SELECT symbol_id, file_id
                    FROM symbols
                    WHERE repo_id = ? AND name = ? AND kind IN ('class', 'interface')
                    LIMIT 1
                """, (repo_id, base_class))

                result = cursor.fetchone()
                if result:
                    to_symbol_id, to_file_id = result

                    edges.append(Edge(
                        repo_id=repo_id,
                        from_symbol_id=class_symbol_id,
                        to_symbol_id=to_symbol_id,
                        from_file_id=from_file_id,
                        to_file_id=to_file_id,
                        edge_type="extends",
                        line_number=None,
                        metadata=None
                    ))

        finally:
            conn.close()

        return edges

    def insert_edges(self, edges: List[Edge]) -> int:
        """
        Insert edges into the database

        Args:
            edges: List of edges to insert

        Returns:
            Number of edges inserted
        """
        if not edges:
            return 0

        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()

        try:
            for edge in edges:
                cursor.execute("""
                    INSERT INTO edges (
                        repo_id, from_symbol_id, to_symbol_id, from_file_id, to_file_id,
                        edge_type, line_number, metadata
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    edge.repo_id,
                    edge.from_symbol_id,
                    edge.to_symbol_id,
                    edge.from_file_id,
                    edge.to_file_id,
                    edge.edge_type,
                    edge.line_number,
                    edge.metadata
                ))

            conn.commit()
            return len(edges)

        finally:
            conn.close()

    def compute_file_centrality(self, repo_id: str, commit_hash: str) -> Dict[int, float]:
        """
        Compute centrality score for files based on graph connectivity

        Uses a simple degree centrality (number of connections)

        Args:
            repo_id: Repository identifier
            commit_hash: Commit hash

        Returns:
            Dictionary mapping file_id to centrality score
        """
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()

        try:
            # Count edges for each file
            cursor.execute("""
                SELECT file_id, COUNT(*) as edge_count
                FROM (
                    SELECT from_file_id as file_id FROM edges WHERE repo_id = ?
                    UNION ALL
                    SELECT to_file_id as file_id FROM edges WHERE repo_id = ? AND to_file_id IS NOT NULL
                ) edges_union
                GROUP BY file_id
                ORDER BY edge_count DESC
            """, (repo_id, repo_id))

            results = cursor.fetchall()

            # Normalize scores (max = 1.0)
            if not results:
                return {}

            max_count = results[0][1] if results else 1
            centrality = {file_id: count / max_count for file_id, count in results}

            # Store in graph_metrics table
            for file_id, score in centrality.items():
                cursor.execute("""
                    INSERT OR REPLACE INTO graph_metrics (
                        repo_id, commit_hash, entity_type, entity_id, metric_type, metric_value
                    ) VALUES (?, ?, 'file', ?, 'centrality', ?)
                """, (repo_id, commit_hash, str(file_id), score))

            conn.commit()
            return centrality

        finally:
            conn.close()

    def get_related_files(self, repo_id: str, file_id: int, depth: int = 1) -> List[Tuple[int, str, int]]:
        """
        Get files related to a given file via graph traversal

        Args:
            repo_id: Repository identifier
            file_id: Starting file ID
            depth: Traversal depth

        Returns:
            List of tuples (file_id, relation_type, distance)
        """
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()

        visited: Set[int] = set()
        current_level = {file_id}
        related: List[Tuple[int, str, int]] = []

        try:
            for current_depth in range(1, depth + 1):
                next_level: Set[int] = set()

                for fid in current_level:
                    if fid in visited:
                        continue
                    visited.add(fid)

                    # Find all files connected to this file
                    cursor.execute("""
                        SELECT to_file_id, edge_type
                        FROM edges
                        WHERE repo_id = ? AND from_file_id = ? AND to_file_id IS NOT NULL
                        UNION
                        SELECT from_file_id, edge_type
                        FROM edges
                        WHERE repo_id = ? AND to_file_id = ? AND from_file_id IS NOT NULL
                    """, (repo_id, fid, repo_id, fid))

                    for connected_file, edge_type in cursor.fetchall():
                        if connected_file not in visited and connected_file != file_id:
                            related.append((connected_file, edge_type, current_depth))
                            next_level.add(connected_file)

                current_level = next_level

            return related

        finally:
            conn.close()
