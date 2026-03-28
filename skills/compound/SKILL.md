---
name: compound
description: Document a recently solved problem to compound your team's knowledge
argument-hint: "[optional: brief context about the fix]"
---

# Document a recently solved problem

## Purpose

Captures problem solutions while context is fresh, creating structured documentation in `experts/learnings/` using the `save_learning` tool.

## Usage

```bash
/compound                    # Document the most recent fix
/compound [brief context]    # Provide additional context hint
```

## Execution Flow

1. **Assign Persona**: The **researcher** expert handles this task.
2. **Gather Evidence**:
   - Extract conversation history and identification of the problem, root cause, and verified fix.
   - Summarize the **"AS-IS"** (before) and **"TO-BE"** (after) states.
3. **Capture Learning**:
   - Use the **`save_learning`** tool from your extension.
   - **module**: The primary system/module affected.
   - **problem_type**: `logic_error`, `config_error`, `best_practice`, etc.
   - **tags**: 2-4 searchable keywords.
   - **title**: A descriptive title for the learning.
   - **content**: A detailed explanation of the root cause, the fix, and any future prevention steps.
4. **Maintenance**:
   - Use **`search_learnings`** to see if this new solution supersedes or updates an existing documented pattern. If so, mention the update in a follow-up message.
