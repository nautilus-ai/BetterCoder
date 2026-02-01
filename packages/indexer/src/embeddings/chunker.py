"""
Code chunking strategies for embedding generation

Chunks code into meaningful segments (200-500 tokens) for semantic search.
"""

from typing import List, Optional
from dataclasses import dataclass
from ..parser.tree_sitter import get_parser, Symbol


@dataclass
class CodeChunk:
    """Represents a chunk of code for embedding"""
    content: str
    start_line: int
    end_line: int
    chunk_type: str  # function, class, block, file_header
    context_before: Optional[str] = None  # Imports, comments
    context_after: Optional[str] = None   # Following code
    file_path: Optional[str] = None
    language: Optional[str] = None
    symbol_name: Optional[str] = None


class CodeChunker:
    """Chunks code into semantic units for embedding"""

    def __init__(self, max_chunk_size: int = 500, overlap: int = 50):
        """
        Args:
            max_chunk_size: Maximum tokens per chunk (approx. ~4 chars = 1 token)
            overlap: Number of tokens to overlap between chunks
        """
        self.max_chunk_size = max_chunk_size
        self.overlap = overlap
        self.max_chars = max_chunk_size * 4  # Rough approximation

    def chunk_file(self, file_path: str, content: str, language: str) -> List[CodeChunk]:
        """
        Chunk a file into semantic segments

        Strategy:
        1. Extract file-level context (imports, module docstring)
        2. Chunk by functions/classes (symbol boundaries)
        3. For large functions, split into sub-chunks
        4. Add overlap between chunks

        Args:
            file_path: Path to the file
            content: Source code content
            language: Programming language

        Returns:
            List of code chunks
        """
        chunks = []

        language_norm = language.lower()
        if language_norm not in {"java", "python", "py"}:
            return self._chunk_by_lines(content, file_path, language)

        try:
            # Parse file to get symbols
            parser = get_parser(language)
            symbols = parser.extract_symbols(content)
            imports = parser.extract_imports(content)

            # Extract file header (imports + module docstring)
            file_header = self._extract_file_header(content, language, imports)

            # If file is small enough, return as single chunk
            if len(content) < self.max_chars:
                return [CodeChunk(
                    content=content,
                    start_line=0,
                    end_line=len(content.split('\n')),
                    chunk_type='file',
                    context_before=None,
                    context_after=None,
                    file_path=file_path,
                    language=language
                )]

            # Chunk by symbols (functions, classes)
            lines = content.split('\n')

            for symbol in symbols:
                symbol_chunk = self._chunk_symbol(
                    symbol, lines, file_header, file_path, language
                )
                chunks.extend(symbol_chunk)

            # If no symbols found or coverage is low, fall back to line-based chunking
            if len(chunks) == 0 or self._coverage(chunks, len(lines)) < 0.5:
                chunks = self._chunk_by_lines(content, file_path, language, file_header)

        except Exception as e:
            # Fallback: simple line-based chunking
            print(f"Warning: Symbol-based chunking failed for {file_path}: {e}")
            chunks = self._chunk_by_lines(content, file_path, language)

        return chunks

    def _extract_file_header(
        self, content: str, language: str, imports: List
    ) -> str:
        """Extract file-level context (imports, module docstring)"""
        lines = content.split('\n')
        header_lines = []

        # Add imports (first ~20 lines or until first class/function)
        max_header = min(20, len(lines))
        for i in range(max_header):
            line = lines[i].strip()
            if line.startswith(('import ', 'from ', 'package ', '//')) or line == '':
                header_lines.append(lines[i])
            elif line.startswith(('class ', 'def ', 'public ', 'private ')):
                break

        # Limit header size
        header = '\n'.join(header_lines)
        if len(header) > 500:
            header = header[:500] + '...'

        return header

    def _chunk_symbol(
        self,
        symbol: Symbol,
        lines: List[str],
        file_header: str,
        file_path: str,
        language: str
    ) -> List[CodeChunk]:
        """Chunk a single symbol (function, class, method)"""
        chunks = []

        # Extract symbol content
        symbol_lines = lines[symbol.start_line:symbol.end_line + 1]
        symbol_content = '\n'.join(symbol_lines)

        # If symbol fits in one chunk, return it
        if len(symbol_content) < self.max_chars:
            chunk = CodeChunk(
                content=symbol_content,
                start_line=symbol.start_line,
                end_line=symbol.end_line,
                chunk_type=symbol.kind,
                context_before=file_header if symbol.start_line < 50 else None,
                context_after=None,
                file_path=file_path,
                language=language,
                symbol_name=symbol.name
            )
            chunks.append(chunk)
        else:
            # Split large symbol into sub-chunks with overlap
            sub_chunks = self._split_large_content(
                symbol_content,
                symbol.start_line,
                symbol.kind,
                file_path,
                language,
                symbol.name
            )
            chunks.extend(sub_chunks)

        return chunks

    def _split_large_content(
        self,
        content: str,
        start_line: int,
        chunk_type: str,
        file_path: str,
        language: str,
        symbol_name: Optional[str] = None
    ) -> List[CodeChunk]:
        """Split large content into overlapping chunks"""
        chunks = []
        lines = content.split('\n')

        chunk_size_lines = self.max_chars // 80  # Approx. 80 chars per line
        overlap_lines = self.overlap // 20

        i = 0
        while i < len(lines):
            end = min(i + chunk_size_lines, len(lines))
            chunk_lines = lines[i:end]
            chunk_content = '\n'.join(chunk_lines)

            # Add context from previous chunk (overlap)
            context_before = None
            if i > 0 and i - overlap_lines >= 0:
                context_before = '\n'.join(lines[max(0, i - overlap_lines):i])

            # Add context from next chunk (overlap)
            context_after = None
            if end < len(lines):
                context_after = '\n'.join(lines[end:min(end + overlap_lines, len(lines))])

            chunk = CodeChunk(
                content=chunk_content,
                start_line=start_line + i,
                end_line=start_line + end - 1,
                chunk_type=chunk_type,
                context_before=context_before,
                context_after=context_after,
                file_path=file_path,
                language=language,
                symbol_name=symbol_name
            )
            chunks.append(chunk)

            # Move forward with overlap
            i += chunk_size_lines - overlap_lines

        return chunks

    def _chunk_by_lines(
        self,
        content: str,
        file_path: str,
        language: str,
        file_header: Optional[str] = None
    ) -> List[CodeChunk]:
        """Fallback: chunk by lines with overlap"""
        chunks = []
        lines = content.split('\n')

        chunk_size_lines = self.max_chars // 80
        overlap_lines = self.overlap // 20

        i = 0
        while i < len(lines):
            end = min(i + chunk_size_lines, len(lines))
            chunk_lines = lines[i:end]

            # Add file header to first chunk
            if i == 0 and file_header:
                chunk_content = file_header + '\n...\n' + '\n'.join(chunk_lines)
            else:
                chunk_content = '\n'.join(chunk_lines)

            # Overlap context
            context_before = None
            if i > 0 and overlap_lines > 0:
                context_before = '\n'.join(lines[max(0, i - overlap_lines):i])

            context_after = None
            if end < len(lines) and overlap_lines > 0:
                context_after = '\n'.join(lines[end:min(end + overlap_lines, len(lines))])

            chunk = CodeChunk(
                content=chunk_content,
                start_line=i,
                end_line=end - 1,
                chunk_type='block',
                context_before=context_before,
                context_after=context_after,
                file_path=file_path,
                language=language
            )
            chunks.append(chunk)

            i += chunk_size_lines - overlap_lines

        return chunks

    def _coverage(self, chunks: List[CodeChunk], total_lines: int) -> float:
        """Calculate what percentage of file is covered by chunks"""
        if total_lines == 0:
            return 0.0

        covered_lines = set()
        for chunk in chunks:
            for line in range(chunk.start_line, chunk.end_line + 1):
                covered_lines.add(line)

        return len(covered_lines) / total_lines

    def prepare_for_embedding(self, chunk: CodeChunk) -> str:
        """
        Prepare chunk text for embedding

        Combines content with context for better semantic representation.

        Returns:
            String to embed
        """
        parts = []

        # Add file path as context
        if chunk.file_path:
            parts.append(f"# File: {chunk.file_path}")

        # Add symbol name if available
        if chunk.symbol_name:
            parts.append(f"# Symbol: {chunk.symbol_name}")

        # Add context before (imports, etc.)
        if chunk.context_before:
            parts.append("# Context:")
            parts.append(chunk.context_before[:200])  # Limit context size

        # Main content
        parts.append(chunk.content)

        # Add context after (for continuity)
        if chunk.context_after:
            parts.append("# Following:")
            parts.append(chunk.context_after[:100])

        return '\n'.join(parts)


def chunk_code(
    file_path: str,
    content: str,
    language: str,
    max_chunk_size: int = 500,
    overlap: int = 50
) -> List[CodeChunk]:
    """
    Convenience function to chunk code

    Args:
        file_path: Path to the file
        content: Source code content
        language: Programming language
        max_chunk_size: Maximum tokens per chunk
        overlap: Token overlap between chunks

    Returns:
        List of code chunks
    """
    chunker = CodeChunker(max_chunk_size=max_chunk_size, overlap=overlap)
    return chunker.chunk_file(file_path, content, language)
