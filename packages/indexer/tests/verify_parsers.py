
import sys
import os

# Add src to path
sys.path.append(os.path.join(os.path.dirname(__file__), "../src"))

from parser.tree_sitter import get_parser

def test_javascript():
    print("\nTesting Javascript Parser...")
    code = """
    class MyClass {
        constructor() {}
        myMethod(a, b) {
            return a + b;
        }
    }
    
    function globalFunc(x) {
        console.log(x);
    }
    
    import React from 'react';
    import { useState } from 'react';
    """
    
    parser = get_parser("javascript")
    symbols = parser.extract_symbols(code)
    imports = parser.extract_imports(code)
    
    print(f"Symbols found: {len(symbols)}")
    for s in symbols:
        print(f"  - {s.kind} {s.name} ({s.signature})")
        
    print(f"Imports found: {len(imports)}")
    for i in imports:
        print(f"  - {i.imported_name} from {i.import_path}")

    references = parser.find_references(code)
    print(f"References: {references}")

def test_typescript():
    print("\nTesting Typescript Parser...")
    code = """
    interface User {
        id: number;
        name: string;
    }
    
    class UserManager implements User {
        id: number;
        name: string;
        
        constructor(name: string) {
            this.name = name;
        }
    }
    """
    
    parser = get_parser("typescript")
    symbols = parser.extract_symbols(code)
    
    print(f"Symbols found: {len(symbols)}")
    for s in symbols:
        print(f"  - {s.kind} {s.name}")

def test_html():
    print("\nTesting HTML Parser...")
    code = """
    <html>
        <head>
            <script src="app.js"></script>
            <link rel="stylesheet" href="style.css">
        </head>
        <body>
            <div id="main-container" class="container">
                <button id="submit-btn">Submit</button>
            </div>
        </body>
    </html>
    """
    
    parser = get_parser("html")
    symbols = parser.extract_symbols(code)
    imports = parser.extract_imports(code)
    
    print(f"Symbols found: {len(symbols)}")
    for s in symbols:
        print(f"  - {s.kind} {s.name}")
        
    print(f"Imports found: {len(imports)}")
    for i in imports:
        print(f"  - {i.imported_name} from {i.import_path}")

def test_css():
    print("\nTesting CSS Parser...")
    code = """
    @import 'variables.css';
    
    .container {
        width: 100%;
    }
    
    #header {
        background: url('bg.png');
    }
    """
    
    parser = get_parser("css")
    symbols = parser.extract_symbols(code)
    imports = parser.extract_imports(code)
    
    print(f"Symbols found: {len(symbols)}")
    for s in symbols:
        print(f"  - {s.kind} {s.name}")
        
    print(f"Imports found: {len(imports)}")
    for i in imports:
        print(f"  - {i.imported_name} from {i.import_path}")

if __name__ == "__main__":
    try:
        test_javascript()
        test_typescript()
        test_html()
        test_css()
        print("\nAll parser tests passed!")
    except Exception as e:
        print(f"\nTest failed: {e}")
        import traceback
        traceback.print_exc()
