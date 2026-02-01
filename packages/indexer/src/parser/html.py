"""
HTML parser using Tree-sitter
"""

from typing import List
from .tree_sitter import TreeSitterParser, Symbol, Import
import tree_sitter_html


class HtmlParser(TreeSitterParser):
    """Parser for HTML"""

    def __init__(self):
        # Override to init specific language
        from tree_sitter import Language, Parser
        self.language_name = "html"
        self.parser = Parser()
        self.language = Language(tree_sitter_html.language())
        self.parser.language = self.language

    def extract_symbols(self, source_code: str) -> List[Symbol]:
        """Extract HTML symbols (IDs, Classes)"""
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        symbols = []

        # Find elements with id attribute
        id_query = """
        (attribute
          (attribute_name) @attr_name
          (quoted_attribute_value (attribute_value) @attr_value)) @attr
        """
        
        for node, capture_name in self.query(tree, id_query):
            if capture_name == "attr":
                name_node = node.child_by_field_name("name") # This might not work directly for attribute node
                # Let's inspect children manually
                attr_name = None
                attr_value = None
                
                for child in node.children:
                    if child.type == "attribute_name":
                        attr_name = self.get_node_text(child, source_bytes)
                    elif child.type == "quoted_attribute_value":
                        for subchild in child.children:
                            if subchild.type == "attribute_value":
                                attr_value = self.get_node_text(subchild, source_bytes)

                if attr_name == "id" and attr_value:
                    symbols.append(Symbol(
                        name=attr_value,
                        qualified_name=f"#{attr_value}",
                        kind="id",
                        start_line=node.start_point[0],
                        end_line=node.end_point[0],
                        start_col=node.start_point[1],
                        end_col=node.end_point[1]
                    ))
        
        return symbols

    def extract_imports(self, source_code: str) -> List[Import]:
        """Extract script sources and stylesheets"""
        tree = self.parse(source_code)
        source_bytes = bytes(source_code, "utf8")
        imports = []

        # Find tags
        tag_query = """
        (element
          (start_tag
            (tag_name) @tag_name)) @element
        (script_element
          (start_tag
            (tag_name) @tag_name)) @element
        """
        
        for node, capture_name in self.query(tree, tag_query):
            if capture_name == "element":
                # Start tag is usually first child
                start_tag = node.child(0)
                if not start_tag: continue
                
                tag_name_node = None
                for child in start_tag.children:
                    if child.type == "tag_name":
                        tag_name_node = child
                        break
                        
                if not tag_name_node: continue
                
                tag_name = self.get_node_text(tag_name_node, source_bytes).lower()
                
                if tag_name == "script":
                    # Look for src attribute
                    src = self._get_attribute(start_tag, "src", source_bytes)
                    if src:
                        imports.append(Import(
                            imported_name=src.split("/")[-1],
                            import_path=src,
                            line_number=node.start_point[0]
                        ))
                elif tag_name == "link":
                    # Look for href and rel
                    href = self._get_attribute(start_tag, "href", source_bytes)
                    rel = self._get_attribute(start_tag, "rel", source_bytes)
                    
                    if href and rel == "stylesheet":
                        imports.append(Import(
                            imported_name=href.split("/")[-1],
                            import_path=href,
                            line_number=node.start_point[0]
                        ))

        return imports
        
    def _get_attribute(self, start_tag_node, attr_name_target, source_bytes):
        for child in start_tag_node.children:
            if child.type == "attribute":
                attr_name = None
                attr_value = None
                for subchild in child.children:
                    if subchild.type == "attribute_name":
                        attr_name = self.get_node_text(subchild, source_bytes)
                    elif subchild.type == "quoted_attribute_value":
                        for val_child in subchild.children:
                            if val_child.type == "attribute_value":
                                attr_value = self.get_node_text(val_child, source_bytes)
                
                if attr_name == attr_name_target:
                    return attr_value
        return None

    def find_references(self, source_code: str) -> List[str]:
        # HTML doesn't really have symbol references in the code sense
        return []
