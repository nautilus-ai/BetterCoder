/**
 * End-to-End Agent Workflow Tests
 *
 * Tests realistic agent workflows using multiple tools in sequence.
 */

import { describe, it, expect, beforeAll } from '@jest/globals';
import { DatabaseClient } from '../src/storage/db.js';
import { handleMemoryTools } from '../src/tools/memory.js';
import { handleContextTools } from '../src/tools/context.js';
import { handleSymbolTools } from '../src/tools/symbol.js';
import { tmpdir } from 'os';
import { join } from 'path';
import { mkdtempSync } from 'fs';

let testDir: string;
let db: DatabaseClient;

beforeAll(() => {
  testDir = mkdtempSync(join(tmpdir(), 'mcp-e2e-'));
  const dbPath = join(testDir, 'test.db');
  db = new DatabaseClient(dbPath);
  db.initialize();

  // Set up test repository with realistic data
  const repoId = 'test-repo-e2e';
  db.insertRepo({
    repo_id: repoId,
    root_path: '/test/app',
    origin_url: 'https://github.com/test/app.git',
    last_indexed_commit: 'abc123',
    last_indexed_at: Math.floor(Date.now() / 1000),
    metadata: null,
  });

  // Create realistic file structure
  const files = [
    { path: 'src/main/java/com/app/Application.java', lang: 'java' },
    { path: 'src/main/java/com/app/controller/UserController.java', lang: 'java' },
    { path: 'src/main/java/com/app/service/UserService.java', lang: 'java' },
    { path: 'src/main/java/com/app/model/User.java', lang: 'java' },
    { path: 'src/test/java/com/app/UserServiceTest.java', lang: 'java' },
  ];

  const fileIds: Record<string, number> = {};

  for (const file of files) {
    const fileId = db.insertFile({
      repo_id: repoId,
      path: file.path,
      commit_hash: 'abc123',
      language: file.lang,
      content_hash: `hash-${file.path}`,
      size_bytes: 0,
    });
    fileIds[file.path] = fileId;
  }

  // Create symbols for each file
  // Application.java
  db.insertSymbol({
    file_id: fileIds['src/main/java/com/app/Application.java'],
    repo_id: repoId,
    name: 'Application',
    qualified_name: 'com.app.Application',
    kind: 'class',
    start_line: 5,
    end_line: 15,
    start_col: null,
    end_col: null,
    signature: 'public class Application',
    doc_comment: 'Main application class',
    modifiers: null,
  });

  // UserController.java
  db.insertSymbol({
    file_id: fileIds['src/main/java/com/app/controller/UserController.java'],
    repo_id: repoId,
    name: 'UserController',
    qualified_name: 'com.app.controller.UserController',
    kind: 'class',
    start_line: 10,
    end_line: 50,
    start_col: null,
    end_col: null,
    signature: '@RestController public class UserController',
    doc_comment: 'REST controller for user operations',
    modifiers: null,
  });

  db.insertSymbol({
    file_id: fileIds['src/main/java/com/app/controller/UserController.java'],
    repo_id: repoId,
    name: 'createUser',
    qualified_name: 'com.app.controller.UserController.createUser',
    kind: 'method',
    start_line: 20,
    end_line: 30,
    start_col: null,
    end_col: null,
    signature: 'public User createUser(UserDTO dto)',
    doc_comment: 'Creates a new user',
    modifiers: null,
  });

  // UserService.java
  db.insertSymbol({
    file_id: fileIds['src/main/java/com/app/service/UserService.java'],
    repo_id: repoId,
    name: 'UserService',
    qualified_name: 'com.app.service.UserService',
    kind: 'class',
    start_line: 8,
    end_line: 40,
    start_col: null,
    end_col: null,
    signature: '@Service public class UserService',
    doc_comment: 'Service layer for user management',
    modifiers: null,
  });

  // User.java
  db.insertSymbol({
    file_id: fileIds['src/main/java/com/app/model/User.java'],
    repo_id: repoId,
    name: 'User',
    qualified_name: 'com.app.model.User',
    kind: 'class',
    start_line: 5,
    end_line: 25,
    start_col: null,
    end_col: null,
    signature: '@Entity public class User',
    doc_comment: 'User entity model',
    modifiers: null,
  });

  // Create edges (imports/dependencies)
  db.insertEdge({
    repo_id: repoId,
    from_file_id: fileIds['src/main/java/com/app/controller/UserController.java'],
    to_file_id: fileIds['src/main/java/com/app/service/UserService.java'],
    from_symbol_id: null,
    to_symbol_id: null,
    edge_type: 'import',
    line_number: null,
    metadata: JSON.stringify({ import: 'com.app.service.UserService' }),
  });

  db.insertEdge({
    repo_id: repoId,
    from_file_id: fileIds['src/main/java/com/app/service/UserService.java'],
    to_file_id: fileIds['src/main/java/com/app/model/User.java'],
    from_symbol_id: null,
    to_symbol_id: null,
    edge_type: 'import',
    line_number: null,
    metadata: JSON.stringify({ import: 'com.app.model.User' }),
  });
});

// ===========================================================================
// WORKFLOW 1: New Session Onboarding
// ===========================================================================

describe('Workflow: New Session Onboarding', () => {
  it('should bootstrap repository context for new agent session', async () => {
    // Step 1: Get initial context
    const bootstrap = await handleContextTools(
      'context.bootstrap',
      {
        repo_path: '/test/app',
      },
      db
    );

    expect(bootstrap.content[0].text).toContain('repo_id');
    expect(bootstrap.content[0].text).toContain('files');

    // Step 2: Check for existing memories
    const memories = await handleMemoryTools(
      'memory.search',
      {
        repo_path: '/test/app',
        query: 'architecture',
        limit: 5,
      },
      db
    );

    expect(memories.content).toBeDefined();

    // Step 3: Get memory summary
    const summary = await handleMemoryTools(
      'memory.summarize',
      {
        repo_path: '/test/app',
      },
      db
    );

    expect(summary.content[0].text).toContain('Summary');
  });
});

// ===========================================================================
// WORKFLOW 2: Feature Implementation
// ===========================================================================

describe('Workflow: Feature Implementation', () => {
  it('should implement a new feature with full context', async () => {
    // Agent task: "Add email field to User model"

    // Step 1: Find the User class
    const userDef = await handleSymbolTools(
      'symbol.definition',
      {
        repo_path: '/test/app',
        name: 'User',
      },
      db
    );

    expect(userDef.content[0].text).toContain('User');
    expect(userDef.content[0].text).toContain('src/main/java/com/app/model/User.java');

    // Step 2: Find what depends on User
    const userRefs = await handleSymbolTools(
      'symbol.references',
      {
        repo_path: '/test/app',
        name: 'User',
      },
      db
    );

    expect(userRefs.content).toBeDefined();

    // Step 3: Check related files
    const relatedFiles = await handleContextTools(
      'context.related',
      {
        repo_path: '/test/app',
        file_path: 'src/main/java/com/app/model/User.java',
        depth: 2,
      },
      db
    );

    expect(relatedFiles.content[0].text).toContain('related');

    // Step 4: Store decision
    const decision = await handleMemoryTools(
      'memory.upsert',
      {
        repo_path: '/test/app',
        content: 'Added email field to User model with validation',
        type: 'decision',
        file_refs: ['src/main/java/com/app/model/User.java'],
        session_id: 'feature-123',
      },
      db
    );

    expect(decision.content[0].text).toContain('Memory stored');
  });
});

// ===========================================================================
// WORKFLOW 3: Bug Investigation
// ===========================================================================

describe('Workflow: Bug Investigation', () => {
  it('should investigate a bug using symbol navigation', async () => {
    // Agent task: "Debug user creation failing"

    // Step 1: Find the createUser method
    const createUserDef = await handleSymbolTools(
      'symbol.definition',
      {
        repo_path: '/test/app',
        name: 'createUser',
      },
      db
    );

    expect(createUserDef.content[0].text).toContain('createUser');

    // Step 2: Build dependency graph
    const graph = await handleSymbolTools(
      'symbol.graph',
      {
        repo_path: '/test/app',
        symbol_name: 'createUser',
        depth: 2,
      },
      db
    );

    expect(graph.content[0].text).toContain('nodes');
    expect(graph.content[0].text).toContain('edges');

    // Step 3: Find UserService (called by createUser)
    const serviceDef = await handleSymbolTools(
      'symbol.definition',
      {
        repo_path: '/test/app',
        name: 'UserService',
      },
      db
    );

    expect(serviceDef.content[0].text).toContain('UserService');

    // Step 4: Store findings
    const findings = await handleMemoryTools(
      'memory.upsert',
      {
        repo_path: '/test/app',
        content: 'Bug found: UserService validation not checking for duplicate emails',
        type: 'conversation',
        file_refs: [
          'src/main/java/com/app/service/UserService.java',
          'src/main/java/com/app/controller/UserController.java',
        ],
      },
      db
    );

    expect(findings.content[0].text).toContain('Memory stored');
  });
});

// ===========================================================================
// WORKFLOW 4: Code Review
// ===========================================================================

describe('Workflow: Code Review', () => {
  it('should review code changes using related files', async () => {
    // Agent task: "Review changes to UserController"

    // Step 1: Get file context
    const relatedFiles = await handleContextTools(
      'context.related',
      {
        repo_path: '/test/app',
        file_path: 'src/main/java/com/app/controller/UserController.java',
        depth: 1,
      },
      db
    );

    expect(relatedFiles.content[0].text).toContain('related');

    // Step 2: Check all symbols in the file
    const userControllerDef = await handleSymbolTools(
      'symbol.definition',
      {
        repo_path: '/test/app',
        name: 'UserController',
      },
      db
    );

    expect(userControllerDef.content[0].text).toContain('UserController');

    // Step 3: Look for related test files
    const testFileDef = await handleSymbolTools(
      'symbol.definition',
      {
        repo_path: '/test/app',
        name: 'UserServiceTest',
      },
      db
    );

    // May or may not find test (depends on indexing)
    expect(testFileDef.content).toBeDefined();

    // Step 4: Store review notes
    const review = await handleMemoryTools(
      'memory.upsert',
      {
        repo_path: '/test/app',
        content: 'Code review: UserController needs error handling for null inputs',
        type: 'task',
        file_refs: ['src/main/java/com/app/controller/UserController.java'],
      },
      db
    );

    expect(review.content[0].text).toContain('Memory stored');
  });
});

// ===========================================================================
// WORKFLOW 5: Refactoring
// ===========================================================================

describe('Workflow: Refactoring', () => {
  it('should plan refactoring using symbol graph', async () => {
    // Agent task: "Extract user validation to separate class"

    // Step 1: Find UserService
    const serviceDef = await handleSymbolTools(
      'symbol.definition',
      {
        repo_path: '/test/app',
        name: 'UserService',
      },
      db
    );

    expect(serviceDef.content[0].text).toContain('UserService');

    // Step 2: Find all references to UserService
    const serviceRefs = await handleSymbolTools(
      'symbol.references',
      {
        repo_path: '/test/app',
        name: 'UserService',
      },
      db
    );

    expect(serviceRefs.content).toBeDefined();

    // Step 3: Get dependency graph
    const graph = await handleSymbolTools(
      'symbol.graph',
      {
        repo_path: '/test/app',
        symbol_name: 'UserService',
        depth: 2,
      },
      db
    );

    expect(graph.content[0].text).toContain('nodes');

    // Step 4: Store refactoring plan
    const plan = await handleMemoryTools(
      'memory.upsert',
      {
        repo_path: '/test/app',
        content:
          'Refactoring plan: Create UserValidator class, update UserService and UserController',
        type: 'decision',
        file_refs: [
          'src/main/java/com/app/service/UserService.java',
          'src/main/java/com/app/controller/UserController.java',
        ],
        session_id: 'refactor-456',
      },
      db
    );

    expect(plan.content[0].text).toContain('Memory stored');
  });
});

// ===========================================================================
// WORKFLOW 6: Memory Recall
// ===========================================================================

describe('Workflow: Memory Recall', () => {
  it('should recall previous decisions in new session', async () => {
    // Set up: Store some memories first
    await handleMemoryTools(
      'memory.upsert',
      {
        repo_path: '/test/app',
        content: 'Decided to use JWT for authentication',
        type: 'decision',
        file_refs: ['src/main/java/com/app/Application.java'],
      },
      db
    );

    await handleMemoryTools(
      'memory.upsert',
      {
        repo_path: '/test/app',
        content: 'User emails must be unique and validated',
        type: 'decision',
        file_refs: ['src/main/java/com/app/model/User.java'],
      },
      db
    );

    // New session: Search for authentication decisions
    const authMemories = await handleMemoryTools(
      'memory.search',
      {
        repo_path: '/test/app',
        query: 'authentication JWT',
        limit: 5,
      },
      db
    );

    expect(authMemories.content[0].text).toContain('Found');

    // Search for user-related decisions
    const userMemories = await handleMemoryTools(
      'memory.search',
      {
        repo_path: '/test/app',
        query: 'user email validation',
        limit: 5,
      },
      db
    );

    expect(userMemories.content[0].text).toContain('Found');

    // Get summary of all decisions
    const summary = await handleMemoryTools(
      'memory.summarize',
      {
        repo_path: '/test/app',
      },
      db
    );

    expect(summary.content[0].text).toContain('Summary');
  });
});

// ===========================================================================
// WORKFLOW 7: Cross-File Navigation
// ===========================================================================

describe('Workflow: Cross-File Navigation', () => {
  it('should navigate through multiple related files', async () => {
    // Agent task: "Understand the user creation flow"

    // Step 1: Start with Controller
    const controllerDef = await handleSymbolTools(
      'symbol.definition',
      {
        repo_path: '/test/app',
        name: 'createUser',
      },
      db
    );

    expect(controllerDef.content[0].text).toContain('createUser');

    // Step 2: Find related files from Controller
    const relatedFromController = await handleContextTools(
      'context.related',
      {
        repo_path: '/test/app',
        file_path: 'src/main/java/com/app/controller/UserController.java',
        depth: 1,
      },
      db
    );

    expect(relatedFromController.content[0].text).toContain('related');

    // Step 3: Navigate to Service
    const serviceDef = await handleSymbolTools(
      'symbol.definition',
      {
        repo_path: '/test/app',
        name: 'UserService',
      },
      db
    );

    expect(serviceDef.content[0].text).toContain('UserService');

    // Step 4: Find related files from Service
    const relatedFromService = await handleContextTools(
      'context.related',
      {
        repo_path: '/test/app',
        file_path: 'src/main/java/com/app/service/UserService.java',
        depth: 1,
      },
      db
    );

    expect(relatedFromService.content[0].text).toContain('related');

    // Step 5: Navigate to Model
    const modelDef = await handleSymbolTools(
      'symbol.definition',
      {
        repo_path: '/test/app',
        name: 'User',
      },
      db
    );

    expect(modelDef.content[0].text).toContain('User');

    // Step 6: Store understanding
    const understanding = await handleMemoryTools(
      'memory.upsert',
      {
        repo_path: '/test/app',
        content:
          'User creation flow: UserController.createUser → UserService → User entity',
        type: 'summary',
        file_refs: [
          'src/main/java/com/app/controller/UserController.java',
          'src/main/java/com/app/service/UserService.java',
          'src/main/java/com/app/model/User.java',
        ],
      },
      db
    );

    expect(understanding.content[0].text).toContain('Memory stored');
  });
});
