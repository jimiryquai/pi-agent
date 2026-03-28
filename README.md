# Pi Compound Agents

A self-learning multi-agent system for [Pi](https://github.com/mariozechner/pi-coding-agent) that runs specialist AI agents as a coordinated team in [Zellij](https://zellij.dev/) terminal panes. Agents compound knowledge over time by capturing learnings that inform future work.

## Philosophy

> Each unit of engineering work should make subsequent units easier — not harder.

Based on the [Compound Engineering](https://github.com/EveryInc/compound-engineering-plugin) workflow:

```
Brainstorm → Plan → Work → Review → Compound → Repeat
```

Every cycle compounds: brainstorms sharpen plans, plans inform future work, reviews catch more issues, and learnings get permanently recorded for all agents to use.

## Features

- **8 specialist agents** with clear roles and guardrails (architect, backend-engineer, frontend-engineer, infrastructure-engineer, tdm, tester, product-manager, researcher)
- **Zellij orchestration** — spawn agents in parallel terminal panes, monitor progress, collect results
- **Self-learning knowledge base** — agents save and search institutional learnings across sessions
- **Tiered configuration** — generic global agents + project-specific overrides
- **5 workflow skills** — brainstorm, plan, work, review, compound

## Architecture

```
~/.pi/agent/                              ← GLOBAL (ships with this system)
├── settings.json
├── extensions/
│   ├── agent-experts-extension.ts        ← Learnings engine
│   └── zellij-orchestrator.ts            ← Zellij pane management
├── agents/                               ← 8 tech-agnostic role definitions
├── skills/                               ← Workflow skills
│   ├── brainstorm/   plan/   work/
│   ├── review/       compound/
│   └── ... (design skills)
└── experts/learnings/                    ← Cross-project learnings (optional)

<your-project>/                            ← PROJECT-SPECIFIC (you create these)
├── AGENTS.md                             ← Tech constraints for your stack
├── .agents/                              ← Specialist agent overrides (optional)
│   └── infrastructure-engineer.md        ← e.g. Cloudflare specialist
├── .learnings/                           ← Project-specific knowledge base
│   ├── database/
│   └── testing/
└── docs/
    ├── brainstorms/                      ← Output from /brainstorm
    └── plans/                            ← Output from /plan
```

### How Layering Works

Pi resolves agent definitions in order:

1. **Project-local** (`<cwd>/.agents/<name>.md`) — overrides global
2. **User-global** (`~/.pi/agent/agents/<name>.md`) — fallback

This means global agents are **generic roles** ("I design schemas") while project-local overrides add **tech specialisation** ("I design D1 schemas using Kysely"). The project's `AGENTS.md` provides tech constraints that all agents reference.

Learnings follow the same pattern: project-local `.learnings/` is searched first, global `experts/learnings/` second.

## Prerequisites

- [Pi coding agent](https://github.com/mariozechner/pi-coding-agent) (v0.61+)
- [Zellij](https://zellij.dev/) terminal multiplexer
- Node.js 18+

## Installation

### 1. Clone into your Pi agent directory

```bash
# Back up your existing config if you have one
cp -r ~/.pi/agent ~/.pi/agent.bak 2>/dev/null

# Clone this repo
git clone <this-repo-url> ~/.pi/agent
```

### 2. Install dependencies

```bash
cd ~/.pi/agent
npm install
```

### 3. Start inside Zellij

```bash
zellij --session my-project
cd /path/to/your/project
pi
```

The Zellij orchestrator auto-detects the multiplexer and registers its tools. Outside Zellij, agents still work individually — only multi-pane orchestration is disabled.

## Quick Start

### Solo agent (no Zellij required)

```bash
cd /path/to/your/project
pi --agent architect    # Start the architect agent
pi --agent researcher   # Start the researcher agent
```

### Multi-agent team (requires Zellij)

```bash
zellij --session my-project
cd /path/to/your/project
pi --agent tdm          # Start the orchestrator
```

Then ask the TDM to spawn a team:
> "Kick off implementation of the auth feature. Dispatch architect, backend-engineer, and tester."

### Workflow skills

```
/brainstorm Add user preferences to the app
/plan docs/brainstorms/2026-03-23-user-preferences-requirements.md
/work docs/plans/2026-03-23-001-feat-user-preferences-plan.md
/review src/services/preferences.ts
/compound
```

## Agents

| Agent | Role | Spawning |
|---|---|---|
| **tdm** | Orchestrates the team, dispatches agents, manages workflow | ✅ Can spawn others |
| **architect** | Designs schemas, API surfaces, technical blueprints | ❌ |
| **backend-engineer** | Implements services, database queries, API logic | ❌ |
| **frontend-engineer** | Builds UI components with design tooling | ❌ |
| **infrastructure-engineer** | Builds system infrastructure, transports, state | ✅ Can spawn others |
| **tester** | Writes integration/unit tests, QA | ❌ |
| **product-manager** | Brainstorms features, writes requirements | ❌ |
| **researcher** | Gathers context, searches learnings, maps repos | ❌ |

All agents:
- Reference the project's `AGENTS.md` for technology constraints
- Can save and search institutional learnings
- Have clear guardrails preventing scope creep

## Tools

### Orchestration (registered by `zellij-orchestrator.ts`)

| Tool | Description |
|---|---|
| `spawn_agent` | Spawn a single agent in a new Zellij pane |
| `spawn_team` | Spawn multiple agents in parallel panes |
| `agent_status` | Read the screen output of a running agent's pane |

### Knowledge (registered by `agent-experts-extension.ts`)

| Tool | Description |
|---|---|
| `save_learning` | Save a pattern/gotcha/fix to the project's `.learnings/` |
| `search_learnings` | Search learnings by regex (project-local + global) |
| `read_learning` | Read the full content of a specific learning file |

## Project Setup Guide

To use agents on a new project, create these files in your repo:

### 1. `AGENTS.md` (required)

Define your project's technology constraints:

```markdown
# Shared Engineering Standards

## Technical Constraints
* **Framework:** Next.js 15
* **Database:** PostgreSQL via Prisma
* **Testing:** Jest with real database

## Code Quality
* Use TypeScript strict mode
* Follow existing patterns in the codebase
```

### 2. `.agents/` (optional)

Override specific agents when they need project-specific expertise:

```markdown
<!-- .agents/tester.md -->
---
name: "tester"
description: "Jest testing expert for this PostgreSQL/Prisma project"
tools: "read, write, bash, edit, grep, find, ls"
spawning: false
---

You are the Lead Tester for this project.
Use Jest with `@prisma/client` for integration tests.
Run tests with: `npm test`
```

Only override agents that genuinely need specialisation. The rest will use the generic globals.

### 3. `.learnings/` (auto-created)

Created automatically when agents use `save_learning`. You can also pre-seed it:

```
.learnings/
├── database/
│   └── prisma-migration-gotcha.md
└── testing/
    └── jest-prisma-setup.md
```

Each learning file has YAML frontmatter for searchability:

```markdown
---
module: database
problem_type: config_error
tags: ["prisma", "migration", "postgres"]
---
### [2026-03-23] Prisma migration ordering gotcha
When using `prisma migrate dev`...
```

## Skills

### Core Workflow

| Skill | Purpose | Invocation |
|---|---|---|
| **brainstorm** | Explore requirements through dialogue, produce requirements doc | `/brainstorm [idea]` |
| **plan** | Transform requirements into implementation plan | `/plan [feature]` |
| **work** | Execute a plan with parallel agents | `/work [plan file]` |
| **review** | Architecture + testing code review | `/review [file/branch]` |
| **compound** | Document a recent solution as a learning | `/compound` |

### Design Skills

The system includes design quality skills from Compound Engineering: `audit`, `polish`, `animate`, `delight`, `colorize`, `typeset`, `arrange`, `critique`, `normalize`, `bolder`, `quieter`, `clarify`, `distill`, `harden`, `optimize`, `onboard`, `adapt`, `overdrive`, `extract`.

## How It Works Under the Hood

### Spawning Agents

When the TDM calls `spawn_team`, the orchestrator:

1. Creates Zellij panes (first splits right, rest split down)
2. Launches `pi` in each pane with the agent's role, model, and task
3. Polls for a sentinel file (`__AGENT_DONE_<exit_code>__`) to detect completion
4. Reads the final screen output as a summary
5. Closes panes and returns combined results

### Learning Flow

```
Agent encounters a problem
        ↓
Agent solves it
        ↓
Agent calls save_learning(module, tags, title, content)
        ↓
Learning saved to <project>/.learnings/<module>/<slug>.md
        ↓
Future agents call search_learnings("tags:.*prisma")
        ↓
Matches returned from project-local, then global fallback
        ↓
Agent reads full learning with read_learning
        ↓
Agent applies the pattern, avoiding the same mistake
```

## Configuration

### `settings.json`

```json
{
  "defaultProvider": "your-provider",
  "defaultModel": "your-model"
}
```

### Agent frontmatter fields

| Field | Description |
|---|---|
| `name` | Agent identifier |
| `description` | What the agent does (shown in help) |
| `tools` | Comma-separated list of available tools |
| `spawning` | `true` = can spawn other agents, `false` = cannot |
| `model` | Optional model override |
| `skills` | Optional comma-separated skills |
| `thinking` | Optional thinking mode |

## License

MIT