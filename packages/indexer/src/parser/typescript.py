"""
Typescript code parser using Tree-sitter
"""

from typing import List
from .tree_sitter import TreeSitterParser, Symbol, Import
from .javascript import JavascriptParser
import tree_sitter_typescript


class TypescriptParser(JavascriptParser):
    """Parser for Typescript source code"""

    def __init__(self):
        # We need to bypass the immediate super().__init__ because it defaults to javascript
        # Check TreeSitterParser.__init__ and replicate with typescript language
        self.language_name = "typescript"
        # tree_sitter.py initializes language based on name.
        # I need to modify tree_sitter.py to support typescript first or override __init__ here.
        
        # Let's override __init__ completely for now to incorporate the specific import
        from tree_sitter import Language, Parser
        self.parser = Parser()
        self.language = Language(tree_sitter_typescript.language_typescript())
        self.parser.language = self.language

    # Inherit extract_symbols and imports from JavascriptParser as TS is a superset
    # But queries might need adjustment for type annotations?
    # TS classes and functions are similar structure in tree-sitter-typescript
    
    # For now, reusing Javascript logic is a good baseline, but might miss specific TS constructs like Interfaces.
    
    def extract_symbols(self, source_code: str) -> List[Symbol]:
        """Extract Typescript symbols"""
        # We cannot simply call super() because queries differ (type_identifier vs identifier)
        # So we reimplement symbol extraction for TS
        
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        symbols = []

        # Extract classes (TS uses type_identifier)
        class_query = """
        (class_declaration
          name: (type_identifier) @class_name) @class
        """
        for node, capture_name in self.query(tree, class_query):
            if capture_name == "class":
                class_name = None
                for child in node.children:
                    if child.type == "type_identifier":
                        class_name = self.get_node_text(child, source_bytes)
                        break

                if class_name:
                    symbols.append(Symbol(
                        name=class_name,
                        qualified_name=class_name,
                        kind="class",
                        start_line=node.start_point[0],
                        end_line=node.end_point[0],
                        start_col=node.start_point[1],
                        end_col=node.end_point[1],
                        doc_comment=self.find_doc_comment(node, source_bytes),
                        modifiers=None 
                    ))
                    
                    # Extract methods within class
                    class_body = node.child_by_field_name("body")
                    if class_body:
                        for child in class_body.children:
                            if child.type == "method_definition":
                                method_symbol = self._extract_method(child, class_name, source_bytes)
                                if method_symbol:
                                    symbols.append(method_symbol)

        # Extract functions
        function_query = """
        (function_declaration
          name: (identifier) @function_name) @function
        """
        for node, capture_name in self.query(tree, function_query):
            if capture_name == "function":
                func_name = None
                for child in node.children:
                    if child.type == "identifier":
                        func_name = self.get_node_text(child, source_bytes)
                        break

                if func_name:
                    params = self._extract_parameters(node, source_bytes)
                    signature = f"function {func_name}({params})"
                    
                    symbols.append(Symbol(
                        name=func_name,
                        qualified_name=func_name,
                        kind="function",
                        start_line=node.start_point[0],
                        end_line=node.end_point[0],
                        start_col=node.start_point[1],
                        end_col=node.end_point[1],
                        signature=signature,
                        doc_comment=self.find_doc_comment(node, source_bytes)
                    ))

        # Add Interface extraction which is unique to TS
        interface_query = """
        (interface_declaration
          name: (type_identifier) @interface_name) @interface
        """
        
        for node, capture_name in self.query(tree, interface_query):
            if capture_name == "interface":
                interface_name = None
                for child in node.children:
                    if child.type == "type_identifier":
                        interface_name = self.get_node_text(child, source_bytes)
                        break
                
                if interface_name:
                    symbols.append(Symbol(
                        name=interface_name,
                        qualified_name=interface_name,
                        kind="interface",
                        start_line=node.start_point[0],
                        end_line=node.end_point[0],
                        start_col=node.start_point[1],
                        end_col=node.end_point[1],
                        doc_comment=self.find_doc_comment(node, source_bytes)
                    ))
        
        return symbols
