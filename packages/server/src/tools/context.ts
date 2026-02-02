import { DatabaseClient } from '../storage/db.js';
import { getRepoInfo, getAllTrackedFiles, detectLanguage } from '../repo.js';
import { getIndexerClient } from '../indexer-client.js';
import { execSync } from 'child_process';
import { createInitialIndexer } from '../indexing/initial.js';
import { getLogger } from '../monitoring/logger.js';

export async function handleContextTools(
  toolName: string,
  args: Record<string, unknown>,
  db: DatabaseClient
) {
  switch (toolName) {
    case 'context.bootstrap':
      return await contextBootstrap(args, db);
    case 'context.search':
      return await contextSearch(args, db);
    case 'context.related':
      return await contextRelated(args, db);
    default:
      throw new Error(`Unknown context tool: ${toolName}`);
  }
}

async function contextBootstrap(args: Record<string, unknown>, db: DatabaseClient) {
  const repoPath = args.repo_path as string;
  const repoInfo = getRepoInfo(repoPath);

  // Ensure repo exists in database
  let repo = db.getRepo(repoInfo.repo_id);
  if (!repo) {
    db.insertRepo({
      repo_id: repoInfo.repo_id,
      root_path: repoInfo.root_path,
      origin_url: repoInfo.origin_url,
      last_indexed_commit: null,
      last_indexed_at: null,
      metadata: null,
    });
    repo = db.getRepo(repoInfo.repo_id)!;
  }

  // Get all tracked files (filtered by supported languages)
  const supportedExtensions = [
    'java',
    'py',
    'js',
    'jsx',
    'ts',
    'tsx',
    'html',
    'htm',
    'css',
  ];
  const supportedLanguages = new Set([
    'java',
    'python',
    'javascript',
    'typescript',
    'html',
    'css',
  ]);
  const allFiles = getAllTrackedFiles(repoPath, supportedExtensions);

  // Get file breakdown by language
  const filesByLanguage: Record<string, string[]> = {};
  for (const file of allFiles) {
    const lang = detectLanguage(file);
    if (lang) {
      if (!filesByLanguage[lang]) {
        filesByLanguage[lang] = [];
      }
      filesByLanguage[lang].push(file);
    }
  }

  // Get recent git changes (last 10 commits)
  let recentChanges: Array<{ commit: string; date: string; message: string; files: string[] }> = [];
  try {
    const logOutput = execSync('git log -10 --name-only --pretty=format:"%H|%ai|%s"', {
      cwd: repoPath,
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'ignore'],
    }).trim();

    if (logOutput) {
      const commits = logOutput.split('\n\n');
      for (const commitBlock of commits) {
        const lines = commitBlock.split('\n');
        if (lines.length > 0) {
          const [commit, date, message] = lines[0].split('|');
          const files = lines.slice(1).filter((f) => f.trim().length > 0);
          recentChanges.push({
            commit: commit || '',
            date: date || '',
            message: message || '',
            files: files.filter((f) => {
              const lang = detectLanguage(f);
              return lang && supportedLanguages.has(lang);
            }),
          });
        }
      }
    }
  } catch {
    // Git log failed, continue without recent changes
  }

  // Get top files by recent activity (files changed most in recent commits)
  const fileChangeCount: Record<string, number> = {};
  for (const change of recentChanges) {
    for (const file of change.files) {
      fileChangeCount[file] = (fileChangeCount[file] || 0) + 1;
    }
  }

  const topFilesByActivity = Object.entries(fileChangeCount)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 10)
    .map(([file, count]) => ({ file, changes: count }));

  // Get memory summary if available
  const memories = db.getMemoriesByRepo(repoInfo.repo_id, 10);
  const memoryTypes = memories.reduce(
    (acc, m) => {
      acc[m.type] = (acc[m.type] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>
  );

  // Check indexing status
  const isIndexed = repo.last_indexed_commit !== null;
  const needsReindex = isIndexed && repo.last_indexed_commit !== repoInfo.current_commit;

  // Trigger automatic indexing if needed
  let indexingStatus = 'completed';
  let indexingMessage = '';

  if (!isIndexed) {
    // Repository has never been indexed - trigger initial indexing
    indexingStatus = 'started';
    indexingMessage = 'Initial indexing started in background. This may take a few minutes.';

    const logger = getLogger();
    logger.info('Starting initial indexing for repository', {
      repo_id: repoInfo.repo_id,
      root_path: repoPath,
      files_count: allFiles.length,
    });

    // Start indexing in background (don't await - let it run async)
    const indexerClient = getIndexerClient();
    const initialIndexer = createInitialIndexer(db, indexerClient, repoPath);

    initialIndexer
      .indexRepository()
      .then((result) => {
        logger.info('Initial indexing completed', {
          repo_id: result.repo_id,
          files_indexed: result.files_indexed,
          symbols_extracted: result.symbols_extracted,
          chunks_created: result.chunks_created,
          duration_ms: result.duration_ms,
          errors: result.errors.length,
        });
      })
      .catch((error) => {
        logger.error('Initial indexing failed', error as Error, {
          repo_id: repoInfo.repo_id,
        });
      });
  } else if (needsReindex) {
    // Repository needs re-indexing due to new commits
    indexingStatus = 'needs_reindex';
    indexingMessage = `Repository has new commits since last index. Use incremental indexing to update.`;

    const logger = getLogger();
    logger.info('Repository needs re-indexing', {
      repo_id: repoInfo.repo_id,
      last_indexed: repo.last_indexed_commit,
      current_commit: repoInfo.current_commit,
    });

    // TODO: Trigger incremental indexing
    // const incrementalIndexer = createIncrementalIndexer(db, indexerClient, repoPath);
    // incrementalIndexer.indexChanges(repo.last_indexed_commit);
  } else {
    indexingStatus = 'up_to_date';
    indexingMessage = 'Repository is fully indexed and up to date.';
  }

  // Get top files by graph centrality (if indexed)
  const topFilesByCentrality: Array<{ file: string; centrality: number }> = [];
  let centralityMetrics: any[] = [];
  if (isIndexed && repo.last_indexed_commit) {
    centralityMetrics = db.getTopMetrics(
      repoInfo.repo_id,
      repo.last_indexed_commit,
      'centrality',
      10
    );

    for (const metric of centralityMetrics) {
      const fileId = parseInt(metric.entity_id, 10);
      const file = db.getFile(fileId);
      if (file) {
        topFilesByCentrality.push({
          file: file.path,
          centrality: parseFloat(metric.metric_value.toFixed(3)),
        });
      }
    }
  }


  const result = {
    repo_id: repoInfo.repo_id,
    root_path: repoInfo.root_path,
    current_commit: repoInfo.current_commit,
    is_dirty: repoInfo.is_dirty,
    indexing: {
      is_indexed: isIndexed,
      last_indexed_commit: repo.last_indexed_commit,
      needs_reindex: needsReindex,
      status: indexingStatus,
      message: indexingMessage,
    },
    files: {
      total: allFiles.length,
      by_language: Object.fromEntries(
        Object.entries(filesByLanguage).map(([lang, files]) => [lang, files.length])
      ),
      top_by_activity: topFilesByActivity,
      top_by_centrality: topFilesByCentrality.length > 0
        ? topFilesByCentrality
        : undefined,
      sample_files: allFiles.slice(0, 10),
    },
    recent_activity: {
      commits_count: recentChanges.length,
      recent_commits: recentChanges.slice(0, 5).map((c) => ({
        commit: c.commit.substring(0, 7),
        date: c.date.split(' ')[0],
        message: c.message.substring(0, 80),
        files_changed: c.files.length,
      })),
    },
    memory: {
      total_memories: memories.length,
      by_type: memoryTypes,
    },
    key_insights: isIndexed && topFilesByCentrality.length > 0 && centralityMetrics
      ? {
        most_central_file: topFilesByCentrality[0].file,
        most_active_file: topFilesByActivity.length > 0 ? topFilesByActivity[0].file : null,
        total_connections: centralityMetrics.reduce((sum: number, m: any) => sum + m.metric_value, 0),
      }
      : undefined,
    summary: isIndexed
      ? `Repository is indexed. ${allFiles.length} files tracked across ${Object.keys(filesByLanguage).length} languages. Most central file: ${topFilesByCentrality[0]?.file || 'unknown'}.`
      : `Repository indexing started automatically. ${allFiles.length} files will be processed in background. Semantic search and symbol queries will be available shortly.`,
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

async function contextSearch(args: Record<string, unknown>, _db: DatabaseClient) {
  const repoPath = args.repo_path as string;
  const query = args.query as string;
  const limit = (args.limit as number) || 10;

  const repoInfo = getRepoInfo(repoPath);

  try {
    // Call indexer service for semantic search
    const indexerClient = getIndexerClient();
    const searchResults = await indexerClient.search(repoInfo.repo_id, query, limit);

    if (searchResults.length === 0) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                repo_id: repoInfo.repo_id,
                query,
                found: false,
                message: `No results found for "${query}". Repository may not be indexed with embeddings.`,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    // Format results
    const formattedResults = searchResults.map((result) => ({
      file: result.file_path,
      lines: [result.start_line, result.end_line],
      score: result.score.toFixed(3),
      preview: result.content.substring(0, 200) + (result.content.length > 200 ? '...' : ''),
    }));

    const result = {
      repo_id: repoInfo.repo_id,
      query,
      found: true,
      total_results: searchResults.length,
      results: formattedResults,
    };

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (error) {
    // Indexer service not available or error
    const errorMessage = error instanceof Error ? error.message : String(error);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              query,
              error: true,
              message: `Semantic search failed: ${errorMessage}. Ensure indexer service is running and repository is indexed.`,
            },
            null,
            2
          ),
        },
      ],
    };
  }
}

async function contextRelated(args: Record<string, unknown>, db: DatabaseClient) {
  const repoPath = args.repo_path as string;
  const filePath = args.file_path as string;
  const depth = (args.depth as number) || 1;

  const repoInfo = getRepoInfo(repoPath);

  // Find the file in the database
  const file = db.getFileByPath(repoInfo.repo_id, filePath, repoInfo.current_commit || 'HEAD');

  if (!file) {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              file_path: filePath,
              found: false,
              message: `File '${filePath}' not found in index. Repository may not be indexed.`,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  // BFS graph traversal to find related files
  const visited = new Set<number>();
  const relatedFiles: Array<{
    file: string;
    relation: string;
    distance: number;
    edge_type: string;
  }> = [];

  const queue: Array<{ fileId: number; currentDepth: number }> = [
    { fileId: file.file_id, currentDepth: 0 },
  ];

  while (queue.length > 0) {
    const { fileId, currentDepth } = queue.shift()!;

    if (visited.has(fileId) || currentDepth > depth) {
      continue;
    }

    visited.add(fileId);

    if (currentDepth < depth) {
      // Get outgoing edges (files this file imports/references)
      const outEdges = db.getEdgesByType(repoInfo.repo_id, 'import')
        .concat(db.getEdgesByType(repoInfo.repo_id, 'reference'))
        .concat(db.getEdgesByType(repoInfo.repo_id, 'extends'))
        .filter((e) => e.from_file_id === fileId && e.to_file_id);

      for (const edge of outEdges) {
        if (edge.to_file_id && !visited.has(edge.to_file_id)) {
          const relatedFile = db.getFile(edge.to_file_id);
          if (relatedFile) {
            relatedFiles.push({
              file: relatedFile.path,
              relation: `${filePath} → ${relatedFile.path}`,
              distance: currentDepth + 1,
              edge_type: edge.edge_type,
            });
            queue.push({ fileId: edge.to_file_id, currentDepth: currentDepth + 1 });
          }
        }
      }

      // Get incoming edges (files that import/reference this file)
      const inEdges = db.getEdgesByType(repoInfo.repo_id, 'import')
        .concat(db.getEdgesByType(repoInfo.repo_id, 'reference'))
        .concat(db.getEdgesByType(repoInfo.repo_id, 'extends'))
        .filter((e) => e.to_file_id === fileId && e.from_file_id);

      for (const edge of inEdges) {
        if (edge.from_file_id && !visited.has(edge.from_file_id)) {
          const relatedFile = db.getFile(edge.from_file_id);
          if (relatedFile) {
            relatedFiles.push({
              file: relatedFile.path,
              relation: `${relatedFile.path} → ${filePath}`,
              distance: currentDepth + 1,
              edge_type: edge.edge_type + '_by',
            });
            queue.push({ fileId: edge.from_file_id, currentDepth: currentDepth + 1 });
          }
        }
      }
    }
  }

  // Group by edge type
  const byEdgeType = relatedFiles.reduce(
    (acc, f) => {
      if (!acc[f.edge_type]) {
        acc[f.edge_type] = [];
      }
      acc[f.edge_type].push(f);
      return acc;
    },
    {} as Record<string, typeof relatedFiles>
  );

  const result = {
    repo_id: repoInfo.repo_id,
    file_path: filePath,
    found: true,
    depth,
    total_related: relatedFiles.length,
    related_files: relatedFiles.slice(0, 50), // Limit for display
    by_edge_type: Object.fromEntries(
      Object.entries(byEdgeType).map(([type, files]) => [type, files.length])
    ),
    truncated: relatedFiles.length > 50,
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
