import { DatabaseClient } from '../storage/db.js';
import { getRepoInfo } from '../repo.js';
import { getIndexerClient } from '../indexer-client.js';
import {
  checkMemoryStaleness,
  adjustScoreForStaleness,
} from '../memory-staleness.js';

export async function handleMemoryTools(
  toolName: string,
  args: Record<string, unknown>,
  db: DatabaseClient
) {
  switch (toolName) {
    case 'memory.upsert':
      return await memoryUpsert(args, db);
    case 'memory.search':
      return await memorySearch(args, db);
    case 'memory.summarize':
      return await memorySummarize(args, db);
    default:
      throw new Error(`Unknown memory tool: ${toolName}`);
  }
}

async function memoryUpsert(args: Record<string, unknown>, db: DatabaseClient) {
  const repoPath = args.repo_path as string;
  const content = args.content as string;
  const type = args.type as string;
  const fileRefs = (args.file_refs as string[]) || [];
  const sessionId = (args.session_id as string) || null;

  const repoInfo = getRepoInfo(repoPath);

  // Generate embedding for memory content and store to FAISS
  let embeddingId: string | null = null;
  let embedding: number[] | null = null;

  try {
    const indexerClient = getIndexerClient();
    const embeddings = await indexerClient.embed([content]);

    if (embeddings.length > 0) {
      embedding = embeddings[0];
      // Store embedding in database
      const embeddingIdNum = db.insertEmbedding({
        repo_id: repoInfo.repo_id,
        embedding: JSON.stringify(embeddings[0]),
      });
      embeddingId = embeddingIdNum.toString();
    }
  } catch (error) {
    // Indexer service not available - continue without embedding
    console.warn('Failed to generate embedding for memory:', error);
  }

  // Store memory in database (embedding_id not needed - memory_id serves as identifier in FAISS)
  const memoryId = db.insertMemory({
    repo_id: repoInfo.repo_id,
    commit_hash: repoInfo.current_commit || 'dirty',
    session_id: sessionId,
    type,
    content,
    embedding_id: null, // Not storing embedding in SQLite, only in FAISS
    file_refs: JSON.stringify(fileRefs),
    metadata: JSON.stringify({
      word_count: content.split(/\s+/).length,
      has_embedding: embedding !== null,
    }),
  });

  // Store embedding to FAISS vector index (memory-specific collection)
  let faissStored = false;
  if (embedding) {
    try {
      const indexerClient = getIndexerClient();
      // Use "memory:{repo_id}" as the repo_id to keep memories separate from code chunks
      const memoryRepoId = `memory:${repoInfo.repo_id}`;

      await indexerClient.storeEmbeddings(memoryRepoId, [memoryId], [embedding]);
      faissStored = true;
    } catch (error) {
      console.warn('Failed to store memory embedding to FAISS:', error);
      // Continue - memory is still in database, just not in FAISS
    }
  }

  const result = {
    memory_id: memoryId,
    repo_id: repoInfo.repo_id,
    commit_hash: repoInfo.current_commit || 'dirty',
    type,
    content_length: content.length,
    file_refs_count: fileRefs.length,
    has_embedding: faissStored,
    message: faissStored
      ? 'Memory stored successfully with embedding'
      : 'Memory stored (embedding generation failed)',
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

async function memorySearch(args: Record<string, unknown>, db: DatabaseClient) {
  const repoPath = args.repo_path as string;
  const query = args.query as string;
  const limit = (args.limit as number) || 10;

  const repoInfo = getRepoInfo(repoPath);

  // Get all memories for this repo
  const allMemories = db.getMemoriesByRepo(repoInfo.repo_id, 100);

  if (allMemories.length === 0) {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              query,
              found: false,
              message: 'No memories found for this repository',
            },
            null,
            2
          ),
        },
      ],
    };
  }

  try {
    // Use FAISS vector search for fast semantic search
    const indexerClient = getIndexerClient();
    const memoryRepoId = `memory:${repoInfo.repo_id}`;

    // Search FAISS index (much faster than re-embedding all memories)
    const vectorResults = await indexerClient.vectorSearch(memoryRepoId, query, limit * 2);

    if (vectorResults.length === 0) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                repo_id: repoInfo.repo_id,
                query,
                found: false,
                message: 'No memories found matching the query',
              },
              null,
              2
            ),
          },
        ],
      };
    }

    // Fetch memories from database using the IDs from vector search
    const memoryIds = vectorResults.map((r) => r.id);
    const memories = memoryIds
      .map((id) => allMemories.find((m) => m.memory_id === id))
      .filter((m) => m !== undefined) as typeof allMemories;

    // Score and adjust for staleness
    type ScoredMemory = {
      memory: typeof allMemories[0];
      similarity: number;
      adjusted_score: number;
    };

    const scoredMemories: ScoredMemory[] = memories.map((memory) => {
      // Get the vector search score
      const vectorResult = vectorResults.find((r) => r.id === memory.memory_id);
      const similarity = vectorResult?.score || 0;

      // Check staleness
      const staleness = checkMemoryStaleness(
        memory,
        repoPath,
        repoInfo.current_commit || 'HEAD'
      );

      // Adjust score based on staleness
      const adjustedScore = adjustScoreForStaleness(similarity, staleness, 0.5);

      return {
        memory,
        similarity,
        adjusted_score: adjustedScore,
      };
    });

    // Sort by adjusted score and take top results
    scoredMemories.sort((a, b) => b.adjusted_score - a.adjusted_score);
    const topResults = scoredMemories.slice(0, limit);

    // Format results
    const results = topResults.map((scored) => {
      const staleness = checkMemoryStaleness(
        scored.memory,
        repoPath,
        repoInfo.current_commit || 'HEAD'
      );

      return {
        memory_id: scored.memory.memory_id,
        content: scored.memory.content,
        type: scored.memory.type,
        commit_hash: scored.memory.commit_hash,
        session_id: scored.memory.session_id,
        created_at: new Date(scored.memory.created_at * 1000).toISOString(),
        similarity_score: scored.similarity.toFixed(3),
        adjusted_score: scored.adjusted_score.toFixed(3),
        staleness: {
          is_stale: staleness.is_stale,
          stale_files: staleness.stale_files,
          staleness_score: staleness.staleness_score.toFixed(2),
        },
        file_refs: scored.memory.file_refs ? JSON.parse(scored.memory.file_refs) : [],
      };
    });

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              query,
              found: true,
              total_memories: allMemories.length,
              results,
            },
            null,
            2
          ),
        },
      ],
    };
  } catch (error) {
    // Fallback: simple text-based search without embeddings
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.warn('Semantic memory search failed, using fallback:', errorMessage);

    // Simple keyword match
    const keywords = query.toLowerCase().split(/\s+/);
    const matchedMemories = allMemories
      .filter((m) => {
        const content = m.content.toLowerCase();
        return keywords.some((keyword) => content.includes(keyword));
      })
      .slice(0, limit);

    const results = matchedMemories.map((m) => {
      const staleness = checkMemoryStaleness(
        m,
        repoPath,
        repoInfo.current_commit || 'HEAD'
      );

      return {
        memory_id: m.memory_id,
        content: m.content,
        type: m.type,
        commit_hash: m.commit_hash,
        created_at: new Date(m.created_at * 1000).toISOString(),
        staleness: {
          is_stale: staleness.is_stale,
          stale_files: staleness.stale_files,
        },
      };
    });

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              query,
              found: true,
              fallback_mode: true,
              message: 'Using keyword search (semantic search unavailable)',
              results,
            },
            null,
            2
          ),
        },
      ],
    };
  }
}

async function memorySummarize(args: Record<string, unknown>, db: DatabaseClient) {
  const repoPath = args.repo_path as string;
  const repoInfo = getRepoInfo(repoPath);

  // Get all memories
  const allMemories = db.getMemoriesByRepo(repoInfo.repo_id, 100);

  if (allMemories.length === 0) {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              repo_id: repoInfo.repo_id,
              current_commit: repoInfo.current_commit,
              found: false,
              message: 'No memories found for this repository',
            },
            null,
            2
          ),
        },
      ],
    };
  }

  // Check staleness for all memories
  const memoriesWithStaleness = allMemories.map((memory) => ({
    ...memory,
    staleness: checkMemoryStaleness(memory, repoPath, repoInfo.current_commit || 'HEAD'),
  }));

  // Filter fresh memories (staleness < 0.5)
  const freshMemories = memoriesWithStaleness.filter((m) => m.staleness.staleness_score < 0.5);

  // Group by type
  const byType = {
    decision: freshMemories.filter((m) => m.type === 'decision'),
    summary: freshMemories.filter((m) => m.type === 'summary'),
    conversation: freshMemories.filter((m) => m.type === 'conversation'),
    task: freshMemories.filter((m) => m.type === 'task'),
  };

  // Get recent decisions (most important)
  const recentDecisions = byType.decision.slice(0, 10).map((m) => ({
    content: m.content,
    commit: m.commit_hash.substring(0, 7),
    created: new Date(m.created_at * 1000).toISOString().split('T')[0],
  }));

  // Get key tasks
  const recentTasks = byType.task.slice(0, 5).map((m) => ({
    content: m.content,
    created: new Date(m.created_at * 1000).toISOString().split('T')[0],
  }));

  // Aggregate file references
  const allFileRefs = new Set<string>();
  for (const memory of freshMemories) {
    if (memory.file_refs) {
      const refs = JSON.parse(memory.file_refs);
      refs.forEach((ref: string) => allFileRefs.add(ref));
    }
  }

  // Session analysis
  const sessions = new Map<string, number>();
  for (const memory of freshMemories) {
    if (memory.session_id) {
      sessions.set(memory.session_id, (sessions.get(memory.session_id) || 0) + 1);
    }
  }

  // Time-based analysis
  const now = Date.now() / 1000;
  const last24h = freshMemories.filter((m) => now - m.created_at < 24 * 60 * 60);
  const lastWeek = freshMemories.filter((m) => now - m.created_at < 7 * 24 * 60 * 60);

  // Create summary
  const summary = {
    repo_id: repoInfo.repo_id,
    current_commit: repoInfo.current_commit,
    summary_generated_at: new Date().toISOString(),

    memory_stats: {
      total_memories: allMemories.length,
      fresh_memories: freshMemories.length,
      stale_memories: allMemories.length - freshMemories.length,
      by_type: {
        decisions: byType.decision.length,
        summaries: byType.summary.length,
        conversations: byType.conversation.length,
        tasks: byType.task.length,
      },
      by_recency: {
        last_24h: last24h.length,
        last_week: lastWeek.length,
      },
    },

    key_decisions: recentDecisions,

    active_tasks: recentTasks,

    frequently_referenced_files: Array.from(allFileRefs).slice(0, 10),

    session_count: sessions.size,

    context_summary:
      recentDecisions.length > 0
        ? `${recentDecisions.length} decisions made, ${byType.task.length} tasks tracked, ${allFileRefs.size} files frequently referenced.`
        : 'No significant context available yet.',
  };

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(summary, null, 2),
      },
    ],
  };
}
