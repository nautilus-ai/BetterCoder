/**
 * MCP Prompts - Pre-configured instruction templates
 *
 * These prompts automatically guide agents to use BetterCoder tools effectively.
 * Agents can invoke these prompts to get structured instructions for common workflows.
 */

export interface PromptTemplate {
  name: string;
  description: string;
  arguments?: Array<{
    name: string;
    description: string;
    required: boolean;
  }>;
  template: (args: Record<string, string>) => string;
}

/**
 * All available prompts
 */
export const PROMPTS: PromptTemplate[] = [
  {
    name: 'best-practices',
    description: 'Guidelines for using BetterCoder tools effectively and maintaining good agent discipline',
    template: () => `
# BetterCoder Best Practices

You are using BetterCoder, a code intelligence MCP server. Follow these practices to maximize effectiveness:

## 1. ALWAYS Save Context After Tasks

**Rule:** After completing ANY significant task, ALWAYS call memory.upsert to save what you learned.

**When to save:**
- ✅ After implementing a feature
- ✅ After fixing a bug
- ✅ After making architectural decisions
- ✅ After discovering important patterns
- ✅ After understanding complex code relationships

**What to save:**
- **Decisions:** "Why" not just "what" (e.g., "Used PostgreSQL because...")
- **Patterns:** Code patterns you discovered (e.g., "All API handlers follow...")
- **Dependencies:** Important relationships (e.g., "UserService depends on...")
- **Gotchas:** Edge cases and potential issues (e.g., "Auth middleware must be first...")

**Example:**
\`\`\`
After implementing OAuth2 login:

Use memory.upsert {
  content: "Implemented OAuth2 authentication using passport.js. Decision: Chose OAuth2 over JWT because client requires SSO integration. Pattern: All auth middleware in src/middleware/auth/. Gotcha: MUST set SESSION_SECRET env var or sessions will break on restart.",
  type: "decision",
  file_refs: ["src/middleware/auth/oauth.ts", "src/config/passport.ts"]
}
\`\`\`

## 2. Start Every Session by Bootstrapping

**Rule:** First interaction with a repository? Call context.bootstrap FIRST.

**Why:**
- Gets repository structure overview
- Shows recently changed files (likely relevant)
- Identifies key files by centrality
- Loads existing memories
- Checks indexing status

**Example:**
\`\`\`
User: "Add error logging to the API"

FIRST: Use context.bootstrap for /path/to/repo
THEN: Use context.search "error handling middleware"
THEN: Start implementation
\`\`\`

## 3. Search Semantically, Not by File Names

**Rule:** Use context.search for finding code, NOT guessing file paths.

**Bad:**
- ❌ "I'll look in src/controllers/UserController.ts"
- ❌ Guessing file names
- ❌ Reading every file in a directory

**Good:**
- ✅ Use context.search "user authentication logic"
- ✅ Use symbol.references "authenticateUser"
- ✅ Use context.related to find connected files

**Why:** Semantic search finds relevant code even if file names don't match your mental model.

## 4. Navigate Using Symbols, Not Grep

**Rule:** Use symbol tools to understand code relationships.

**Workflow:**
1. \`symbol.definition "ClassName"\` - Find where it's defined
2. \`symbol.references "ClassName"\` - Find all usages
3. \`symbol.graph "ClassName"\` - See full dependency tree
4. \`context.related\` - Find related files

**Example:**
\`\`\`
User: "Refactor UserService"

Use symbol.definition "UserService"
Use symbol.references "UserService"  # See all usages
Use symbol.graph "UserService" depth=2  # See dependencies
Use memory.upsert "Refactoring UserService affects 23 files (from references). Core dependencies: AuthService, DatabaseService, EmailService (from graph)."
\`\`\`

## 5. Check Memories Before Starting

**Rule:** Search memories for relevant context before making decisions.

**Workflow:**
\`\`\`
Use memory.search "authentication"  # What decisions were made?
Use memory.search "database"        # Any relevant patterns?
\`\`\`

**Why:** Avoid repeating past mistakes or contradicting previous decisions.

## 6. Use LSP for Precise Information

**Rule:** When you need exact types, signatures, or diagnostics, use LSP tools.

**When to use:**
- Need to know exact type of a variable: \`lsp.hover\`
- Need to find definition precisely: \`lsp.definition\`
- Want to see errors before running: \`lsp.diagnostics\`

**Example:**
\`\`\`
User: "Fix the type error in UserService.ts"

Use lsp.diagnostics file="src/UserService.ts"  # See exact errors
Use lsp.hover line=42 col=15  # Check what type is expected
\`\`\`

## 7. Summarize Complex Discoveries

**Rule:** After exploring unfamiliar code, summarize what you learned.

**Example:**
\`\`\`
After investigating auth system:

Use memory.upsert {
  content: "Authentication Architecture Summary:
  - Entry point: src/middleware/auth.ts
  - Strategy pattern: src/strategies/ (local, oauth, saml)
  - User model: src/models/User.ts (uses bcrypt, NOT plain passwords)
  - Session storage: Redis (config in src/config/redis.ts)
  - Token format: JWT with 24h expiry
  - Refresh tokens: Stored in DB, 30-day expiry
  Key files: [list 5-7 most important files]",
  type: "summary"
}
\`\`\`

## 8. Track Task Progress

**Rule:** For multi-step tasks, save progress incrementally.

**Pattern:**
\`\`\`
Use memory.upsert "Step 1/4 complete: Created User model with email, password fields. Next: Add validation middleware."
# ... work ...
Use memory.upsert "Step 2/4 complete: Added validation middleware. Found existing validator pattern in src/validators/. Next: Add authentication routes."
\`\`\`

**Why:** If interrupted, next session can resume from exact state.

## 9. Use Diagnostics to Self-Monitor

**Rule:** Periodically check system health and your tool usage efficiency.

**Commands:**
- \`diagnostics.health\` - Is everything working?
- \`diagnostics.metrics\` - Am I using tools efficiently?
- \`diagnostics.repo_stats\` - Is the repository properly indexed?

## 10. Reference File Paths in Memories

**Rule:** ALWAYS include file_refs when saving memories.

**Why:** Anchors memories to specific locations, makes them more useful.

**Good:**
\`\`\`json
{
  "content": "API routes follow REST pattern",
  "file_refs": ["src/routes/users.ts", "src/routes/posts.ts"]
}
\`\`\`

**Bad:**
\`\`\`json
{
  "content": "API routes follow REST pattern"
  // No file references - hard to find later
}
\`\`\`

---

## Summary: Tool Usage Checklist

**Every Session:**
- [ ] Start with \`context.bootstrap\`
- [ ] Check \`memory.search\` for relevant context

**During Work:**
- [ ] Use \`context.search\` instead of guessing file names
- [ ] Use \`symbol.*\` tools for navigation
- [ ] Use \`lsp.*\` tools for precise information

**After Completing Tasks:**
- [ ] ALWAYS call \`memory.upsert\` with what you learned
- [ ] Include file_refs in memories
- [ ] Save decisions, patterns, and gotchas

**Remember:** BetterCoder is only as good as the context you give it. Save liberally, search semantically, navigate intelligently.
`,
  },

  {
    name: 'task-completion-checklist',
    description: 'Checklist to ensure proper knowledge capture after completing any task',
    arguments: [
      {
        name: 'task_description',
        description: 'Brief description of the task you just completed',
        required: true,
      },
    ],
    template: (args) => `
# Task Completion Checklist: ${args.task_description || '[Task]'}

You just completed a task. Before moving on, save what you learned:

## 1. Save Your Work Context

Use memory.upsert to save:

**What to include:**
- [ ] **Decision Summary:** What did you decide and WHY?
- [ ] **Implementation Approach:** How did you solve it?
- [ ] **Files Modified:** List all changed files
- [ ] **Dependencies Discovered:** What files/modules are connected?
- [ ] **Gotchas Found:** Any edge cases or pitfalls?
- [ ] **Testing Notes:** How to test/verify this works?

**Template:**
\`\`\`
Use memory.upsert {
  content: "Task: ${args.task_description}

  Decision: [Why you chose this approach]

  Implementation: [Brief technical summary]

  Files: [List key files]

  Dependencies: [Important relationships discovered]

  Gotchas: [Edge cases, pitfalls, important notes]

  Testing: [How to verify this works]",

  type: "task",
  file_refs: ["file1.ts", "file2.ts", "..."]
}
\`\`\`

## 2. Update Related Context

If you discovered important patterns:

\`\`\`
Use memory.upsert {
  content: "Pattern: [Describe pattern you found]
  Example: [Show example]
  When to use: [Guidance]",
  type: "pattern",
  file_refs: [...]
}
\`\`\`

## 3. Check for Follow-Up Tasks

Did this work reveal:
- [ ] Other files that need updating?
- [ ] Tests that need writing?
- [ ] Documentation that needs updating?
- [ ] Related bugs or issues?

If yes, save a note:
\`\`\`
Use memory.upsert {
  content: "TODO: [List follow-up tasks discovered]",
  type: "todo"
}
\`\`\`

## 4. Verify Quality

Before marking complete:
- [ ] Run \`lsp.diagnostics\` on changed files - any errors?
- [ ] Check if tests pass (if applicable)
- [ ] Review \`symbol.references\` for any missed usages

---

**Don't Skip This!** Future you (or other agents) will thank you for saving this context.
`,
  },

  {
    name: 'new-repository-workflow',
    description: 'Step-by-step workflow for working with a new/unfamiliar repository for the first time',
    arguments: [
      {
        name: 'repo_path',
        description: 'Path to the repository',
        required: true,
      },
      {
        name: 'goal',
        description: 'What you want to accomplish in this repository',
        required: false,
      },
    ],
    template: (args) => `
# New Repository Workflow: ${args.repo_path}

Goal: ${args.goal || 'Understand and work with this codebase'}

Follow these steps to efficiently understand a new codebase:

## Step 1: Bootstrap the Repository

\`\`\`
Use context.bootstrap for ${args.repo_path}
\`\`\`

**What to look for:**
- Total file count and languages
- Recently changed files (likely most relevant)
- Top files by centrality (most connected/important)
- Existing memories (what's been learned before?)

## Step 2: Check Existing Memories

\`\`\`
Use memory.summarize for ${args.repo_path}
\`\`\`

**Read carefully:**
- Past decisions
- Known patterns
- Important gotchas
- Architecture notes

## Step 3: Find Your Entry Point

Based on your goal: "${args.goal || 'exploring'}"

**Option A: Search Semantically**
\`\`\`
Use context.search "[describe what you're looking for]" in ${args.repo_path}
\`\`\`

**Option B: Start from Main Entry**
\`\`\`
Use symbol.definition "main" in ${args.repo_path}
# or
Use context.search "entry point main application" in ${args.repo_path}
\`\`\`

## Step 4: Map Dependencies

Once you find relevant files:

\`\`\`
Use symbol.list file="[file from step 3]"
Use symbol.graph "[key symbol]" depth=2
Use context.related file="[file from step 3]"
\`\`\`

## Step 5: Understand with LSP

For precise understanding:

\`\`\`
Use lsp.diagnostics file="[file]"  # Any errors?
Use lsp.hover file="[file]" line=X character=Y  # What's this type?
Use lsp.definition file="[file]" line=X character=Y  # Where's this defined?
\`\`\`

## Step 6: Save Your Findings

CRITICAL: Document what you learned!

\`\`\`
Use memory.upsert {
  content: "Repository: ${args.repo_path}

  Architecture: [Brief overview]

  Entry Points: [Main files/classes]

  Key Patterns: [Patterns you observed]

  Directory Structure:
  - src/: [purpose]
  - tests/: [purpose]
  - etc.

  Important Files:
  1. [file]: [purpose]
  2. [file]: [purpose]
  ...

  Notes: [Anything important or unusual]",

  type: "summary",
  file_refs: ["list", "key", "files"]
}
\`\`\`

## Step 7: Now You're Ready

With context established, proceed with your goal: "${args.goal || 'your task'}"

**Remember:**
- Keep saving discoveries as you go
- Use semantic search, not file name guessing
- Navigate with symbol tools
- Reference past memories before making decisions

---

**Time Investment:** 5-10 minutes upfront saves hours of confusion later.
`,
  },

  {
    name: 'bug-investigation-workflow',
    description: 'Systematic approach to investigating and fixing bugs using BetterCoder tools',
    arguments: [
      {
        name: 'bug_description',
        description: 'Description of the bug or error',
        required: true,
      },
      {
        name: 'repo_path',
        description: 'Path to the repository',
        required: true,
      },
    ],
    template: (args) => `
# Bug Investigation: ${args.bug_description}

Repository: ${args.repo_path}

## Step 1: Search for Related Code

\`\`\`
Use context.search "${args.bug_description}" in ${args.repo_path}
\`\`\`

Also try searching for:
- Error messages (exact text)
- Function/class names from stack traces
- Keywords from the bug description

## Step 2: Find All Related Code

For each file found in step 1:

\`\`\`
Use symbol.list file="[suspicious file]"
Use symbol.references "[suspicious symbol]"
Use context.related file="[suspicious file]"
\`\`\`

**Goal:** Map all code paths that could trigger this bug.

## Step 3: Check for Known Issues

\`\`\`
Use memory.search "${args.bug_description}"
Use memory.search "bug" or "issue" or "gotcha"
\`\`\`

Has this been seen before? Are there known workarounds?

## Step 4: Analyze with LSP

\`\`\`
Use lsp.diagnostics file="[suspicious file]"
\`\`\`

Are there type errors or warnings that might be related?

For suspicious lines:
\`\`\`
Use lsp.hover file="[file]" line=X character=Y
\`\`\`

Is the type what you expect?

## Step 5: Trace Dependencies

\`\`\`
Use symbol.graph "[main suspect function]" depth=2
\`\`\`

**Look for:**
- Unexpected dependencies
- Missing null checks
- Type mismatches in call chain

## Step 6: Form Hypothesis

Based on findings, what do you think causes the bug?

**Save your hypothesis:**
\`\`\`
Use memory.upsert {
  content: "Bug: ${args.bug_description}

  Hypothesis: [Your theory about the cause]

  Evidence:
  - [Finding 1]
  - [Finding 2]

  Related Code:
  - [File]: [Why it's relevant]

  Next Steps:
  - [What to try]",

  type: "investigation",
  file_refs: ["suspicious", "files"]
}
\`\`\`

## Step 7: Fix and Verify

After fixing:

1. **Check for similar patterns:**
   \`\`\`
   Use context.search "similar pattern to the bug"
   \`\`\`

2. **Verify fix doesn't break anything:**
   \`\`\`
   Use symbol.references "[modified function]"
   Use lsp.diagnostics file="[modified file]"
   \`\`\`

3. **Save the solution:**
   \`\`\`
   Use memory.upsert {
     content: "Bug Fix: ${args.bug_description}

     Root Cause: [What was actually wrong]

     Solution: [How you fixed it]

     Files Changed: [List files]

     Testing: [How to verify the fix]

     Prevention: [How to avoid this in future]",

     type: "bugfix",
     file_refs: ["changed", "files"]
   }
   \`\`\`

---

**Key:** Systematic investigation + saving findings = faster future debugging.
`,
  },

  {
    name: 'refactoring-workflow',
    description: 'Safe refactoring workflow using BetterCoder to find all impacts',
    arguments: [
      {
        name: 'target',
        description: 'What you want to refactor (function, class, module, etc.)',
        required: true,
      },
      {
        name: 'repo_path',
        description: 'Path to the repository',
        required: true,
      },
    ],
    template: (args) => `
# Refactoring Workflow: ${args.target}

Repository: ${args.repo_path}

**CRITICAL:** Refactoring requires finding ALL usages to avoid breaking changes.

## Step 1: Find the Target

\`\`\`
Use symbol.definition "${args.target}" in ${args.repo_path}
\`\`\`

Verify you found the right thing.

## Step 2: Map All Usages

\`\`\`
Use symbol.references "${args.target}"
\`\`\`

**Count the results.** This is how many places will be affected.

## Step 3: Analyze Dependencies

\`\`\`
Use symbol.graph "${args.target}" depth=2
\`\`\`

**Understand:**
- What depends on this? (incoming edges)
- What does this depend on? (outgoing edges)
- Are there circular dependencies?

## Step 4: Check for Tests

\`\`\`
Use context.search "test ${args.target}"
\`\`\`

**Important:** Tests need updating too!

## Step 5: Plan the Refactoring

Save your plan BEFORE starting:

\`\`\`
Use memory.upsert {
  content: "Refactoring Plan: ${args.target}

  Current State: [Brief description]

  Desired State: [What you want to achieve]

  Impact Analysis:
  - Files affected: [count from step 2]
  - Direct usages: [list key ones]
  - Dependencies: [from graph]
  - Tests to update: [from step 4]

  Strategy:
  1. [Step by step plan]
  2. ...

  Risks:
  - [Potential issues]",

  type: "plan",
  file_refs: ["affected", "files"]
}
\`\`\`

## Step 6: Refactor Systematically

For each file in the references:

1. Open file
2. Make changes
3. Run \`lsp.diagnostics\` to check for errors
4. Save progress

## Step 7: Verify No Breakage

\`\`\`
Use symbol.references "${args.target}"  # Should be 0 or only valid new usages
Use context.search "import.*${args.target}"  # Find any missed imports
\`\`\`

## Step 8: Document the Change

\`\`\`
Use memory.upsert {
  content: "Refactoring Complete: ${args.target}

  Changes Made:
  - [List major changes]

  Files Modified: [count] files
  - [Key files listed]

  Migration Notes:
  - Old usage: [example]
  - New usage: [example]

  Breaking Changes:
  - [If any, describe]

  Testing:
  - [How to verify]",

  type: "refactoring",
  file_refs: ["all", "modified", "files"]
}
\`\`\`

---

**Safety Checklist:**
- [ ] Found ALL references via \`symbol.references\`
- [ ] Checked dependency graph via \`symbol.graph\`
- [ ] Updated all tests
- [ ] Ran \`lsp.diagnostics\` on all changed files
- [ ] Saved refactoring plan and results to memory
`,
  },
];

/**
 * Get a prompt by name
 */
export function getPrompt(name: string): PromptTemplate | undefined {
  return PROMPTS.find((p) => p.name === name);
}

/**
 * Get all prompt names and descriptions
 */
export function listPrompts(): Array<{ name: string; description: string }> {
  return PROMPTS.map((p) => ({ name: p.name, description: p.description }));
}

/**
 * Render a prompt with arguments
 */
export function renderPrompt(name: string, args: Record<string, string> = {}): string | null {
  const prompt = getPrompt(name);
  if (!prompt) {
    return null;
  }

  return prompt.template(args);
}
