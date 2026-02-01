# Agent Discipline Guide

**The system is only as good as what agents write to it.**

This guide explains how to ensure AI agents use BetterCoder effectively through automated prompts, best practices, and intelligent defaults.

---

## 🎯 The Problem

AI coding agents often:
- ❌ Forget to save important context after completing tasks
- ❌ Guess file paths instead of using semantic search
- ❌ Read hundreds of files instead of navigating with symbols
- ❌ Repeat work because they don't check existing memories
- ❌ Miss important code relationships

**Result:** Inefficient agents that waste tokens and miss critical context.

---

## ✅ The Solution: Built-In Agent Discipline

BetterCoder provides **MCP Prompts** - pre-configured instruction templates that automatically guide agents to use tools effectively.

### How It Works

**1. Agents Can Invoke Prompts**

Instead of manually writing instructions, agents can request guidance:

```
# Agent requests best practices
GET_PROMPT: best-practices
→ Returns comprehensive guide on using all tools effectively
```

**2. Prompts Are Contextual**

Prompts accept arguments for specific situations:

```
# Agent completes a task
GET_PROMPT: task-completion-checklist
  task_description: "Implemented OAuth2 authentication"
→ Returns customized checklist for saving that specific work
```

**3. Prompts Enforce Discipline**

Each prompt includes:
- ✅ Step-by-step workflows
- ✅ Checklists to prevent missing steps
- ✅ Examples showing correct usage
- ✅ Reminders about saving context

---

## 📚 Available Prompts

### 1. **best-practices**

**When to use:** Start of every session, or when agent seems lost

**What it provides:**
- Complete guide to using all 16 tools
- Memory saving discipline (ALWAYS save after tasks)
- Semantic search instead of file guessing
- Symbol navigation patterns
- LSP usage guidelines
- Memory checking before decisions

**Example:**
```
# In Claude Code or Cursor
Please invoke the "best-practices" prompt

# Agent receives comprehensive guidelines
# Automatically knows to:
# - Start with context.bootstrap
# - Use semantic search
# - Save memories after tasks
# - Check existing memories first
```

### 2. **task-completion-checklist**

**When to use:** Immediately after completing ANY task

**What it provides:**
- Structured template for saving work context
- Reminds agent to document decisions, gotchas, dependencies
- Ensures file_refs are included
- Prompts for follow-up tasks discovered

**Arguments:**
- `task_description`: Brief description of completed task

**Example:**
```
# Agent just implemented a feature
GET_PROMPT: task-completion-checklist
  task_description: "Added rate limiting middleware"

# Receives checklist ensuring:
# - Decision rationale saved
# - Implementation approach documented
# - Files and dependencies listed
# - Gotchas and testing notes included
```

### 3. **new-repository-workflow**

**When to use:** First time working with a repository

**What it provides:**
- Step-by-step workflow for understanding new code
- Bootstrap → Memories → Search → Navigate → Save
- Prevents random file reading
- Ensures systematic exploration

**Arguments:**
- `repo_path`: Path to repository
- `goal`: (optional) What you want to accomplish

**Example:**
```
# Agent encounters new codebase
GET_PROMPT: new-repository-workflow
  repo_path: "/path/to/unfamiliar/repo"
  goal: "Add logging to API endpoints"

# Receives systematic workflow:
# 1. Bootstrap the repo
# 2. Check existing memories
# 3. Search for entry points
# 4. Map dependencies
# 5. Save findings
# Then proceed with goal
```

### 4. **bug-investigation-workflow**

**When to use:** Investigating bugs or errors

**What it provides:**
- Systematic debugging approach
- Search → References → LSP → Dependencies → Hypothesis
- Ensures comprehensive investigation
- Saves hypothesis and findings

**Arguments:**
- `bug_description`: Description of the bug
- `repo_path`: Path to repository

**Example:**
```
GET_PROMPT: bug-investigation-workflow
  bug_description: "NullPointerException in UserService.authenticate"
  repo_path: "/path/to/repo"

# Receives structured investigation plan:
# 1. Search for related code
# 2. Find all references
# 3. Check for known issues in memory
# 4. Analyze with LSP
# 5. Trace dependencies
# 6. Form and save hypothesis
```

### 5. **refactoring-workflow**

**When to use:** Planning any refactoring or renaming

**What it provides:**
- Safety-first refactoring approach
- Find ALL usages before changing anything
- Dependency graph analysis
- Impact assessment
- Documentation of changes

**Arguments:**
- `target`: What to refactor
- `repo_path`: Path to repository

**Example:**
```
GET_PROMPT: refactoring-workflow
  target: "UserService"
  repo_path: "/path/to/repo"

# Receives safe refactoring workflow:
# 1. Find definition
# 2. Map ALL usages (symbol.references)
# 3. Analyze dependencies (symbol.graph)
# 4. Save refactoring plan
# 5. Execute systematically
# 6. Verify no breakage
# 7. Document changes
```

---

## 🔧 How to Enable in Your AI Tool

### Claude Code

Add to your `~/.claude/config.json`:

```json
{
  "mcpServers": {
    "bettercoder": {
      "command": "node",
      "args": ["/path/to/BetterCoder/packages/server/dist/index.js"],
      "env": {
        "MCP_DATA_DIR": "~/.bettercoder"
      }
    }
  }
}
```

**Then in conversation:**

```
# Automatic best practices
Please invoke the best-practices prompt from BetterCoder

# Task-specific guidance
I just completed implementing authentication.
Please invoke the task-completion-checklist prompt with task_description="Implemented OAuth2 authentication"
```

### Cursor

Same configuration as Claude Code, then:

```
# In Cursor chat
@bettercoder invoke prompt: best-practices

# After completing work
@bettercoder invoke prompt: task-completion-checklist
task_description="Added database migration system"
```

---

## 🎓 Training Your AI Agent

### Option 1: Explicit Prompt Invocation

**Add to your system prompt:**

```markdown
You are using BetterCoder, an MCP code intelligence server.

IMPORTANT DISCIPLINE RULES:

1. At the start of EVERY session, invoke the "best-practices" prompt
2. After completing ANY task, invoke "task-completion-checklist"
3. When encountering a new repository, invoke "new-repository-workflow"
4. When debugging, invoke "bug-investigation-workflow"
5. When refactoring, invoke "refactoring-workflow"

These prompts will guide you to use BetterCoder tools effectively.
```

### Option 2: Implicit Best Practices

**Add to your system prompt:**

```markdown
When using BetterCoder MCP server, follow these disciplines:

MEMORY DISCIPLINE:
- ALWAYS call memory.upsert after completing tasks
- Include: decisions, implementation details, gotchas, file_refs
- Save incrementally during long tasks

SEARCH DISCIPLINE:
- Use context.search for finding code, NOT file path guessing
- Use symbol.* tools for navigation
- Use context.bootstrap at session start

INVESTIGATION DISCIPLINE:
- Check memory.search before making decisions
- Use symbol.graph to understand dependencies
- Use lsp.* for precise type information

Save liberally. Search semantically. Navigate intelligently.
```

### Option 3: Automated Reminders (Future)

**Coming soon:** BetterCoder will include automatic reminders in tool responses:

```
# After using context.search
✅ Found 5 relevant files

💡 Reminder: After completing your task, use memory.upsert to save:
   - What you learned from these files
   - Decisions you made
   - Patterns you discovered
```

---

## 📊 Measuring Agent Discipline

### Check Memory Usage

```bash
# How many memories has the agent saved?
Use diagnostics.repo_stats for repo_id abc123

# Look at:
# - memories.total (should grow over time)
# - memories.by_type.decision (important decisions saved?)
# - memories.by_type.task (tasks documented?)
```

### Check Tool Usage Efficiency

```bash
# Is agent using tools well?
Use diagnostics.metrics

# Look at:
# - context.search average time (should be <500ms)
# - memory.search usage (agent checking memories?)
# - symbol.* usage (navigating intelligently?)
```

### Review Memory Quality

```bash
# What has been saved?
Use memory.summarize for /path/to/repo

# Check:
# - Are summaries useful and detailed?
# - Do memories have file_refs?
# - Are decisions explained (why, not just what)?
```

---

## 🎯 Best Practices for Humans

### 1. Prompt Early and Often

Don't wait for agents to figure it out:

```
# Good: Proactive
"Before you start, please review the best-practices prompt"

# Bad: Reactive
[Agent wastes 10 minutes reading wrong files]
"You should have used semantic search"
```

### 2. Reinforce After Tasks

```
# After agent completes work
"Great! Now please use the task-completion-checklist prompt
to ensure you've documented everything."
```

### 3. Use Workflow Prompts for Complex Tasks

```
# Instead of:
"Debug why authentication is failing"

# Better:
"Please invoke the bug-investigation-workflow prompt with:
- bug_description: 'Authentication fails with 401 on valid credentials'
- repo_path: '/path/to/repo'
Then follow that workflow to investigate."
```

### 4. Check Memory Retention

```
# Periodically verify agent is saving context
"Show me what you've saved to memory about this repository"

Use memory.summarize for /path/to/repo
```

---

## 🔮 Future Enhancements

**Planned improvements:**

1. **Auto-reminder in tool responses**
   - Tools automatically suggest next steps
   - "You used context.search, consider using memory.upsert to save findings"

2. **Smart prompts based on context**
   - Detect when agent is struggling → suggest workflow prompt
   - Detect completed task → remind to save

3. **Memory quality scoring**
   - Analyze saved memories for usefulness
   - Suggest improvements to memory content

4. **Agent performance dashboard**
   - Visual metrics on tool usage
   - Memory retention graphs
   - Efficiency scores

---

## 📝 Summary

**The Rule:** Better discipline = Better results

**How to achieve it:**

1. ✅ **Enable prompts** in your AI tool configuration
2. ✅ **Train agents** to invoke prompts (add to system prompt)
3. ✅ **Reinforce discipline** by prompting for checklists
4. ✅ **Monitor usage** with diagnostics tools
5. ✅ **Review memories** to ensure quality

**Remember:**
> "An agent that doesn't save its learnings is an agent that starts from scratch every time."

Use prompts. Save liberally. Search semantically. Navigate intelligently.

---

## 🚀 Quick Start

**In your AI tool:**

```
# Session start
Please invoke the "best-practices" prompt to learn how to use BetterCoder effectively

# After any task
Please invoke "task-completion-checklist" with task_description="[what you just did]"

# New repository
Please invoke "new-repository-workflow" with repo_path="..." and goal="..."

# Debugging
Please invoke "bug-investigation-workflow" with bug_description="..." and repo_path="..."

# Refactoring
Please invoke "refactoring-workflow" with target="..." and repo_path="..."
```

**Result:** Agents that use BetterCoder like experts, not beginners.
