
import sqlite3
import os
import sys

# Ensure we can import from src
sys.path.append(os.path.join(os.path.dirname(__file__), ".."))

from src.graph.builder import GraphBuilder

def setup_db(db_path):
    if os.path.exists(db_path):
        os.remove(db_path)
    
    conn = sqlite3.connect(db_path)
    # Minimal schema for graph builder
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS symbols (
        symbol_id INTEGER PRIMARY KEY AUTOINCREMENT,
        file_id INTEGER NOT NULL,
        repo_id TEXT NOT NULL,
        name TEXT NOT NULL,
        qualified_name TEXT,
        kind TEXT NOT NULL,
        start_line INTEGER NOT NULL,
        end_line INTEGER NOT NULL,
        start_col INTEGER,
        end_col INTEGER,
        signature TEXT,
        doc_comment TEXT,
        modifiers JSON
    );
    CREATE TABLE IF NOT EXISTS edges (
        edge_id INTEGER PRIMARY KEY AUTOINCREMENT,
        repo_id TEXT NOT NULL,
        from_symbol_id INTEGER,
        to_symbol_id INTEGER,
        from_file_id INTEGER,
        to_file_id INTEGER,
        edge_type TEXT NOT NULL,
        line_number INTEGER,
        metadata JSON
    );
    """)
    conn.close()

def test_python_references():
    db_path = "test_graph.db"
    setup_db(db_path)
    
    repo_id = "test_repo"
    builder = GraphBuilder(db_path)
    
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    
    # 1. Insert file 1 (defines 'hello')
    file1_id = 1
    cursor.execute("""
        INSERT INTO symbols (file_id, repo_id, name, qualified_name, kind, start_line, end_line)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    """, (file1_id, repo_id, "hello", "test.hello", "function", 1, 2))
    symbol_id = cursor.lastrowid
    
    conn.commit()
    conn.close()
    
    # 2. Process file 2 (calls 'hello')
    file2_id = 2
    content = """
    def main():
        print("calling hello")
        hello()
        
    # hello() in comment should be ignored
    """
    
    print("Building reference edges...")
    edges = builder.build_reference_edges(repo_id, content, file2_id, "python")
    
    # 3. Verify
    print(f"Found {len(edges)} edges")
    for edge in edges:
        print(f"Edge: {edge.edge_type} -> {edge.to_symbol_id}")
        
    if len(edges) == 1 and edges[0].to_symbol_id == symbol_id:
        print("SUCCESS: Correctly found reference to 'hello'")
    else:
        print("FAILURE: Did not find expected reference")
        sys.exit(1)

    # 4. Negative Test: Comment only
    content_comment = """
    # just a comment about hello
    """
    edges_comment = builder.build_reference_edges(repo_id, content_comment, file2_id, "python")
    if len(edges_comment) == 0:
        print("SUCCESS: Ignored comment reference")
    else:
        print("FAILURE: Found reference in comment")
        sys.exit(1)

    os.remove(db_path)

def test_parser_isolation():
    from src.parser.python import PythonParser
    parser = PythonParser()
    content = """
    def main():
        print("calling hello")
        hello()
    """
    refs = parser.find_references(content)
    print(f"Parser found refs: {refs}")
    if "hello" in refs:
        print("Parser check: SUCCESS")
    else:
        print("Parser check: FAILURE")

if __name__ == "__main__":
    test_parser_isolation()
    test_python_references()
