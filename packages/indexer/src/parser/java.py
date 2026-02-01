"""
Java code parser using Tree-sitter
"""

from typing import List, Optional
from .tree_sitter import TreeSitterParser, Symbol, Import


class JavaParser(TreeSitterParser):
    """Parser for Java source code"""

    def __init__(self):
        super().__init__("java")

    def extract_symbols(self, source_code: str) -> List[Symbol]:
        """Extract Java symbols (classes, interfaces, methods, fields)"""
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        symbols = []

        # Extract classes
        class_query = """
        (class_declaration
          name: (identifier) @class_name
          body: (class_body) @class_body) @class
        """
        for node, capture_name in self.query(tree, class_query):
            if capture_name == "class":
                class_name = None
                for child in node.children:
                    if child.type == "identifier":
                        class_name = self.get_node_text(child, source_bytes)
                        break

                if class_name:
                    # Get modifiers
                    modifiers = self._extract_modifiers(node, source_bytes)

                    # Get doc comment
                    doc = self.find_doc_comment(node, source_bytes)

                    symbols.append(Symbol(
                        name=class_name,
                        qualified_name=class_name,  # Will be updated with package
                        kind="class",
                        start_line=node.start_point[0],
                        end_line=node.end_point[0],
                        start_col=node.start_point[1],
                        end_col=node.end_point[1],
                        doc_comment=doc,
                        modifiers=modifiers
                    ))

                    # Extract methods within this class
                    class_symbols = self._extract_class_members(node, class_name, source_bytes)
                    symbols.extend(class_symbols)

        # Extract interfaces
        interface_query = """
        (interface_declaration
          name: (identifier) @interface_name) @interface
        """
        for node, capture_name in self.query(tree, interface_query):
            if capture_name == "interface":
                interface_name = None
                for child in node.children:
                    if child.type == "identifier":
                        interface_name = self.get_node_text(child, source_bytes)
                        break

                if interface_name:
                    modifiers = self._extract_modifiers(node, source_bytes)
                    doc = self.find_doc_comment(node, source_bytes)

                    symbols.append(Symbol(
                        name=interface_name,
                        qualified_name=interface_name,
                        kind="interface",
                        start_line=node.start_point[0],
                        end_line=node.end_point[0],
                        start_col=node.start_point[1],
                        end_col=node.end_point[1],
                        doc_comment=doc,
                        modifiers=modifiers
                    ))

                    # Extract methods within interface
                    interface_symbols = self._extract_class_members(node, interface_name, source_bytes)
                    symbols.extend(interface_symbols)

        # Extract enums
        enum_query = """
        (enum_declaration
          name: (identifier) @enum_name) @enum
        """
        for node, capture_name in self.query(tree, enum_query):
            if capture_name == "enum":
                enum_name = None
                for child in node.children:
                    if child.type == "identifier":
                        enum_name = self.get_node_text(child, source_bytes)
                        break

                if enum_name:
                    symbols.append(Symbol(
                        name=enum_name,
                        qualified_name=enum_name,
                        kind="enum",
                        start_line=node.start_point[0],
                        end_line=node.end_point[0],
                        start_col=node.start_point[1],
                        end_col=node.end_point[1],
                        doc_comment=self.find_doc_comment(node, source_bytes),
                        modifiers=self._extract_modifiers(node, source_bytes)
                    ))

        return symbols

    def _extract_class_members(self, class_node, class_name: str, source_bytes: bytes) -> List[Symbol]:
        """Extract methods and fields from a class/interface"""
        symbols = []

        # Find class body
        class_body = None
        for child in class_node.children:
            if child.type in ("class_body", "interface_body", "enum_body"):
                class_body = child
                break

        if not class_body:
            return symbols

        # Extract methods
        for child in class_body.children:
            if child.type == "method_declaration":
                method_symbol = self._extract_method(child, class_name, source_bytes)
                if method_symbol:
                    symbols.append(method_symbol)

            elif child.type == "field_declaration":
                field_symbols = self._extract_fields(child, class_name, source_bytes)
                symbols.extend(field_symbols)

            elif child.type == "constructor_declaration":
                constructor_symbol = self._extract_constructor(child, class_name, source_bytes)
                if constructor_symbol:
                    symbols.append(constructor_symbol)

        return symbols

    def _extract_method(self, node, parent_class: str, source_bytes: bytes) -> Optional[Symbol]:
        """Extract method declaration"""
        method_name = None
        return_type = None

        for child in node.children:
            if child.type == "identifier":
                method_name = self.get_node_text(child, source_bytes)
            elif child.type in ("type_identifier", "void_type", "integral_type", "generic_type"):
                return_type = self.get_node_text(child, source_bytes)

        if not method_name:
            return None

        # Build signature
        params = self._extract_parameters(node, source_bytes)
        signature = f"{return_type or 'void'} {method_name}({params})"

        qualified_name = f"{parent_class}.{method_name}"

        return Symbol(
            name=method_name,
            qualified_name=qualified_name,
            kind="method",
            start_line=node.start_point[0],
            end_line=node.end_point[0],
            start_col=node.start_point[1],
            end_col=node.end_point[1],
            signature=signature,
            doc_comment=self.find_doc_comment(node, source_bytes),
            modifiers=self._extract_modifiers(node, source_bytes),
            parent_name=parent_class
        )

    def _extract_constructor(self, node, parent_class: str, source_bytes: bytes) -> Optional[Symbol]:
        """Extract constructor declaration"""
        constructor_name = parent_class

        params = self._extract_parameters(node, source_bytes)
        signature = f"{constructor_name}({params})"

        return Symbol(
            name=constructor_name,
            qualified_name=f"{parent_class}.{constructor_name}",
            kind="constructor",
            start_line=node.start_point[0],
            end_line=node.end_point[0],
            start_col=node.start_point[1],
            end_col=node.end_point[1],
            signature=signature,
            doc_comment=self.find_doc_comment(node, source_bytes),
            modifiers=self._extract_modifiers(node, source_bytes),
            parent_name=parent_class
        )

    def _extract_fields(self, node, parent_class: str, source_bytes: bytes) -> List[Symbol]:
        """Extract field declarations"""
        fields = []
        field_type = None

        # Get field type
        for child in node.children:
            if child.type in ("type_identifier", "integral_type", "generic_type", "array_type"):
                field_type = self.get_node_text(child, source_bytes)
                break

        # Find variable declarators
        for child in node.children:
            if child.type == "variable_declarator":
                for subchild in child.children:
                    if subchild.type == "identifier":
                        field_name = self.get_node_text(subchild, source_bytes)
                        fields.append(Symbol(
                            name=field_name,
                            qualified_name=f"{parent_class}.{field_name}",
                            kind="field",
                            start_line=node.start_point[0],
                            end_line=node.end_point[0],
                            start_col=node.start_point[1],
                            end_col=node.end_point[1],
                            signature=f"{field_type or 'Object'} {field_name}",
                            modifiers=self._extract_modifiers(node, source_bytes),
                            parent_name=parent_class
                        ))

        return fields

    def _extract_parameters(self, node, source_bytes: bytes) -> str:
        """Extract method parameters as a string"""
        params = []
        for child in node.children:
            if child.type == "formal_parameters":
                for param in child.children:
                    if param.type == "formal_parameter":
                        param_text = self.get_node_text(param, source_bytes)
                        params.append(param_text)
        return ", ".join(params)

    def _extract_modifiers(self, node, source_bytes: bytes) -> List[str]:
        """Extract modifiers (public, private, static, etc.)"""
        modifiers = []
        for child in node.children:
            if child.type == "modifiers":
                for mod in child.children:
                    mod_text = self.get_node_text(mod, source_bytes)
                    modifiers.append(mod_text)
        return modifiers

    def extract_imports(self, source_code: str) -> List[Import]:
        """Extract Java import statements"""
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        imports = []

        import_query = """
        (import_declaration) @import
        """

        for node, _ in self.query(tree, import_query):
            import_text = self.get_node_text(node, source_bytes)

            # Parse import statement
            # Format: import [static] package.Class[.*];
            is_wildcard = ".*" in import_text
            is_static = "static" in import_text

            # Extract the imported path
            import_path = import_text.replace("import", "").replace("static", "").replace(";", "").strip()

            if is_wildcard:
                import_path = import_path.replace(".*", "")
                imported_name = import_path.split(".")[-1] if "." in import_path else import_path
            else:
                imported_name = import_path.split(".")[-1] if "." in import_path else import_path

            imports.append(Import(
                imported_name=imported_name,
                import_path=import_path,
                is_wildcard=is_wildcard,
                line_number=node.start_point[0]
            ))

        return imports

    def find_references(self, source_code: str) -> List[str]:
        """Find all identifier references in Java code"""
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        references = set()

        # Query to find all identifiers that are usages
        query_string = """
        (identifier) @ref
        (type_identifier) @ref
        """
        
        # Java keywords and primitive types to exclude
        keywords = {
            "boolean", "byte", "char", "short", "int", "long", "float", "double", 
            "void", "var", "true", "false", "null", "this", "super", "class", 
            "interface", "enum", "extends", "implements", "new", "return", "if", 
            "else", "for", "while", "do", "switch", "case", "break", "continue", 
            "try", "catch", "finally", "throw", "throws", "public", "protected", 
            "private", "static", "final", "abstract", "synchronized", "volatile", 
            "transient", "native", "package", "import"
        }

        for node, capture_name in self.query(tree, query_string):
            # Check if this identifier is part of a definition
            parent = node.parent
            if parent:
                # Skip class/method/field declarations
                if parent.type in ("class_declaration", "interface_declaration", "enum_declaration", 
                                 "method_declaration", "variable_declarator", "formal_parameter") and parent.child_by_field_name("name") == node:
                    continue
                # Skip package and import declarations
                if parent.type in ("package_declaration", "import_declaration"):
                    continue

            name = self.get_node_text(node, source_bytes)
            
            if name not in keywords:
                references.add(name)

        return list(references)
