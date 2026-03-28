# Skill Orchestration Plan

> **Status:** Pinned for later implementation

## Goal

Ensure agents consume the right skills (plan → work → review → compound) at the right time.

## Pi-Native Approach

Use the `resources_discover` extension event to dynamically provide skills per agent role:

```typescript
pi.on("resources_discover", async (event) => {
    const agent = process.env.PI_SUBAGENT_AGENT;
    if (!agent) return {};

    // Map agent roles to relevant skill paths
    const skillMap: Record<string, string[]> = {
        "backend-engineer": ["plan", "work", "review", "compound"],
        "frontend-engineer": ["plan", "work", "review", "compound"],
        "architect": ["plan", "review", "compound"],
        "tester": ["work", "review", "compound"],
        "tdm": [], // TDM orchestrates, doesn't use coding skills
    };

    const skills = skillMap[agent] ?? [];
    return {
        skillPaths: skills.map(s => `~/.pi/agent/skills/${s}`),
    };
});
```

The model reads each skill's `description` frontmatter and decides when to invoke them naturally.

## Why This Is Better Than Alternatives

| Approach | Pros | Cons |
|---|---|---|
| **`resources_discover` (pi-native)** | Model decides, per-agent filtering, no hardcoded workflow | Requires skill descriptions to be clear |
| Hardcode in agent frontmatter | Simple | Inflexible, skills always loaded |
| Workflow instructions in body | No code changes | Fragile, model may ignore |
| Composite meta-skill | Single invocation | Complex, hard to debug |

## TODO

- [ ] Add `resources_discover` handler to `agent-experts-extension.ts`
- [ ] Audit skill descriptions to ensure model can pick them at the right time
- [ ] Test with backend-engineer on a feature task (should trigger plan → work → review → compound)
- [ ] Consider whether TDM needs any skills or just orchestration tools
