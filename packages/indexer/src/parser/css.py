"""
CSS parser using Tree-sitter
"""

from typing import List
from .tree_sitter import TreeSitterParser, Symbol, Import
import tree_sitter_css


class CssParser(TreeSitterParser):
    """Parser for CSS"""

    def __init__(self):
        from tree_sitter import Language, Parser
        self.language_name = "css"
        self.parser = Parser()
        self.language = Language(tree_sitter_css.language())
        self.parser.language = self.language

    def extract_symbols(self, source_code: str) -> List[Symbol]:
        """Extract CSS selectors (classes and IDs)"""
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        symbols = []

        # Ruleset -> Selectors
        rule_query = """
        (rule_set
          (selectors) @selectors)
        """
        
        for node, capture_name in self.query(tree, rule_query):
            # Traverse selectors
            # This is complex in CSS tree-sitter, often nested
            # Simple approach: find class_selector and id_selector inside
            pass

        # Direct query for selectors anywhere
        selector_query = """
        (class_selector) @class
        (id_selector) @id
        """
        
        for node, capture_name in self.query(tree, selector_query):
            name = self.get_node_text(node, source_bytes)
            kind = "class" if capture_name == "class" else "id"
            
            symbols.append(Symbol(
                name=name,
                qualified_name=name,
                kind=kind,
                start_line=node.start_point[0],
                end_line=node.end_point[0],
                start_col=node.start_point[1],
                end_col=node.end_point[1]
            ))
            
        return symbols

    def extract_imports(self, source_code: str) -> List[Import]:
        """Extract @import"""
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        imports = []

        import_query = """
        (import_statement
          (string_value) @path) @import
        """
        
        for node, capture_name in self.query(tree, import_query):
            if capture_name == "path":
                path = self.get_node_text(node, source_bytes).strip('"\'')
                imports.append(Import(
                    imported_name=path.split("/")[-1],
                    import_path=path,
                    line_number=node.start_point[0]
                ))
        
        return imports

    def find_references(self, source_code: str) -> List[str]:
        return []
