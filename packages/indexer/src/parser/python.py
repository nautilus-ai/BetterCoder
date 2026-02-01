"""
Python code parser using Tree-sitter
"""

from typing import List, Optional
from .tree_sitter import TreeSitterParser, Symbol, Import


class PythonParser(TreeSitterParser):
    """Parser for Python source code"""

    def __init__(self):
        super().__init__("python")

    def extract_symbols(self, source_code: str) -> List[Symbol]:
        """Extract Python symbols (classes, functions, methods)"""
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        symbols = []

        # Extract classes
        class_query = """
        (class_definition
          name: (identifier) @class_name
          body: (block) @class_body) @class
        """
        for node, capture_name in self.query(tree, class_query):
            if capture_name == "class":
                class_name = None
                for child in node.children:
                    if child.type == "identifier":
                        class_name = self.get_node_text(child, source_bytes)
                        break

                if class_name:
                    # Get decorators
                    decorators = self._extract_decorators(node, source_bytes)

                    # Get docstring
                    docstring = self._extract_docstring(node, source_bytes)

                    # Get base classes
                    bases = self._extract_base_classes(node, source_bytes)
                    signature = f"class {class_name}"
                    if bases:
                        signature += f"({', '.join(bases)})"

                    symbols.append(Symbol(
                        name=class_name,
                        qualified_name=class_name,
                        kind="class",
                        start_line=node.start_point[0],
                        end_line=node.end_point[0],
                        start_col=node.start_point[1],
                        end_col=node.end_point[1],
                        signature=signature,
                        doc_comment=docstring,
                        modifiers=decorators
                    ))

                    # Extract methods within this class
                    class_methods = self._extract_class_methods(node, class_name, source_bytes)
                    symbols.extend(class_methods)

        # Extract top-level functions
        function_query = """
        (function_definition
          name: (identifier) @func_name
          parameters: (parameters) @params) @function
        """
        for node, capture_name in self.query(tree, function_query):
            if capture_name == "function":
                # Skip if this is inside a class (already extracted)
                if self._is_inside_class(node):
                    continue

                func_name = None
                for child in node.children:
                    if child.type == "identifier":
                        func_name = self.get_node_text(child, source_bytes)
                        break

                if func_name:
                    params = self._extract_function_params(node, source_bytes)
                    decorators = self._extract_decorators(node, source_bytes)
                    docstring = self._extract_docstring(node, source_bytes)
                    return_type = self._extract_return_type(node, source_bytes)

                    signature = f"def {func_name}({params})"
                    if return_type:
                        signature += f" -> {return_type}"

                    symbols.append(Symbol(
                        name=func_name,
                        qualified_name=func_name,
                        kind="function",
                        start_line=node.start_point[0],
                        end_line=node.end_point[0],
                        start_col=node.start_point[1],
                        end_col=node.end_point[1],
                        signature=signature,
                        doc_comment=docstring,
                        modifiers=decorators
                    ))

        return symbols

    def _extract_class_methods(self, class_node, class_name: str, source_bytes: bytes) -> List[Symbol]:
        """Extract methods from a class"""
        methods = []

        # Find class body
        class_body = None
        for child in class_node.children:
            if child.type == "block":
                class_body = child
                break

        if not class_body:
            return methods

        # Extract methods
        for child in class_body.children:
            if child.type == "function_definition":
                method_name = None
                for subchild in child.children:
                    if subchild.type == "identifier":
                        method_name = self.get_node_text(subchild, source_bytes)
                        break

                if method_name:
                    params = self._extract_function_params(child, source_bytes)
                    decorators = self._extract_decorators(child, source_bytes)
                    docstring = self._extract_docstring(child, source_bytes)
                    return_type = self._extract_return_type(child, source_bytes)

                    # Determine method kind
                    kind = "method"
                    if method_name == "__init__":
                        kind = "constructor"
                    elif "@staticmethod" in decorators:
                        kind = "static_method"
                    elif "@classmethod" in decorators:
                        kind = "class_method"
                    elif method_name.startswith("_") and not method_name.startswith("__"):
                        kind = "private_method"

                    signature = f"def {method_name}({params})"
                    if return_type:
                        signature += f" -> {return_type}"

                    qualified_name = f"{class_name}.{method_name}"

                    methods.append(Symbol(
                        name=method_name,
                        qualified_name=qualified_name,
                        kind=kind,
                        start_line=child.start_point[0],
                        end_line=child.end_point[0],
                        start_col=child.start_point[1],
                        end_col=child.end_point[1],
                        signature=signature,
                        doc_comment=docstring,
                        modifiers=decorators,
                        parent_name=class_name
                    ))

        return methods

    def _extract_function_params(self, node, source_bytes: bytes) -> str:
        """Extract function parameters as a string"""
        for child in node.children:
            if child.type == "parameters":
                params_text = self.get_node_text(child, source_bytes)
                # Remove parentheses
                return params_text[1:-1] if params_text.startswith("(") else params_text
        return ""

    def _extract_decorators(self, node, source_bytes: bytes) -> List[str]:
        """Extract decorators (@decorator)"""
        decorators = []

        # Look for decorated_definition parent
        parent = node.parent
        if parent and parent.type == "decorated_definition":
            for child in parent.children:
                if child.type == "decorator":
                    dec_text = self.get_node_text(child, source_bytes)
                    decorators.append(dec_text)

        return decorators

    def _extract_docstring(self, node, source_bytes: bytes) -> Optional[str]:
        """Extract docstring from function/class"""
        # Find the block/body
        body = None
        for child in node.children:
            if child.type == "block":
                body = child
                break

        if not body or not body.children:
            return None

        # First statement might be a docstring
        first_stmt = body.children[0]
        if first_stmt.type == "expression_statement":
            for child in first_stmt.children:
                if child.type == "string":
                    return self.get_node_text(child, source_bytes)

        return None

    def _extract_base_classes(self, node, source_bytes: bytes) -> List[str]:
        """Extract base classes for a class definition"""
        bases = []
        for child in node.children:
            if child.type == "argument_list":
                for arg in child.children:
                    if arg.type == "identifier":
                        bases.append(self.get_node_text(arg, source_bytes))
        return bases

    def _extract_return_type(self, node, source_bytes: bytes) -> Optional[str]:
        """Extract return type annotation"""
        for child in node.children:
            if child.type == "type":
                return self.get_node_text(child, source_bytes)
        return None

    def _is_inside_class(self, node) -> bool:
        """Check if a node is inside a class definition"""
        current = node.parent
        while current:
            if current.type == "class_definition":
                return True
            current = current.parent
        return False

    def extract_imports(self, source_code: str) -> List[Import]:
        """Extract Python import statements"""
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        imports = []

        # Extract regular imports: import foo
        import_query = """
        (import_statement
          name: (dotted_name) @import_name) @import
        """
        for node, capture_name in self.query(tree, import_query):
            if capture_name == "import":
                import_text = self.get_node_text(node, source_bytes)

                # Parse: import module [as alias]
                parts = import_text.replace("import", "").strip().split(" as ")
                import_path = parts[0].strip()
                alias = parts[1].strip() if len(parts) > 1 else None

                imported_name = import_path.split(".")[-1]

                imports.append(Import(
                    imported_name=imported_name,
                    import_path=import_path,
                    alias=alias,
                    line_number=node.start_point[0]
                ))

        # Extract from imports: from foo import bar
        from_import_query = """
        (import_from_statement
          module_name: (dotted_name) @module) @from_import
        """
        for node, capture_name in self.query(tree, from_import_query):
            if capture_name == "from_import":
                import_text = self.get_node_text(node, source_bytes)

                # Parse: from module import name [as alias]
                if " import " in import_text:
                    parts = import_text.split(" import ")
                    module = parts[0].replace("from", "").strip()
                    imports_part = parts[1].strip()

                    # Handle multiple imports: from foo import bar, baz
                    for imp in imports_part.split(","):
                        imp = imp.strip()
                        if " as " in imp:
                            name, alias = imp.split(" as ")
                            name = name.strip()
                            alias = alias.strip()
                        else:
                            name = imp
                            alias = None

                        is_wildcard = name == "*"

                        imports.append(Import(
                            imported_name=name if not is_wildcard else module,
                            import_path=f"{module}.{name}" if not is_wildcard else module,
                            is_wildcard=is_wildcard,
                            alias=alias,
                            line_number=node.start_point[0]
                        ))

        return imports

    def find_references(self, source_code: str) -> List[str]:
        """Find all identifier references in Python code"""
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        references = set()

        # Query to find all identifiers that are usages
        # We try to exclude definitions where possible
        query_string = """
        (identifier) @ref
        (attribute attribute: (identifier) @ref)
        (call function: (identifier) @ref)
        """
        
        # Keywords to exclude
        keywords = {
            "self", "cls", "None", "True", "False", "print", "len", "str", "int", "float", 
            "list", "dict", "set", "tuple", "range", "enumerate", "zip", "isinstance", 
            "super", "map", "filter", "any", "all", "sum", "min", "max"
        }

        for node, capture_name in self.query(tree, query_string):
            # Check if this identifier is part of a definition (which we want to skip)
            parent = node.parent
            if parent:
                # Skip function/class definitions
                if parent.type in ("function_definition", "class_definition") and parent.child_by_field_name("name") == node:
                    continue
                # Skip parameter definitions associated with function definition
                if parent.type == "parameter" or (parent.parent and parent.parent.type == "parameters"):
                    continue
                # Skip assignments (left side)
                if parent.type == "assignment" and parent.child_by_field_name("left") == node:
                    continue

            name = self.get_node_text(node, source_bytes)
            
            if name not in keywords:
                references.add(name)

        return list(references)
