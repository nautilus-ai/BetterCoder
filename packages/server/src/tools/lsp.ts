import { DatabaseClient } from '../storage/db.js';
import { getRepoInfo, detectLanguage } from '../repo.js';
import { getLSPManager } from '../lsp/manager.js';
import { getLSPCache } from '../lsp/cache.js';
import { readFileSync } from 'fs';
import { join } from 'path';

export async function handleLSPTools(
  toolName: string,
  args: Record<string, unknown>,
  db: DatabaseClient
) {
  switch (toolName) {
    case 'lsp.definition':
      return await lspDefinition(args, db);
    case 'lsp.hover':
      return await lspHover(args, db);
    case 'lsp.diagnostics':
      return await lspDiagnostics(args, db);
    default:
      throw new Error(`Unknown LSP tool: ${toolName}`);
  }
}

async function lspDefinition(args: Record<string, unknown>, db: DatabaseClient) {
  const repoPath = args.repo_path as string;
  const filePath = args.file_path as string;
  const line = args.line as number;
  const character = args.character as number;

  const repoInfo = getRepoInfo(repoPath);
  const fullPath = join(repoPath, filePath);

  try {
    // Read file content
    const content = readFileSync(fullPath, 'utf-8');

    // Detect language
    const language = detectLanguage(filePath);
    if (!language || !['java', 'python'].includes(language)) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                repo_id: repoInfo.repo_id,
                file_path: filePath,
                error: `Language ${language} not supported for LSP`,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    // Check cache
    const cache = getLSPCache(db);
    const cached = cache.get(repoInfo.repo_id, filePath, content, 'definition', { line, character });

    if (cached) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                repo_id: repoInfo.repo_id,
                file_path: filePath,
                position: { line, character },
                definition: cached,
                cached: true,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    // Get LSP server
    const manager = getLSPManager();
    const server = await manager.getServer(language, repoPath);

    // Call LSP server
    const uri = `file://${fullPath}`;
    const locations = await server.gotoDefinition(uri, { line, character });

    // Cache the result
    cache.set(repoInfo.repo_id, filePath, content, 'definition', locations, { line, character });

    // Format results
    const definitions = locations.map((loc) => ({
      file: loc.uri.replace('file://', ''),
      range: loc.range,
    }));

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              file_path: filePath,
              position: { line, character },
              definition: definitions,
              cached: false,
            },
            null,
            2
          ),
        },
      ],
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              file_path: filePath,
              position: { line, character },
              error: errorMessage,
              message: 'LSP definition lookup failed',
            },
            null,
            2
          ),
        },
      ],
    };
  }
}

async function lspHover(args: Record<string, unknown>, db: DatabaseClient) {
  const repoPath = args.repo_path as string;
  const filePath = args.file_path as string;
  const line = args.line as number;
  const character = args.character as number;

  const repoInfo = getRepoInfo(repoPath);
  const fullPath = join(repoPath, filePath);

  try {
    // Read file content
    const content = readFileSync(fullPath, 'utf-8');

    // Detect language
    const language = detectLanguage(filePath);
    if (!language || !['java', 'python'].includes(language)) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                repo_id: repoInfo.repo_id,
                file_path: filePath,
                error: `Language ${language} not supported for LSP`,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    // Check cache
    const cache = getLSPCache(db);
    const cached = cache.get(repoInfo.repo_id, filePath, content, 'hover', { line, character });

    if (cached) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                repo_id: repoInfo.repo_id,
                file_path: filePath,
                position: { line, character },
                hover: cached,
                cached: true,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    // Get LSP server
    const manager = getLSPManager();
    const server = await manager.getServer(language, repoPath);

    // Call LSP server
    const uri = `file://${fullPath}`;
    const hoverInfo = await server.hover(uri, { line, character });

    // Cache the result
    cache.set(repoInfo.repo_id, filePath, content, 'hover', hoverInfo, { line, character });

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              file_path: filePath,
              position: { line, character },
              hover: hoverInfo,
              cached: false,
            },
            null,
            2
          ),
        },
      ],
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              file_path: filePath,
              position: { line, character },
              error: errorMessage,
              message: 'LSP hover lookup failed',
            },
            null,
            2
          ),
        },
      ],
    };
  }
}

async function lspDiagnostics(args: Record<string, unknown>, db: DatabaseClient) {
  const repoPath = args.repo_path as string;
  const filePath = args.file_path as string;

  const repoInfo = getRepoInfo(repoPath);
  const fullPath = join(repoPath, filePath);

  try {
    // Detect language
    const language = detectLanguage(filePath);
    if (!language || !['java', 'python'].includes(language)) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                repo_id: repoInfo.repo_id,
                file_path: filePath,
                error: `Language ${language} not supported for LSP`,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    // Get LSP server
    const manager = getLSPManager();
    const server = await manager.getServer(language, repoPath);

    // Diagnostics are pushed by the server, not pulled
    // For now, return a message indicating this
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              file_path: filePath,
              message: 'Diagnostics are push-based. LSP server will send diagnostics asynchronously.',
              note: 'Consider implementing a diagnostics listener in future versions',
            },
            null,
            2
          ),
        },
      ],
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              file_path: filePath,
              error: errorMessage,
              message: 'LSP diagnostics lookup failed',
            },
            null,
            2
          ),
        },
      ],
    };
  }
}
