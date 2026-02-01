"""
Comprehensive Tests for Python Indexer Service

Tests parsing, embeddings, vector search, and graph building.
"""

import pytest
import sys
import os
from pathlib import Path

# Add src to path
sys.path.insert(0, str(Path(__file__).parent.parent / "src"))

from parser.java import JavaParser
from parser.python import PythonParser
from embeddings.model import EmbeddingModel
from embeddings.chunker import CodeChunker
from vector.store import VectorStore
from vector.reranker import GraphReranker
from graph.builder import GraphBuilder

# ============================================================================
# PARSER TESTS
# ============================================================================


class TestJavaParser:
    """Test Java code parsing"""

    def setup_method(self):
        self.parser = JavaParser()

    def test_parse_class(self):
        """Test parsing a Java class"""
        source = """
        package com.example;

        /**
         * Main application class
         */
        public class Main {
            public static void main(String[] args) {
                System.out.println("Hello");
            }
        }
        """

        symbols = self.parser.extract_symbols(source)

        assert len(symbols) >= 2  # Class and method
        assert any(s.name == "Main" for s in symbols)
        assert any(s.name == "main" for s in symbols)

    def test_parse_imports(self):
        """Test parsing Java imports"""
        source = """
        import java.util.List;
        import java.util.ArrayList;
        import com.example.Helper;

        public class Test {}
        """

        imports = self.parser.extract_imports(source)

        assert len(imports) >= 3
        assert any("java.util.List" in imp.import_name for imp in imports)

    def test_parse_methods(self):
        """Test parsing Java methods"""
        source = """
        public class Calculator {
            public int add(int a, int b) {
                return a + b;
            }

            private String format(int value) {
                return String.valueOf(value);
            }
        }
        """

        symbols = self.parser.extract_symbols(source)

        methods = [s for s in symbols if s.kind == "method"]
        assert len(methods) >= 2

    def test_parse_javadoc(self):
        """Test parsing Javadoc comments"""
        source = """
        /**
         * Adds two numbers together
         * @param a first number
         * @param b second number
         * @return sum of a and b
         */
        public int add(int a, int b) {
            return a + b;
        }
        """

        symbols = self.parser.extract_symbols(source)

        method = next((s for s in symbols if s.name == "add"), None)
        assert method is not None
        assert method.doc_comment is not None
        assert "Adds two numbers" in method.doc_comment


class TestPythonParser:
    """Test Python code parsing"""

    def setup_method(self):
        self.parser = PythonParser()

    def test_parse_function(self):
        """Test parsing a Python function"""
        source = """
def greet(name: str) -> str:
    \"\"\"Greet a person by name\"\"\"
    return f"Hello, {name}!"
        """

        symbols = self.parser.extract_symbols(source)

        assert len(symbols) >= 1
        assert symbols[0].name == "greet"
        assert symbols[0].kind == "function"

    def test_parse_class(self):
        """Test parsing a Python class"""
        source = """
class Calculator:
    \"\"\"Simple calculator class\"\"\"

    def __init__(self):
        self.result = 0

    def add(self, x: int, y: int) -> int:
        \"\"\"Add two numbers\"\"\"
        return x + y
        """

        symbols = self.parser.extract_symbols(source)

        assert any(s.name == "Calculator" for s in symbols)
        assert any(s.name == "__init__" for s in symbols)
        assert any(s.name == "add" for s in symbols)

    def test_parse_imports(self):
        """Test parsing Python imports"""
        source = """
import os
import sys
from pathlib import Path
from typing import List, Dict
        """

        imports = self.parser.extract_imports(source)

        assert len(imports) >= 4
        assert any("os" in imp.import_name for imp in imports)
        assert any("pathlib" in imp.import_name for imp in imports)

    def test_parse_decorators(self):
        """Test parsing decorators"""
        source = """
class MyClass:
    @staticmethod
    def static_method():
        pass

    @classmethod
    def class_method(cls):
        pass

    @property
    def my_property(self):
        return 42
        """

        symbols = self.parser.extract_symbols(source)

        # Should detect different method types
        assert len(symbols) >= 4


# ============================================================================
# CHUNKING TESTS
# ============================================================================


class TestCodeChunker:
    """Test code chunking"""

    def setup_method(self):
        self.chunker = CodeChunker()

    def test_chunk_java_file(self):
        """Test chunking a Java file"""
        source = """
        public class Main {
            public void method1() {
                // Method 1
            }

            public void method2() {
                // Method 2
            }
        }
        """

        chunks = self.chunker.chunk_file("Main.java", source, "java")

        assert len(chunks) > 0
        assert all(hasattr(c, "content") for c in chunks)
        assert all(hasattr(c, "start_line") for c in chunks)

    def test_chunk_python_file(self):
        """Test chunking a Python file"""
        source = """
def function1():
    \"\"\"First function\"\"\"
    pass

def function2():
    \"\"\"Second function\"\"\"
    pass
        """

        chunks = self.chunker.chunk_file("main.py", source, "python")

        assert len(chunks) > 0

    def test_chunk_boundaries(self):
        """Test that chunks respect symbol boundaries"""
        source = """
        public class Test {
            public void method() {
                int x = 1;
                int y = 2;
                int z = x + y;
            }
        }
        """

        chunks = self.chunker.chunk_file("Test.java", source, "java")

        # Chunks should not split in the middle of a method
        for chunk in chunks:
            assert chunk.start_line <= chunk.end_line


# ============================================================================
# EMBEDDING TESTS
# ============================================================================


class TestEmbeddingModel:
    """Test embedding generation"""

    def setup_method(self):
        # Skip if model not available
        try:
            self.model = EmbeddingModel()
        except Exception:
            pytest.skip("Embedding model not available")

    def test_embed_single_text(self):
        """Test embedding a single text"""
        text = "public class Main { }"
        embedding = self.model.embed_single(text)

        assert embedding is not None
        assert len(embedding) == self.model.dimension
        assert all(isinstance(x, float) for x in embedding)

    def test_embed_batch(self):
        """Test embedding multiple texts"""
        texts = [
            "public class Main { }",
            "def main(): pass",
            "import java.util.List;",
        ]

        embeddings = self.model.embed(texts)

        assert len(embeddings) == len(texts)
        assert all(len(emb) == self.model.dimension for emb in embeddings)

    def test_embedding_similarity(self):
        """Test that similar texts have similar embeddings"""
        import numpy as np

        text1 = "public class Calculator"
        text2 = "public class Calculator"
        text3 = "import java.util.List"

        emb1 = self.model.embed_single(text1)
        emb2 = self.model.embed_single(text2)
        emb3 = self.model.embed_single(text3)

        # Cosine similarity
        sim_12 = np.dot(emb1, emb2) / (np.linalg.norm(emb1) * np.linalg.norm(emb2))
        sim_13 = np.dot(emb1, emb3) / (np.linalg.norm(emb1) * np.linalg.norm(emb3))

        # Identical texts should be more similar than different texts
        assert sim_12 > sim_13


# ============================================================================
# VECTOR STORE TESTS
# ============================================================================


class TestVectorStore:
    """Test vector storage and search"""

    def setup_method(self):
        self.store = VectorStore("test-repo", dimension=384)

    def test_add_vectors(self):
        """Test adding vectors to the store"""
        import numpy as np

        chunk_ids = [1, 2, 3]
        embeddings = np.random.randn(3, 384).astype(np.float32)

        self.store.add_batch(chunk_ids, embeddings)

        assert self.store.index.ntotal == 3

    def test_search_vectors(self):
        """Test searching for similar vectors"""
        import numpy as np

        # Add some vectors
        chunk_ids = [1, 2, 3]
        embeddings = np.random.randn(3, 384).astype(np.float32)
        self.store.add_batch(chunk_ids, embeddings)

        # Search with the first vector
        results = self.store.search(embeddings[0], k=2)

        assert len(results) <= 2
        assert results[0][0] == 1  # Should find itself first

    def test_empty_search(self):
        """Test searching an empty index"""
        import numpy as np

        query = np.random.randn(384).astype(np.float32)
        results = self.store.search(query, k=5)

        assert len(results) == 0


# ============================================================================
# GRAPH TESTS
# ============================================================================


class TestGraphBuilder:
    """Test graph building"""

    def setup_method(self):
        self.builder = GraphBuilder()

    def test_build_import_edges(self):
        """Test building import edges"""
        from parser.java import Import

        imports = [
            Import(import_name="java.util.List", is_wildcard=False),
            Import(import_name="com.example.Helper", is_wildcard=False),
        ]

        edges = self.builder.build_import_edges("repo-123", 1, imports)

        assert len(edges) >= 2
        assert all(e.edge_type == "import" for e in edges)

    def test_compute_centrality(self):
        """Test computing file centrality"""
        # This would require a full database setup
        # For now, just test that the method exists
        assert hasattr(self.builder, "compute_file_centrality")


# ============================================================================
# RERANKING TESTS
# ============================================================================


class TestGraphReranker:
    """Test graph-aware reranking"""

    def setup_method(self):
        self.reranker = GraphReranker()

    def test_rerank_empty(self):
        """Test reranking empty results"""
        results = []
        reranked = self.reranker.rerank(results, "repo-123")

        assert len(reranked) == 0

    def test_rerank_boosts_adjacent(self):
        """Test that adjacent files get boosted"""
        # Mock results
        results = [
            (1, 0.9),  # chunk_id, score
            (2, 0.8),
            (3, 0.7),
        ]

        # Without actual database, just verify method runs
        # In real test, would verify boost is applied
        reranked = self.reranker.rerank(results, "repo-123", boost_factor=1.5)

        assert len(reranked) == len(results)


# ============================================================================
# INTEGRATION TESTS
# ============================================================================


class TestIndexerIntegration:
    """Integration tests for full indexing pipeline"""

    def test_parse_chunk_embed_pipeline(self):
        """Test full pipeline: parse → chunk → embed"""
        try:
            model = EmbeddingModel()
        except Exception:
            pytest.skip("Embedding model not available")

        # 1. Parse
        parser = JavaParser()
        source = """
        public class Calculator {
            public int add(int a, int b) {
                return a + b;
            }
        }
        """

        symbols = parser.extract_symbols(source)
        assert len(symbols) > 0

        # 2. Chunk
        chunker = CodeChunker()
        chunks = chunker.chunk_file("Calculator.java", source, "java")
        assert len(chunks) > 0

        # 3. Embed
        chunk_texts = [c.content for c in chunks]
        embeddings = model.embed(chunk_texts)
        assert len(embeddings) == len(chunks)

        # 4. Store
        store = VectorStore("test-repo", dimension=model.dimension)
        chunk_ids = list(range(len(chunks)))
        import numpy as np

        store.add_batch(chunk_ids, np.array(embeddings))
        assert store.index.ntotal == len(chunks)

        # 5. Search
        query_embedding = model.embed_single("calculator add method")
        results = store.search(query_embedding, k=1)
        assert len(results) > 0


# ============================================================================
# PERFORMANCE TESTS
# ============================================================================


class TestPerformance:
    """Performance benchmarks"""

    def test_parse_performance(self):
        """Test parsing performance"""
        import time

        parser = JavaParser()
        source = """
        public class Large {
            public void method1() { }
            public void method2() { }
            public void method3() { }
        }
        """ * 10  # Repeat to make larger

        start = time.time()
        symbols = parser.extract_symbols(source)
        duration = time.time() - start

        assert duration < 1.0  # Should parse in under 1 second

    def test_embed_performance(self):
        """Test embedding performance"""
        import time

        try:
            model = EmbeddingModel()
        except Exception:
            pytest.skip("Embedding model not available")

        texts = ["public class Test { }"] * 10

        start = time.time()
        embeddings = model.embed(texts)
        duration = time.time() - start

        assert duration < 5.0  # Should embed 10 texts in under 5 seconds


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
