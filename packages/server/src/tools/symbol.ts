import { DatabaseClient } from '../storage/db.js';
import { getRepoInfo } from '../repo.js';

export async function handleSymbolTools(
  toolName: string,
  args: Record<string, unknown>,
  db: DatabaseClient
) {
  switch (toolName) {
    case 'symbol.definition':
      return await symbolDefinition(args, db);
    case 'symbol.references':
      return await symbolReferences(args, db);
    case 'symbol.graph':
      return await symbolGraph(args, db);
    default:
      throw new Error(`Unknown symbol tool: ${toolName}`);
  }
}

async function symbolDefinition(args: Record<string, unknown>, db: DatabaseClient) {
  const repoPath = args.repo_path as string;
  const name = args.name as string;
  const contextFile = (args.context_file as string) || null;

  const repoInfo = getRepoInfo(repoPath);

  // Find symbols matching the name
  const symbols = db.findSymbolByName(repoInfo.repo_id, name);

  if (symbols.length === 0) {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              name,
              found: false,
              message: `Symbol '${name}' not found. Repository may not be indexed.`,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  // If context file is provided, prefer symbols from that file
  let bestMatch = symbols[0];
  if (contextFile) {
    for (const symbol of symbols) {
      const file = db.getFile(symbol.file_id);
      if (file && file.path === contextFile) {
        bestMatch = symbol;
        break;
      }
    }
  }

  // Get file info
  const file = db.getFile(bestMatch.file_id);

  const result = {
    repo_id: repoInfo.repo_id,
    name,
    found: true,
    definition: {
      file: file?.path || 'unknown',
      line: bestMatch.start_line,
      end_line: bestMatch.end_line,
      kind: bestMatch.kind,
      qualified_name: bestMatch.qualified_name,
      signature: bestMatch.signature,
      doc_comment: bestMatch.doc_comment,
      modifiers: bestMatch.modifiers ? JSON.parse(bestMatch.modifiers) : [],
    },
    alternatives: symbols.length > 1 ? symbols.length - 1 : 0,
    all_matches: symbols.slice(0, 5).map((s) => {
      const f = db.getFile(s.file_id);
      return {
        file: f?.path || 'unknown',
        line: s.start_line,
        kind: s.kind,
        qualified_name: s.qualified_name,
      };
    }),
  };

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(result, null, 2),
      },
    ],
  };
}

async function symbolReferences(args: Record<string, unknown>, db: DatabaseClient) {
  const repoPath = args.repo_path as string;
  const name = args.name as string;

  const repoInfo = getRepoInfo(repoPath);

  // Find the symbol
  const symbols = db.findSymbolByName(repoInfo.repo_id, name);

  if (symbols.length === 0) {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              name,
              found: false,
              message: `Symbol '${name}' not found. Repository may not be indexed.`,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  // Get references for all matching symbols
  const allReferences = [];
  for (const symbol of symbols) {
    const edges = db.getEdgesToSymbol(symbol.symbol_id);

    for (const edge of edges) {
      if (edge.edge_type === 'reference' || edge.edge_type === 'call') {
        const fromFile = edge.from_file_id ? db.getFile(edge.from_file_id) : null;

        allReferences.push({
          file: fromFile?.path || 'unknown',
          line: edge.line_number || 0,
          edge_type: edge.edge_type,
          symbol_kind: symbol.kind,
          symbol_file: db.getFile(symbol.file_id)?.path || 'unknown',
        });
      }
    }
  }

  const result = {
    repo_id: repoInfo.repo_id,
    name,
    found: true,
    symbol_definitions: symbols.length,
    total_references: allReferences.length,
    references: allReferences.slice(0, 50), // Limit to 50 for display
    truncated: allReferences.length > 50,
  };

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(result, null, 2),
      },
    ],
  };
}

async function symbolGraph(args: Record<string, unknown>, db: DatabaseClient) {
  const repoPath = args.repo_path as string;
  const name = args.name as string;
  const depth = (args.depth as number) || 2;

  const repoInfo = getRepoInfo(repoPath);

  // Find the starting symbol
  const symbols = db.findSymbolByName(repoInfo.repo_id, name);

  if (symbols.length === 0) {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              name,
              found: false,
              message: `Symbol '${name}' not found. Repository may not be indexed.`,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  // Build graph starting from the first matching symbol
  const startSymbol = symbols[0];
  const visited = new Set<number>();
  const nodes: Array<{ id: number; name: string; kind: string; file: string }> = [];
  const edges: Array<{ from: number; to: number; type: string }> = [];

  // BFS traversal
  const queue: Array<{ symbolId: number; currentDepth: number }> = [
    { symbolId: startSymbol.symbol_id, currentDepth: 0 },
  ];

  while (queue.length > 0) {
    const { symbolId, currentDepth } = queue.shift()!;

    if (visited.has(symbolId) || currentDepth > depth) {
      continue;
    }

    visited.add(symbolId);

    // Add node
    const symbol = db.findSymbolByName(repoInfo.repo_id, '').find((s) => s.symbol_id === symbolId);
    if (!symbol) continue;

    const file = db.getFile(symbol.file_id);
    nodes.push({
      id: symbolId,
      name: symbol.qualified_name || symbol.name,
      kind: symbol.kind,
      file: file?.path || 'unknown',
    });

    if (currentDepth < depth) {
      // Get outgoing edges
      const outEdges = db.getEdgesFromSymbol(symbolId);
      for (const edge of outEdges) {
        if (edge.to_symbol_id) {
          edges.push({
            from: symbolId,
            to: edge.to_symbol_id,
            type: edge.edge_type,
          });

          if (!visited.has(edge.to_symbol_id)) {
            queue.push({ symbolId: edge.to_symbol_id, currentDepth: currentDepth + 1 });
          }
        }
      }

      // Get incoming edges
      const inEdges = db.getEdgesToSymbol(symbolId);
      for (const edge of inEdges) {
        if (edge.from_symbol_id && edge.edge_type !== 'reference') {
          // Skip references for graph (too noisy)
          edges.push({
            from: edge.from_symbol_id,
            to: symbolId,
            type: edge.edge_type,
          });

          if (!visited.has(edge.from_symbol_id)) {
            queue.push({ symbolId: edge.from_symbol_id, currentDepth: currentDepth + 1 });
          }
        }
      }
    }
  }

  const result = {
    repo_id: repoInfo.repo_id,
    name,
    found: true,
    depth,
    graph: {
      nodes,
      edges,
      node_count: nodes.length,
      edge_count: edges.length,
    },
  };

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(result, null, 2),
      },
    ],
  };
}
