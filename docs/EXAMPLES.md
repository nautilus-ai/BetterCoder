# Example Agent Workflows

Real-world examples of how AI agents can use the MCP Code Intelligence Server.

## Table of Contents

- [New Session Onboarding](#new-session-onboarding)
- [Feature Implementation](#feature-implementation)
- [Bug Investigation](#bug-investigation)
- [Code Review](#code-review)
- [Refactoring](#refactoring)
- [Documentation Generation](#documentation-generation)
- [Test Generation](#test-generation)

---

## New Session Onboarding

**Scenario:** Agent starts working on an unfamiliar repository.

**Goal:** Quickly understand the codebase structure and recent context.

```typescript
// Step 1: Get initial repository context
const bootstrap = await tool('context.bootstrap', {
  repo_path: '/path/to/repo'
});

console.log(`Repository: ${bootstrap.repo_id}`);
console.log(`Languages: ${Object.keys(bootstrap.files.by_language).join(', ')}`);
console.log(`Total files: ${Object.values(bootstrap.files.by_language).reduce((a, b) => a + b, 0)}`);

// Step 2: Check for existing conversation memories
const summary = await tool('memory.summarize', {
  repo_path: '/path/to/repo'
});

console.log(`\nPrevious context:`);
console.log(`- Decisions made: ${summary.key_decisions.length}`);
console.log(`- Active tasks: ${summary.active_tasks.length}`);

// Step 3: Search for architecture-related memories
const archMemories = await tool('memory.search', {
  repo_path: '/path/to/repo',
  query: 'architecture design patterns structure',
  limit: 5
});

// Step 4: Identify key files
const topFiles = bootstrap.files.top_by_centrality;
console.log(`\nMost important files:`);
topFiles.forEach(f => {
  console.log(`- ${f.file} (centrality: ${f.score.toFixed(2)})`);
});

// Agent is now ready to work with context!
```

**Output:**
```
Repository: abc123def456
Languages: java, python
Total files: 1250

Previous context:
- Decisions made: 5
- Active tasks: 3

Most important files:
- src/Main.java (centrality: 0.95)
- src/config/AppConfig.java (centrality: 0.87)
```

---

## Feature Implementation

**Scenario:** "Add email validation to the User model"

**Goal:** Implement feature with full understanding of impact.

```typescript
// Step 1: Find the User model
const userDef = await tool('symbol.definition', {
  repo_path: '/path/to/repo',
  name: 'User'
});

console.log(`Found User class at: ${userDef.symbols[0].file_path}:${userDef.symbols[0].start_line}`);

// Step 2: Check what depends on User (impact analysis)
const userRefs = await tool('symbol.references', {
  repo_path: '/path/to/repo',
  name: 'User'
});

console.log(`\nUser is referenced in ${userRefs.references.length} places:`);
userRefs.references.slice(0, 5).forEach(ref => {
  console.log(`- ${ref.file_path}:${ref.line}`);
});

// Step 3: Find related files (services, controllers, tests)
const relatedFiles = await tool('context.related', {
  repo_path: '/path/to/repo',
  file_path: userDef.symbols[0].file_path,
  depth: 2
});

console.log(`\nRelated files to update:`);
relatedFiles.related_files.forEach(f => {
  console.log(`- ${f.file_path} (${f.edge_type})`);
});

// Step 4: Search for existing email validation code
const emailValidation = await tool('context.search', {
  repo_path: '/path/to/repo',
  query: 'email validation regex pattern',
  limit: 3
});

console.log(`\nExisting email validation examples:`);
emailValidation.results.forEach(r => {
  console.log(`- ${r.file_path}:${r.start_line}`);
});

// Step 5: Implement the feature
// ... edit User.java, UserService.java, etc. ...

// Step 6: Store the implementation decision
await tool('memory.upsert', {
  repo_path: '/path/to/repo',
  content: 'Added email validation to User model using Apache Commons Validator. Pattern: RFC 5322 compliant. Also updated UserService.createUser() to validate before database insert.',
  type: 'decision',
  file_refs: [
    'src/model/User.java',
    'src/service/UserService.java',
    'src/test/UserServiceTest.java'
  ],
  session_id: 'feature-email-validation'
});

console.log('\n✓ Feature implemented and documented');
```

---

## Bug Investigation

**Scenario:** "Users report: creating a user with duplicate email succeeds when it should fail"

**Goal:** Find and fix the bug using code navigation.

```typescript
// Step 1: Find the user creation entry point
const createUserDef = await tool('symbol.definition', {
  repo_path: '/path/to/repo',
  name: 'createUser'
});

console.log(`User creation starts at: ${createUserDef.symbols[0].file_path}:${createUserDef.symbols[0].start_line}`);

// Step 2: Build dependency graph to understand flow
const graph = await tool('symbol.graph', {
  repo_path: '/path/to/repo',
  symbol_name: 'createUser',
  depth: 2
});

console.log(`\nCall chain has ${graph.nodes.length} symbols:`);
graph.nodes.forEach(node => {
  console.log(`- ${node.name} (${node.kind}) in ${node.file_path}`);
});

// Step 3: Search for email uniqueness validation
const emailCheck = await tool('context.search', {
  repo_path: '/path/to/repo',
  query: 'check email exists duplicate unique constraint',
  limit: 5
});

console.log(`\nEmail validation code:`);
emailCheck.results.forEach(r => {
  console.log(`- ${r.file_path}:${r.start_line} (score: ${r.score.toFixed(2)})`);
  console.log(`  "${r.content.substring(0, 60)}..."`);
});

// Step 4: Check database schema
const schemaDef = await tool('symbol.definition', {
  repo_path: '/path/to/repo',
  name: 'User',
  context_file: 'schema/schema.sql'
});

// Step 5: Use LSP to inspect method implementation
const hover = await tool('lsp.hover', {
  repo_path: '/path/to/repo',
  file_path: 'src/service/UserService.java',
  line: 45,
  character: 20
});

console.log(`\nMethod documentation:\n${hover.hover.contents}`);

// BUG FOUND: UserService doesn't check for existing email!

// Step 6: Document findings
await tool('memory.upsert', {
  repo_path: '/path/to/repo',
  content: 'BUG FOUND: UserService.createUser() missing email uniqueness check. Database has UNIQUE constraint on email column, but no validation in service layer. Fix: Add findByEmail() check before insert.',
  type: 'conversation',
  file_refs: [
    'src/service/UserService.java',
    'src/repository/UserRepository.java'
  ],
  session_id: 'bug-duplicate-email'
});

// Step 7: Implement fix
// ... add email uniqueness validation ...

await tool('memory.upsert', {
  repo_path: '/path/to/repo',
  content: 'FIXED: Added email uniqueness validation in UserService.createUser(). Now throws DuplicateEmailException before database insert.',
  type: 'decision',
  file_refs: ['src/service/UserService.java'],
  session_id: 'bug-duplicate-email'
});

console.log('\n✓ Bug fixed and documented');
```

---

## Code Review

**Scenario:** Review pull request that modifies UserController

**Goal:** Ensure code quality and catch potential issues.

```typescript
// Step 1: Get context about changed file
const relatedFiles = await tool('context.related', {
  repo_path: '/path/to/repo',
  file_path: 'src/controller/UserController.java',
  depth: 2
});

console.log(`Files that depend on UserController:`);
relatedFiles.related_files.forEach(f => {
  if (f.edge_type === 'reference') {
    console.log(`- ${f.file_path}`);
  }
});

// Step 2: Check all methods in the controller
const controllerDef = await tool('symbol.definition', {
  repo_path: '/path/to/repo',
  name: 'UserController'
});

// Step 3: Look for test files
const testSearch = await tool('context.search', {
  repo_path: '/path/to/repo',
  query: 'UserController test',
  limit: 5
});

console.log(`\nTest coverage:`);
testSearch.results.forEach(r => {
  console.log(`- ${r.file_path}`);
});

// Step 4: Check for error handling
const errorHandling = await tool('context.search', {
  repo_path: '/path/to/repo',
  query: 'UserController exception error handling try catch',
  limit: 3
});

// Step 5: Verify dependencies are valid
const imports = await tool('symbol.references', {
  repo_path: '/path/to/repo',
  name: 'UserService'
});

// Step 6: Check previous decisions
const decisions = await tool('memory.search', {
  repo_path: '/path/to/repo',
  query: 'UserController validation security authentication',
  limit: 5
});

console.log(`\nRelevant past decisions:`);
decisions.memories.forEach(m => {
  console.log(`- ${m.content.substring(0, 80)}...`);
});

// Step 7: Document review findings
await tool('memory.upsert', {
  repo_path: '/path/to/repo',
  content: `Code Review of UserController PR:
  ✓ All methods have test coverage
  ✓ Error handling is consistent
  ✓ Dependencies properly injected
  ⚠ Missing input validation on createUser endpoint
  ⚠ Should add rate limiting annotation
  ✓ Follows existing patterns`,
  type: 'task',
  file_refs: ['src/controller/UserController.java'],
  session_id: 'review-pr-123'
});

console.log('\n✓ Code review complete');
```

---

## Refactoring

**Scenario:** Extract user validation logic to separate class

**Goal:** Safely refactor with full dependency understanding.

```typescript
// Step 1: Find UserService
const serviceDef = await tool('symbol.definition', {
  repo_path: '/path/to/repo',
  name: 'UserService'
});

// Step 2: Find all references to UserService
const serviceRefs = await tool('symbol.references', {
  repo_path: '/path/to/repo',
  name: 'UserService'
});

console.log(`UserService is used in ${serviceRefs.references.length} places`);

// Step 3: Build full dependency graph
const graph = await tool('symbol.graph', {
  repo_path: '/path/to/repo',
  symbol_name: 'UserService',
  depth: 2
});

console.log(`\nDependency graph:`);
console.log(`- Nodes: ${graph.nodes.length}`);
console.log(`- Edges: ${graph.edges.length}`);

// Step 4: Search for validation logic
const validationCode = await tool('context.search', {
  repo_path: '/path/to/repo',
  query: 'UserService validation validate check',
  limit: 10
});

console.log(`\nValidation logic locations:`);
validationCode.results.forEach(r => {
  console.log(`- ${r.file_path}:${r.start_line}`);
});

// Step 5: Check test coverage
const tests = await tool('context.search', {
  repo_path: '/path/to/repo',
  query: 'UserService test validation',
  limit: 5
});

// Step 6: Plan refactoring
await tool('memory.upsert', {
  repo_path: '/path/to/repo',
  content: `Refactoring Plan:
  1. Create new UserValidator class
  2. Extract validation methods from UserService (lines 45-89)
  3. Update UserService to use UserValidator
  4. Update UserController to inject UserValidator
  5. Update all tests

  Files to modify:
  - src/service/UserService.java (remove validation)
  - src/validator/UserValidator.java (NEW)
  - src/controller/UserController.java (inject validator)
  - src/test/UserServiceTest.java (update tests)
  - src/test/UserValidatorTest.java (NEW)`,
  type: 'decision',
  file_refs: [
    'src/service/UserService.java',
    'src/controller/UserController.java'
  ],
  session_id: 'refactor-validation'
});

// Step 7: Execute refactoring
// ... create UserValidator.java ...
// ... update UserService.java ...
// ... update tests ...

// Step 8: Verify no broken references
const newServiceRefs = await tool('symbol.references', {
  repo_path: '/path/to/repo',
  name: 'UserService'
});

console.log(`\n✓ Refactoring complete. References still valid: ${newServiceRefs.references.length}`);
```

---

## Documentation Generation

**Scenario:** Generate documentation for the authentication module

**Goal:** Create comprehensive docs using code understanding.

```typescript
// Step 1: Find all authentication-related classes
const authSearch = await tool('context.search', {
  repo_path: '/path/to/repo',
  query: 'authentication auth login jwt security',
  limit: 20
});

console.log(`Found ${authSearch.results.length} authentication-related code chunks`);

// Step 2: Get definitions for key classes
const keyClasses = ['AuthService', 'JwtTokenProvider', 'SecurityConfig', 'AuthController'];
const classDocs = [];

for (const className of keyClasses) {
  const def = await tool('symbol.definition', {
    repo_path: '/path/to/repo',
    name: className
  });

  if (def.symbols.length > 0) {
    const symbol = def.symbols[0];
    classDocs.push({
      name: className,
      file: symbol.file_path,
      doc: symbol.doc_comment,
      signature: symbol.signature
    });
  }
}

// Step 3: Build dependency graph
const authGraph = await tool('symbol.graph', {
  repo_path: '/path/to/repo',
  symbol_name: 'AuthService',
  depth: 2
});

// Step 4: Check for past decisions
const authDecisions = await tool('memory.search', {
  repo_path: '/path/to/repo',
  query: 'authentication security design decision',
  limit: 10
});

// Step 5: Generate documentation
const documentation = `
# Authentication Module Documentation

## Overview
${authDecisions.memories[0]?.content || 'JWT-based authentication system'}

## Components

${classDocs.map(c => `
### ${c.name}
**File:** ${c.file}

${c.doc || 'No documentation available'}

\`\`\`java
${c.signature}
\`\`\`
`).join('\n')}

## Architecture

The authentication flow:

${authGraph.nodes.map(n => `- ${n.name} (${n.kind})`).join('\n')}

## API Endpoints

[Generated from AuthController...]
`;

console.log(documentation);

// Step 6: Store documentation task
await tool('memory.upsert', {
  repo_path: '/path/to/repo',
  content: 'Generated comprehensive documentation for authentication module',
  type: 'summary',
  file_refs: classDocs.map(c => c.file),
  session_id: 'docs-auth'
});
```

---

## Test Generation

**Scenario:** Generate unit tests for UserService

**Goal:** Create comprehensive test coverage.

```typescript
// Step 1: Analyze UserService
const serviceDef = await tool('symbol.definition', {
  repo_path: '/path/to/repo',
  name: 'UserService'
});

// Step 2: Find all methods in UserService
const methods = await tool('context.search', {
  repo_path: '/path/to/repo',
  query: `UserService method ${serviceDef.symbols[0].file_path}`,
  limit: 20
});

console.log(`Found ${methods.results.length} methods to test`);

// Step 3: Check existing tests
const existingTests = await tool('context.search', {
  repo_path: '/path/to/repo',
  query: 'UserService test',
  limit: 10
});

console.log(`Existing tests: ${existingTests.results.length}`);

// Step 4: Find dependencies (what to mock)
const dependencies = await tool('symbol.graph', {
  repo_path: '/path/to/repo',
  symbol_name: 'UserService',
  depth: 1
});

console.log(`\nDependencies to mock:`);
dependencies.nodes.filter(n => n.name !== 'UserService').forEach(n => {
  console.log(`- ${n.name}`);
});

// Step 5: Look for similar test patterns
const testPatterns = await tool('context.search', {
  repo_path: '/path/to/repo',
  query: '@Test mock verify service test',
  limit: 5
});

// Step 6: Generate test template
const testTemplate = `
@SpringBootTest
class UserServiceTest {
    @Mock
    private UserRepository userRepository;

    @Mock
    private EmailService emailService;

    @InjectMocks
    private UserService userService;

    // Test methods for each UserService method
    ${methods.results.map(m => `
    @Test
    void test_${m.symbol_name}() {
        // Arrange

        // Act

        // Assert
    }
    `).join('\n')}
}
`;

console.log(testTemplate);

// Step 7: Document test coverage
await tool('memory.upsert', {
  repo_path: '/path/to/repo',
  content: `Generated test template for UserService with ${methods.results.length} test methods. Mocks: UserRepository, EmailService.`,
  type: 'task',
  file_refs: [
    'src/service/UserService.java',
    'src/test/UserServiceTest.java'
  ],
  session_id: 'tests-userservice'
});
```

---

## Best Practices

### 1. Always Start with Bootstrap

Every session should begin with `context.bootstrap` to get repository state.

### 2. Store Decisions

Use `memory.upsert` after making important decisions so future sessions can recall them.

### 3. Build Understanding Before Acting

Use `symbol.graph` and `context.related` to understand impact before making changes.

### 4. Leverage Semantic Search

`context.search` is powerful for finding similar code, patterns, and examples.

### 5. Check Memory Before Starting

Use `memory.search` to avoid repeating past mistakes or redoing work.

---

**More examples in the `/examples` directory!**
