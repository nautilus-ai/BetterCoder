"""
Base Tree-sitter parser wrapper
"""

from typing import List, Optional, Dict, Any
from dataclasses import dataclass
from tree_sitter import Language, Parser, Node, Tree
import tree_sitter_java
import tree_sitter_python
import tree_sitter_javascript
import tree_sitter_typescript
import tree_sitter_html
import tree_sitter_css


@dataclass
class Symbol:
    """Represents a code symbol (class, method, function, etc.)"""
    name: str
    qualified_name: Optional[str] = None
    kind: str = ""  # class, interface, method, function, variable, etc.
    start_line: int = 0
    end_line: int = 0
    start_col: int = 0
    end_col: int = 0
    signature: Optional[str] = None
    doc_comment: Optional[str] = None
    modifiers: Optional[List[str]] = None
    parent_name: Optional[str] = None  # For methods inside classes


@dataclass
class Import:
    """Represents an import statement"""
    imported_name: str
    import_path: str
    is_wildcard: bool = False
    alias: Optional[str] = None
    line_number: int = 0


class TreeSitterParser:
    """Base class for Tree-sitter parsers"""

    def __init__(self, language_name: str):
        self.language_name = language_name
        self.parser = Parser()

        # Load language
        if language_name == "java":
            self.language = Language(tree_sitter_java.language())
        elif language_name == "python":
            self.language = Language(tree_sitter_python.language())
        elif language_name == "javascript":
            self.language = Language(tree_sitter_javascript.language())
        elif language_name == "typescript":
            self.language = Language(tree_sitter_typescript.language_typescript())
        elif language_name == "html":
            self.language = Language(tree_sitter_html.language())
        elif language_name == "css":
            self.language = Language(tree_sitter_css.language())
        else:
            raise ValueError(f"Unsupported language: {language_name}")

        self.parser.language = self.language

    def parse(self, source_code: str) -> Tree:
        """Parse source code and return AST"""
        return self.parser.parse(bytes(source_code, "utf8"))

    def query(self, tree: Tree, query_string: str) -> List[tuple]:
        """Execute a tree-sitter query"""
        query = self.language.query(query_string)
        captures_result = query.captures(tree.root_node)
        
        # New binding returns dict { capture_name: [nodes] }
        if isinstance(captures_result, dict):
            flat_captures = []
            for capture_name, nodes in captures_result.items():
                if not isinstance(nodes, list):
                    nodes = [nodes]
                for node in nodes:
                    flat_captures.append((node, capture_name))
            return flat_captures
            
        return captures_result

    def get_node_text(self, node: Node, source_code: bytes) -> str:
        """Extract text for a node"""
        return source_code[node.start_byte:node.end_byte].decode('utf8')

    def find_doc_comment(self, node: Node, source_code: bytes) -> Optional[str]:
        """Find documentation comment preceding a node"""
        # Look for comment nodes before this node
        if node.prev_sibling:
            prev = node.prev_sibling
            text = self.get_node_text(prev, source_code).strip()

            # Check for Javadoc/docstring patterns
            if text.startswith('/**') or text.startswith('"""') or text.startswith("'''"):
                return text

        return None

    def extract_symbols(self, source_code: str) -> List[Symbol]:
        """Extract symbols from source code. Override in subclasses."""
        raise NotImplementedError("Subclasses must implement extract_symbols")

    def extract_imports(self, source_code: str) -> List[Import]:
        """Extract imports from source code. Override in subclasses."""
        raise NotImplementedError("Subclasses must implement extract_imports")

    def find_references(self, source_code: str) -> List[str]:
        """Find all identifier references in source code. Override in subclasses."""
        raise NotImplementedError("Subclasses must implement find_references")


def get_parser(language: str) -> TreeSitterParser:
    """Factory function to get appropriate parser"""
    if language == "java":
        from .java import JavaParser
        return JavaParser()
    elif language == "python":
        from .python import PythonParser
        return PythonParser()
    elif language == "javascript" or language == "js":
        from .javascript import JavascriptParser
        return JavascriptParser()
    elif language == "typescript" or language == "ts":
        from .typescript import TypescriptParser
        return TypescriptParser()
    elif language == "html":
        from .html import HtmlParser
        return HtmlParser()
    elif language == "css":
        from .css import CssParser
        return CssParser()
    else:
        raise ValueError(f"Unsupported language: {language}")
