# BetterCoder Server

Node.js/TypeScript MCP server component.

Part of the **BetterCoder** project - AI-powered code understanding through Model Context Protocol.

## Development

```bash
# Install dependencies
npm install

# Run in development mode
npm run dev

# Build
npm run build

# Run tests
npm test

# Lint
npm run lint

# Format
npm run format
```

## Structure

- `src/index.ts` - MCP server entry point
- `src/tools/` - MCP tool implementations
- `src/storage/` - SQLite database layer
- `src/lsp/` - LSP server bridge
- `src/indexer-client.ts` - IPC client to Python indexer
