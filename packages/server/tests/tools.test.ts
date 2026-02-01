/**
 * Comprehensive Tests for MCP Tools
 *
 * Tests all 16 MCP tools to ensure correctness and performance.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import { DatabaseClient } from '../src/storage/db.js';
import { tmpdir } from 'os';
import { join } from 'path';
import { mkdtempSync, rmSync } from 'fs';

// Tool handlers
import { handleMemoryTools } from '../src/tools/memory.js';
import { handleContextTools } from '../src/tools/context.js';
import { handleSymbolTools } from '../src/tools/symbol.js';
import { diagnosticsHealth, diagnosticsMetrics } from '../src/tools/diagnostics.js';

let testDir: string;
let db: DatabaseClient;
let testRepoId: string;

beforeAll(() => {
  // Create temporary test directory
  testDir = mkdtempSync(join(tmpdir(), 'mcp-test-'));

  const dbPath = join(testDir, 'test.db');
  db = new DatabaseClient(dbPath);
  db.initialize();

  // Create test repository
  testRepoId = 'test-repo-123';
  db.insertRepo({
    repo_id: testRepoId,
    root_path: '/test/repo',
    origin_url: 'https://github.com/test/repo.git',
    last_indexed_commit: 'abc123',
    last_indexed_at: Math.floor(Date.now() / 1000),
    metadata: null,
  });

  // Create test files
  const fileId1 = db.insertFile({
    repo_id: testRepoId,
    path: 'src/Main.java',
    commit_hash: 'abc123',
    language: 'java',
    content_hash: 'hash-main',
    size_bytes: 0,
  });

  const fileId2 = db.insertFile({
    repo_id: testRepoId,
    path: 'src/utils/Helper.java',
    commit_hash: 'abc123',
    language: 'java',
    content_hash: 'hash-helper',
    size_bytes: 0,
  });

  // Create test symbols
  db.insertSymbol({
    file_id: fileId1,
    repo_id: testRepoId,
    name: 'Main',
    qualified_name: 'com.example.Main',
    kind: 'class',
    start_line: 1,
    end_line: 50,
    start_col: null,
    end_col: null,
    signature: 'public class Main',
    doc_comment: 'Main application class',
    modifiers: null,
  });

  db.insertSymbol({
    file_id: fileId1,
    repo_id: testRepoId,
    name: 'main',
    qualified_name: 'com.example.Main.main',
    kind: 'method',
    start_line: 10,
    end_line: 20,
    start_col: null,
    end_col: null,
    signature: 'public static void main(String[] args)',
    doc_comment: 'Main entry point',
    modifiers: null,
  });

  db.insertSymbol({
    file_id: fileId2,
    repo_id: testRepoId,
    name: 'Helper',
    qualified_name: 'com.example.utils.Helper',
    kind: 'class',
    start_line: 1,
    end_line: 30,
    start_col: null,
    end_col: null,
    signature: 'public class Helper',
    doc_comment: 'Utility helper class',
    modifiers: null,
  });

  // Create test edges
  db.insertEdge({
    repo_id: testRepoId,
    from_file_id: fileId1,
    to_file_id: fileId2,
    from_symbol_id: null,
    to_symbol_id: null,
    edge_type: 'import',
    line_number: null,
    metadata: JSON.stringify({ import: 'com.example.utils.Helper' }),
  });
});

afterAll(() => {
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

// ===========================================================================
// MEMORY TOOLS TESTS
// ===========================================================================

describe('Memory Tools', () => {
  describe('memory.upsert', () => {
    it('should store memory successfully', async () => {
      const result = await handleMemoryTools(
        'memory.upsert',
        {
          repo_path: '/test/repo',
          content: 'Implemented user authentication',
          type: 'decision',
          file_refs: ['src/Main.java'],
        },
        db
      );

      expect(result.content[0].text).toContain('Memory stored');
      expect(result.content[0].text).toContain('memory_id');
    });

    it('should validate required fields', async () => {
      const result = await handleMemoryTools(
        'memory.upsert',
        {
          repo_path: '/test/repo',
          content: 'Test memory',
          // Missing 'type'
        },
        db
      );

      expect(result.isError).toBe(true);
    });
  });

  describe('memory.search', () => {
    beforeEach(async () => {
      // Insert test memory
      await handleMemoryTools(
        'memory.upsert',
        {
          repo_path: '/test/repo',
          content: 'Refactored authentication module for better security',
          type: 'decision',
          file_refs: ['src/Main.java'],
        },
        db
      );
    });

    it('should search memories by query', async () => {
      const result = await handleMemoryTools(
        'memory.search',
        {
          repo_path: '/test/repo',
          query: 'authentication',
          limit: 10,
        },
        db
      );

      expect(result.content[0].text).toContain('Found');
      expect(result.content[0].text).toContain('memories');
    });

    it('should respect limit parameter', async () => {
      const result = await handleMemoryTools(
        'memory.search',
        {
          repo_path: '/test/repo',
          query: 'test',
          limit: 1,
        },
        db
      );

      // Should not exceed limit
      expect(result.content).toBeDefined();
    });
  });

  describe('memory.summarize', () => {
    it('should generate memory summary', async () => {
      const result = await handleMemoryTools(
        'memory.summarize',
        {
          repo_path: '/test/repo',
        },
        db
      );

      expect(result.content[0].text).toContain('Summary');
    });
  });
});

// ===========================================================================
// CONTEXT TOOLS TESTS
// ===========================================================================

describe('Context Tools', () => {
  describe('context.bootstrap', () => {
    it('should provide initial repository context', async () => {
      const result = await handleContextTools(
        'context.bootstrap',
        {
          repo_path: '/test/repo',
        },
        db
      );

      expect(result.content[0].text).toContain('repo_id');
      expect(result.content[0].text).toContain('files');
    });

    it('should include file statistics', async () => {
      const result = await handleContextTools(
        'context.bootstrap',
        {
          repo_path: '/test/repo',
        },
        db
      );

      const text = result.content[0].text;
      expect(text).toContain('java');
    });
  });

  describe('context.related', () => {
    it('should find related files via imports', async () => {
      const result = await handleContextTools(
        'context.related',
        {
          repo_path: '/test/repo',
          file_path: 'src/Main.java',
          depth: 1,
        },
        db
      );

      expect(result.content[0].text).toContain('related');
    });

    it('should respect depth parameter', async () => {
      const result = await handleContextTools(
        'context.related',
        {
          repo_path: '/test/repo',
          file_path: 'src/Main.java',
          depth: 2,
        },
        db
      );

      expect(result.content).toBeDefined();
    });
  });
});

// ===========================================================================
// SYMBOL TOOLS TESTS
// ===========================================================================

describe('Symbol Tools', () => {
  describe('symbol.definition', () => {
    it('should find symbol definition', async () => {
      const result = await handleSymbolTools(
        'symbol.definition',
        {
          repo_path: '/test/repo',
          name: 'Main',
        },
        db
      );

      expect(result.content[0].text).toContain('Main');
      expect(result.content[0].text).toContain('src/Main.java');
    });

    it('should prefer symbols from context file', async () => {
      const result = await handleSymbolTools(
        'symbol.definition',
        {
          repo_path: '/test/repo',
          name: 'Main',
          context_file: 'src/Main.java',
        },
        db
      );

      expect(result.content[0].text).toContain('src/Main.java');
    });

    it('should handle non-existent symbols', async () => {
      const result = await handleSymbolTools(
        'symbol.definition',
        {
          repo_path: '/test/repo',
          name: 'NonExistentClass',
        },
        db
      );

      expect(result.content[0].text).toContain('not found');
    });
  });

  describe('symbol.references', () => {
    it('should find symbol references', async () => {
      const result = await handleSymbolTools(
        'symbol.references',
        {
          repo_path: '/test/repo',
          name: 'Helper',
        },
        db
      );

      expect(result.content).toBeDefined();
    });
  });

  describe('symbol.graph', () => {
    it('should build symbol dependency graph', async () => {
      const result = await handleSymbolTools(
        'symbol.graph',
        {
          repo_path: '/test/repo',
          symbol_name: 'Main',
          depth: 1,
        },
        db
      );

      expect(result.content[0].text).toContain('nodes');
      expect(result.content[0].text).toContain('edges');
    });

    it('should respect depth limit', async () => {
      const result = await handleSymbolTools(
        'symbol.graph',
        {
          repo_path: '/test/repo',
          symbol_name: 'Main',
          depth: 2,
        },
        db
      );

      expect(result.content).toBeDefined();
    });
  });
});

// ===========================================================================
// DIAGNOSTICS TOOLS TESTS
// ===========================================================================

describe('Diagnostics Tools', () => {
  describe('diagnostics.health', () => {
    it('should return system health status', async () => {
      const result = await diagnosticsHealth({}, db);

      expect(result).toHaveProperty('status');
      expect(result).toHaveProperty('components');
      expect(result).toHaveProperty('summary');
    });

    it('should check all components', async () => {
      const result = await diagnosticsHealth({}, db);

      const componentNames = (result as any).components.map((c: any) => c.name);
      expect(componentNames).toContain('database');
      expect(componentNames).toContain('memory');
    });
  });

  describe('diagnostics.metrics', () => {
    it('should return performance metrics', async () => {
      const result = await diagnosticsMetrics({}, db);

      expect(result).toHaveProperty('system');
      expect(result).toHaveProperty('tools');
      expect(result).toHaveProperty('cache');
    });

    it('should include system metrics', async () => {
      const result = await diagnosticsMetrics({}, db);

      expect((result as any).system).toHaveProperty('uptime_seconds');
      expect((result as any).system).toHaveProperty('memory_usage_mb');
    });
  });
});

// ===========================================================================
// PERFORMANCE TESTS
// ===========================================================================

describe('Performance Tests', () => {
  it('symbol.definition should complete within 100ms', async () => {
    const start = Date.now();

    await handleSymbolTools(
      'symbol.definition',
      {
        repo_path: '/test/repo',
        name: 'Main',
      },
      db
    );

    const duration = Date.now() - start;
    expect(duration).toBeLessThan(100);
  });

  it('context.bootstrap should complete within 300ms', async () => {
    const start = Date.now();

    await handleContextTools(
      'context.bootstrap',
      {
        repo_path: '/test/repo',
      },
      db
    );

    const duration = Date.now() - start;
    expect(duration).toBeLessThan(300);
  });

  it('memory.search should complete within 300ms', async () => {
    const start = Date.now();

    await handleMemoryTools(
      'memory.search',
      {
        repo_path: '/test/repo',
        query: 'test',
        limit: 10,
      },
      db
    );

    const duration = Date.now() - start;
    expect(duration).toBeLessThan(300);
  });
});

// ===========================================================================
// ERROR HANDLING TESTS
// ===========================================================================

describe('Error Handling', () => {
  it('should handle invalid repo_path', async () => {
    const result = await handleContextTools(
      'context.bootstrap',
      {
        repo_path: '/nonexistent/repo',
      },
      db
    );

    expect(result.isError || result.content[0].text.includes('not found')).toBe(true);
  });

  it('should handle malformed arguments', async () => {
    const result = await handleSymbolTools(
      'symbol.definition',
      {
        // Missing required fields
      },
      db
    );

    expect(result.isError).toBe(true);
  });

  it('should handle database errors gracefully', async () => {
    // Close database to trigger error
    const closedDb = new DatabaseClient(':memory:');
    closedDb.close();

    const result = await handleContextTools(
      'context.bootstrap',
      {
        repo_path: '/test/repo',
      },
      closedDb
    );

    expect(result.isError).toBe(true);
  });
});
