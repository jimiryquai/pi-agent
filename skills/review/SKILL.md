---
name: review
description: Perform a comprehensive design and code review using specialized experts
argument-hint: "[file path or branch to review]"
---

# Review Design and Code

## Purpose

Provides high-quality feedback on recent changes by leveraging specialized personas for architecture and testing.

## Usage

```bash
/review [file path]
/review [branch name]
```

## Execution Flow

1. **Assign Persona**: This skill is a collaboration between the **architect** and the **tester**.
2. **Architect Review Phase**:
   - Evaluate architectural integrity and pattern adherence.
   - Check schema alignment and consistency with `AGENTS.md`.
   - Identify potential design flaws or "leaky" abstractions.
3. **Tester Review Phase**:
   - Evaluate test coverage and quality.
   - Enforce the **Fidelity Hierarchy** (Real > Fake > Mock).
   - Identify missing edge cases or integration points.
4. **Consolidated Feedback**:
   - Present a unified review with actionable improvements.
   - categorize feedback into: `Critical`, `Minor`, and `Nit`.
