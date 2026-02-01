"""
Javascript code parser using Tree-sitter
"""

from typing import List, Optional
from .tree_sitter import TreeSitterParser, Symbol, Import
import tree_sitter_javascript


class JavascriptParser(TreeSitterParser):
    """Parser for Javascript source code"""

    def __init__(self):
        super().__init__("javascript")

    def extract_symbols(self, source_code: str) -> List[Symbol]:
        """Extract Javascript symbols (classes, functions, variables)"""
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        symbols = []

        # Extract classes
        class_query = """
        (class_declaration
          name: (identifier) @class_name) @class
        """
        for node, capture_name in self.query(tree, class_query):
            if capture_name == "class":
                class_name = None
                for child in node.children:
                    if child.type == "identifier":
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

        return symbols

    def _extract_method(self, node, parent_class: str, source_bytes: bytes) -> Optional[Symbol]:
        """Extract method definition"""
        method_name = None
        for child in node.children:
            if child.type == "property_identifier":
                method_name = self.get_node_text(child, source_bytes)
                break
        
        if not method_name:
            return None

        params = self._extract_parameters(node.child_by_field_name("parameters"), source_bytes) if node.child_by_field_name("parameters") else ""
        signature = f"{method_name}({params})"

        return Symbol(
            name=method_name,
            qualified_name=f"{parent_class}.{method_name}",
            kind="method",
            start_line=node.start_point[0],
            end_line=node.end_point[0],
            start_col=node.start_point[1],
            end_col=node.end_point[1],
            signature=signature,
            doc_comment=self.find_doc_comment(node, source_bytes),
            parent_name=parent_class
        )

    def _extract_parameters(self, node, source_bytes: bytes) -> str:
        """Extract parameters"""
        if not node:
            return ""
        
        params = []
        for child in node.children:
            if child.type == "identifier":
                params.append(self.get_node_text(child, source_bytes))
        return ", ".join(params)

    def extract_imports(self, source_code: str) -> List[Import]:
        """Extract Javascript imports"""
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        imports = []

        # ES6 imports
        import_query = """
        (import_statement
            source: (string) @source) @import
        """
        
        for node, capture_name in self.query(tree, import_query):
            if capture_name == "import":
                source_node = node.child_by_field_name("source")
                if source_node:
                    import_path = self.get_node_text(source_node, source_bytes).strip('"\'')
                    
                    # Try to find imported names
                    imported_names = []
                    import_clause = None
                    for child in node.children:
                        if child.type == "import_clause":
                            import_clause = child
                            break
                            
                    if import_clause:
                        for child in import_clause.children:
                            if child.type == "identifier":
                                # Default import
                                imported_names.append(self.get_node_text(child, source_bytes))
                            elif child.type == "named_imports":
                                # Named imports { A, B }
                                for specifier in child.children:
                                    if specifier.type == "import_specifier":
                                        name_node = specifier.child_by_field_name("name")
                                        if name_node:
                                            imported_names.append(self.get_node_text(name_node, source_bytes))
                                    elif specifier.type == "identifier":
                                         # Sometimes shorthand { A }
                                         imported_names.append(self.get_node_text(specifier, source_bytes))
                            elif child.type == "namespace_import":
                                # * as Foo
                                for subchild in child.children:
                                    if subchild.type == "identifier":
                                         imported_names.append(self.get_node_text(subchild, source_bytes))

                    if not imported_names:
                        imported_names = ["*"] # Side-effect import

                    for name in imported_names:
                        imports.append(Import(
                            imported_name=name,
                            import_path=import_path,
                            line_number=node.start_point[0]
                        ))

        return imports

    def find_references(self, source_code: str) -> List[str]:
        """Find all identifier references"""
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        references = set()

        query_string = """
        (identifier) @ref
        (property_identifier) @ref
        """
        
        keywords = {
            "break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", 
            "do", "else", "export", "extends", "finally", "for", "function", "if", "import", "in", 
            "instanceof", "new", "return", "super", "switch", "this", "throw", "try", "typeof", "var", 
            "void", "while", "with", "yield", "let", "static", "target", "true", "false", "null", "undefined"
        }

        for node, _ in self.query(tree, query_string):
            # Safer parent checks
            parent = node.parent
            if parent:
                # Skip declarations
                if parent.type in ("function_declaration", "class_declaration", "variable_declarator", 
                                 "method_definition", "formal_parameter") and parent.child_by_field_name("name") == node:
                    continue
                if parent.type == "property_identifier": # Skip property keys in definitions?? No, wait property_identifier IS the node type
                    pass

            name = self.get_node_text(node, source_bytes)
            if name not in keywords:
                references.add(name)

        return list(references)
