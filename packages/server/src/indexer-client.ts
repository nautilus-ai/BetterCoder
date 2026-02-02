/**
 * HTTP client for communicating with the Python indexer service
 */

export interface Symbol {
  name: string;
  qualified_name?: string;
  kind: string;
  start_line: number;
  end_line: number;
  start_col?: number;
  end_col?: number;
  signature?: string;
  doc_comment?: string;
}

export interface Import {
  import_name: string;
  is_wildcard: boolean;
}

export interface ParseResult {
  repo_id: string;
  file_path: string;
  language: string;
  symbols: Symbol[];
  imports: Import[];
}

export interface CodeChunk {
  start_line: number;
  end_line: number;
  content: string;
  symbol_name?: string;
}

export interface ChunkResult {
  repo_id: string;
  file_path: string;
  chunks: CodeChunk[];
}

export interface GraphMetrics {
  centrality?: Record<number, number>;
  pagerank?: Record<number, number>;
}

export interface SearchResult {
  chunk_id: number;
  content: string;
  file_path: string;
  start_line: number;
  end_line: number;
  score: number;
}

export interface IndexResult {
  repo_id: string;
  file_path: string;
  symbols_count: number;
  chunks_count: number;
  message: string;
}

export class IndexerClientError extends Error {
  constructor(
    message: string,
    public statusCode?: number,
    public originalError?: unknown
  ) {
    super(message);
    this.name = 'IndexerClientError';
  }
}

export class IndexerClient {
  private baseUrl: string;
  private timeout: number;
  private maxRetries: number;

  constructor(
    baseUrl = 'http://127.0.0.1:8765',
    timeout = 30000,
    maxRetries = 3
  ) {
    this.baseUrl = baseUrl;
    this.timeout = timeout;
    this.maxRetries = maxRetries;
  }

  /**
   * Check if indexer service is healthy
   */
  async healthCheck(): Promise<boolean> {
    try {
      const response = await this.fetch('/health');
      return (response as any).status === 'healthy';
    } catch {
      return false;
    }
  }

  /**
   * Parse code and extract symbols
   */
  async parse(
    repo_id: string,
    file_path: string,
    content: string,
    language: string
  ): Promise<ParseResult> {
    return this.post<ParseResult>('/parse', {
      repo_id,
      file_path,
      content,
      language,
    });
  }

  /**
   * Generate embeddings for text chunks
   */
  async embed(texts: string[]): Promise<number[][]> {
    const response = await this.post<{ embeddings: number[][]; dimension: number }>(
      '/embed',
      { texts }
    );
    return response.embeddings;
  }

  /**
   * Store embeddings in FAISS vector index
   */
  async storeEmbeddings(
    repo_id: string,
    chunk_ids: number[],
    embeddings: number[][]
  ): Promise<{ chunks_stored: number; total_vectors: number }> {
    const response = await this.post<{
      repo_id: string;
      chunks_stored: number;
      total_vectors: number;
      message: string;
    }>('/store_embeddings', {
      repo_id,
      chunk_ids,
      embeddings,
    });
    return {
      chunks_stored: response.chunks_stored,
      total_vectors: response.total_vectors,
    };
  }

  /**
   * Semantic code search
   */
  async search(repo_id: string, query: string, limit = 10): Promise<SearchResult[]> {
    const response = await this.post<{ repo_id: string; query: string; results: SearchResult[] }>(
      '/search',
      { repo_id, query, limit }
    );
    return response.results;
  }

  /**
   * Pure vector similarity search (returns IDs only, no database joins)
   */
  async vectorSearch(
    repo_id: string,
    query: string,
    limit = 10
  ): Promise<Array<{ id: number; score: number }>> {
    const response = await this.post<{
      repo_id: string;
      query: string;
      results: Array<{ id: number; score: number }>;
    }>('/vector_search', { repo_id, query, limit });
    return response.results;
  }

  /**
   * Index a file (parse + chunk + embed)
   */
  async indexFile(
    repo_id: string,
    file_path: string,
    content: string,
    language: string,
    commit_hash: string
  ): Promise<IndexResult> {
    return this.post<IndexResult>('/index', {
      repo_id,
      file_path,
      content,
      language,
      commit_hash,
    });
  }

  /**
   * Chunk a file into code chunks
   */
  async chunk(
    repo_id: string,
    file_path: string,
    content: string,
    language: string
  ): Promise<ChunkResult> {
    return this.post<ChunkResult>('/chunk', {
      repo_id,
      file_path,
      content,
      language,
    });
  }

  /**
   * Compute graph metrics for a repository
   */
  async computeGraphMetrics(repo_id: string): Promise<GraphMetrics> {
    return this.post<GraphMetrics>('/graph/metrics', {
      repo_id,
    });
  }

  /**
   * Build reference edges for a file
   */
  async buildReferences(
    repo_id: string,
    file_id: number,
    file_path: string,
    content: string,
    language: string
  ): Promise<{ edges_created: number }> {
    return this.post<{ edges_created: number }>('/graph/build_references', {
      repo_id,
      file_id,
      file_path,
      content,
      language,
    });
  }

  /**
   * Generic POST request with retry logic
   */
  private async post<T>(endpoint: string, body: unknown): Promise<T> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        return await this.fetch<T>(endpoint, {
          method: 'POST',
          body: JSON.stringify(body),
        });
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        // Don't retry on client errors (4xx)
        if (error instanceof IndexerClientError && error.statusCode && error.statusCode < 500) {
          throw error;
        }

        // Wait before retrying (exponential backoff)
        if (attempt < this.maxRetries - 1) {
          const delay = Math.min(1000 * Math.pow(2, attempt), 10000);
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }

    throw new IndexerClientError(
      `Request failed after ${this.maxRetries} attempts: ${lastError?.message}`,
      undefined,
      lastError
    );
  }

  /**
   * Generic fetch with timeout
   */
  private async fetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);

    try {
      const response = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...options.headers,
        },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'Unknown error');
        throw new IndexerClientError(
          `Indexer service error: ${errorText}`,
          response.status
        );
      }

      return (await response.json()) as T;
    } catch (error) {
      clearTimeout(timeoutId);

      if (error instanceof IndexerClientError) {
        throw error;
      }

      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new IndexerClientError(`Request timeout after ${this.timeout}ms`);
        }
        throw new IndexerClientError(`Network error: ${error.message}`, undefined, error);
      }

      throw new IndexerClientError('Unknown error', undefined, error);
    }
  }

  /**
   * Wait for indexer service to be ready
   */
  async waitForReady(maxWaitMs = 30000, intervalMs = 1000): Promise<void> {
    const startTime = Date.now();

    while (Date.now() - startTime < maxWaitMs) {
      if (await this.healthCheck()) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }

    throw new IndexerClientError('Indexer service did not become ready in time');
  }
}

/**
 * Singleton instance
 */
let defaultClient: IndexerClient | null = null;

export function getIndexerClient(baseUrl?: string): IndexerClient {
  if (!defaultClient) {
    defaultClient = new IndexerClient(baseUrl);
  }
  return defaultClient;
}

export function setIndexerClient(client: IndexerClient): void {
  defaultClient = client;
}
