import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { Type } from "@sinclair/typebox";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { homedir } from "node:os";

// ─── Zellij Helpers ───

function isZellijAvailable(): boolean {
    return !!(process.env.ZELLIJ || process.env.ZELLIJ_SESSION_NAME);
}

function zellijAction(args: string[], paneId?: string): string {
    const env: NodeJS.ProcessEnv = { ...process.env };
    if (paneId) {
        env.ZELLIJ_PANE_ID = paneId;
    }
    return execFileSync("zellij", ["action", ...args], {
        encoding: "utf8",
        env,
    });
}

function shellEscape(s: string): string {
    return "'" + s.replace(/'/g, "'\\''") + "'";
}


/**
 * Create a new Zellij pane and optionally run a command in it.
 * Returns the pane ID as a string (e.g. "7").
 * Uses a wrapper script + `-- bash script` for reliable execution.
 * Verified: $ZELLIJ_PANE_ID is correctly set by Zellij server for command panes.
 */
function createPane(name: string, direction: "right" | "down", command?: string): string {
    const tokenPath = join(
        tmpdir(),
        `pi-zellij-pane-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`
    );

    // Write wrapper script: capture pane ID, then run command, then drop to shell
    const scriptPath = join(tmpdir(), `pi-pane-${Date.now()}-${Math.random().toString(36).slice(2)}.sh`);
    const scriptLines = [
        `#!/bin/bash`,
        `echo "$ZELLIJ_PANE_ID" > ${shellEscape(tokenPath)}`,
    ];
    if (command) {
        scriptLines.push(command);
    }
    writeFileSync(scriptPath, scriptLines.join("\n"), { mode: 0o755 });

    const args = ["new-pane", "--close-on-exit", "--direction", direction, "--name", name, "--cwd", process.cwd(), "--", "bash", scriptPath];

    try {
        zellijAction(args);
    } catch (e) {
        throw new Error(`Failed to create zellij pane: ${e}`);
    }

    // Wait for the pane ID file
    const start = Date.now();
    const sleeper = new Int32Array(new SharedArrayBuffer(4));
    while (Date.now() - start < 5000) {
        if (existsSync(tokenPath)) {
            const content = readFileSync(tokenPath, "utf8").trim();
            try { rmSync(tokenPath, { force: true }); } catch {}
            if (content && /^\d+$/.test(content)) {
                return content;
            }
        }
        Atomics.wait(sleeper, 0, 0, 50);
    }
    try { rmSync(tokenPath, { force: true }); } catch {}
    try { rmSync(scriptPath, { force: true }); } catch {}
    throw new Error(`Timed out waiting for zellij pane ID`);
}

// NOTE: sendCommand, readPane, closePane removed.
// Per Zellij learnings: all CLI actions (write-chars, dump-screen, close-pane)
// target the FOCUSED pane, not the pane specified by ZELLIJ_PANE_ID.
// Panes now auto-close when the command exits (signal_done → process.exit → script ends).

/**
 * Poll for agent completion via sentinel file.
 * The sentinel is written by signal_done as JSON: { exitCode, summary }
 * Returns the exit code and summary.
 */
async function pollForDone(
    sentinelPath: string,
    _paneId: string,
    signal: AbortSignal,
    intervalMs: number,
    onTick?: (elapsed: number) => void,
    timeoutMs?: number,
): Promise<{ exitCode: number; summary: string }> {
    const start = Date.now();

    while (true) {
        if (signal.aborted) throw new Error("Aborted");

        if (timeoutMs !== undefined && Date.now() - start > timeoutMs) {
            throw new Error(`Agent timed out after ${Math.floor(timeoutMs / 1000)}s without signalling completion (crashed or hung?)`);
        }

        // Check sentinel file
        if (existsSync(sentinelPath)) {
            try {
                const raw = readFileSync(sentinelPath, "utf8").trim();
                // Try JSON first (signal_done writes JSON)
                try {
                    const data = JSON.parse(raw);
                    if (typeof data.exitCode === "number") {
                        return { exitCode: data.exitCode, summary: data.summary ?? "" };
                    }
                } catch {}
                // Fall back to plain integer (shell suffix writes exit code)
                const code = parseInt(raw, 10);
                if (!isNaN(code)) return { exitCode: code, summary: "" };
            } catch {}
        }

        const elapsed = Math.floor((Date.now() - start) / 1000);
        onTick?.(elapsed);

        await new Promise<void>((resolve, reject) => {
            if (signal.aborted) return reject(new Error("Aborted"));
            const timer = setTimeout(() => {
                signal.removeEventListener("abort", onAbort);
                resolve();
            }, intervalMs);
            function onAbort() {
                clearTimeout(timer);
                reject(new Error("Aborted"));
            }
            signal.addEventListener("abort", onAbort, { once: true });
        });
    }
}

// ─── Agent Defaults Loading ───

interface AgentDefaults {
    model?: string;
    tools?: string;
    skills?: string;
    thinking?: string;
    spawning?: boolean;
    body?: string;
}

function loadAgentDefaults(agentName: string): AgentDefaults | null {
    const paths = [
        join(process.cwd(), ".pi", "agents", `${agentName}.md`),
        join(process.cwd(), ".agents", `${agentName}.md`),
        join(homedir(), ".pi", "agent", "agents", `${agentName}.md`),
    ];
    for (const p of paths) {
        if (!existsSync(p)) continue;
        const content = readFileSync(p, "utf8");
        const match = content.match(/^---\n([\s\S]*?)\n---/);
        if (!match) continue;
        const fm = match[1];
        const get = (key: string) => {
            const m = fm.match(new RegExp(`^${key}:\\s*(.+)$`, "m"));
            return m ? m[1].trim() : undefined;
        };
        const body = content.replace(/^---\n[\s\S]*?\n---\n*/, "").trim();
        const spawningRaw = get("spawning");
        return {
            model: get("model"),
            tools: get("tools"),
            skills: get("skill") ?? get("skills"),
            thinking: get("thinking"),
            spawning: spawningRaw != null ? spawningRaw === "true" : undefined,
            body: body || undefined,
        };
    }
    return null;
}

function formatElapsed(seconds: number): string {
    if (seconds < 60) return `${seconds}s`;
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}m ${s}s`;
}

// ─── Build Pi Command ───

function buildPiCommand(params: {
    name: string;
    task: string;
    agent?: string;
    model?: string;
    skills?: string;
    tools?: string;
    cwd?: string;
    sentinelPath: string;
}): string {
    const agentDefs = params.agent ? loadAgentDefaults(params.agent) : null;
    const effectiveModel = params.model ?? agentDefs?.model;
    const effectiveTools = params.tools ?? agentDefs?.tools;
    const effectiveSkills = params.skills ?? agentDefs?.skills;
    const effectiveThinking = agentDefs?.thinking;

    const identity = agentDefs?.body ?? "";
    const fullTask = `${identity}\n\nComplete your task autonomously. When finished, you MUST call the 'signal_done' tool with a summary of what you accomplished. Do NOT consider your task complete until you have called signal_done.\n\n${params.task}`;

    // Write task to a temp file to avoid shell escaping issues
    const taskPath = join(tmpdir(), `pi-agent-task-${Date.now()}-${Math.random().toString(36).slice(2)}.md`);
    writeFileSync(taskPath, fullTask, "utf8");

    const parts: string[] = ["pi"];

    if (effectiveModel) {
        const model = effectiveThinking
            ? `${effectiveModel}:${effectiveThinking}`
            : effectiveModel;
        parts.push("--model", shellEscape(model));
    }

    if (effectiveTools) {
        const BUILTIN = new Set(["read", "bash", "edit", "write", "grep", "find", "ls"]);
        const builtins = effectiveTools.split(",").map(t => t.trim()).filter(t => BUILTIN.has(t));
        if (builtins.length > 0) {
            parts.push("--tools", shellEscape(builtins.join(",")));
        }
    }

    if (effectiveSkills) {
        for (const skill of effectiveSkills.split(",").map(s => s.trim()).filter(Boolean)) {
            parts.push(shellEscape(`/skill:${skill}`));
        }
    }

    parts.push(`@${taskPath}`);

    // Build env prefix
    const envParts: string[] = [];
    envParts.push(`PI_SUBAGENT_NAME=${shellEscape(params.name)}`);
    envParts.push(`PI_SENTINEL_PATH=${shellEscape(params.sentinelPath)}`);
    if (params.agent) {
        envParts.push(`PI_SUBAGENT_AGENT=${shellEscape(params.agent)}`);
    }
    // Deny spawning tools for non-spawning agents
    if (agentDefs?.spawning === false) {
        envParts.push(`PI_DENY_TOOLS=${shellEscape("subagent,parallel_subagents,spawn_agent,spawn_team")}`);
    }

    const rawCwd = params.cwd ?? null;
    const effectiveCwd = rawCwd
        ? (rawCwd.startsWith("/") ? rawCwd : join(process.cwd(), rawCwd))
        : process.cwd();
    const cdPrefix = `cd ${shellEscape(effectiveCwd)} && `;

    const piCommand = cdPrefix + envParts.join(" ") + " " + parts.join(" ");
    return piCommand;
}

// ─── Extension Registration ───

export default function zellijOrchestratorExtension(pi: ExtensionAPI) {
    if (!isZellijAvailable()) {
        console.log("[Zellij Orchestrator] Not running inside Zellij, skipping registration.");
        return;
    }

    console.log("[Zellij Orchestrator] Zellij detected, registering tools.");

    // ── spawn_agent ──
    pi.registerTool({
        name: "spawn_agent",
        label: "Spawn Agent",
        description:
            "Spawn a single autonomous sub-agent in a new Zellij pane. " +
            "The agent works independently and returns a summary when done.",
        parameters: Type.Object({
            name: Type.String({ description: "Display name for the agent" }),
            task: Type.String({ description: "Task/prompt for the agent" }),
            agent: Type.Optional(Type.String({ description: "Agent role to load (e.g. 'architect', 'backend-engineer')" })),
            model: Type.Optional(Type.String({ description: "Model override" })),
            skills: Type.Optional(Type.String({ description: "Comma-separated skills" })),
            tools: Type.Optional(Type.String({ description: "Comma-separated tools" })),
            cwd: Type.Optional(Type.String({ description: "Working directory for the agent" })),
            timeoutMs: Type.Optional(Type.Number({ description: "Max ms to wait for agent completion before giving up (default: 600000 = 10 min)" })),
        }),
        async execute(_toolCallId, params, signal, onUpdate, _ctx) {
            const startTime = Date.now();
            const sentinelPath = join(tmpdir(), `pi-agent-exit-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);

            onUpdate?.({
                content: [{ type: "text", text: `Spawning ${params.name}...` }],
                details: { name: params.name, startTime },
            });

            let paneId: string | null = null;
            try {
                const command = buildPiCommand({ ...params, sentinelPath });
                paneId = createPane(params.name, "right", command);

                const result = await pollForDone(
                    sentinelPath,
                    paneId,
                    signal ?? new AbortController().signal,
                    1500,
                    (elapsed) => {
                        onUpdate?.({
                            content: [{ type: "text", text: `${params.name}: ${formatElapsed(elapsed)} elapsed` }],
                            details: { name: params.name, startTime, elapsed },
                        });
                    },
                    params.timeoutMs ?? 600_000,
                );

                const summary = result.summary || (result.exitCode === 0 ? "Agent completed successfully." : `Agent exited with code ${result.exitCode}.`);

                try { rmSync(sentinelPath, { force: true }); } catch {}

                const elapsed = Math.floor((Date.now() - startTime) / 1000);
                return {
                    content: [{
                        type: "text" as const,
                        text: result.exitCode === 0
                            ? `✓ ${params.name} completed (${formatElapsed(elapsed)})\n\n${summary}`
                            : `✗ ${params.name} failed (exit code ${result.exitCode}, ${formatElapsed(elapsed)})\n\n${summary}`
                    }],
                    details: { name: params.name, exitCode: result.exitCode, elapsed },
                };
            } catch (err: any) {
                try { rmSync(sentinelPath, { force: true }); } catch {}
                const elapsed = Math.floor((Date.now() - startTime) / 1000);
                return {
                    content: [{ type: "text" as const, text: `✗ ${params.name} error: ${err?.message ?? String(err)}` }],
                    details: { name: params.name, error: err?.message, elapsed },
                };
            }
        },
    });

    // ── spawn_team ──
    pi.registerTool({
        name: "spawn_team",
        label: "Spawn Team",
        description:
            "Run multiple autonomous sub-agents concurrently in separate Zellij panes. " +
            "Results stream in as each agent completes.",
        parameters: Type.Object({
            agents: Type.Array(
                Type.Object({
                    name: Type.String({ description: "Display name" }),
                    task: Type.String({ description: "Task/prompt" }),
                    agent: Type.Optional(Type.String({ description: "Agent role to load" })),
                    model: Type.Optional(Type.String({ description: "Model override" })),
                    skills: Type.Optional(Type.String({ description: "Comma-separated skills" })),
                    tools: Type.Optional(Type.String({ description: "Comma-separated tools" })),
                    cwd: Type.Optional(Type.String({ description: "Working directory" })),
                }),
                { description: "Array of agents to run in parallel", minItems: 1 }
            ),
            timeoutMs: Type.Optional(Type.Number({ description: "Max ms to wait per agent before giving up (default: 600000 = 10 min)" })),
        }),
        async execute(_toolCallId, params, signal, onUpdate, _ctx) {
            const startTime = Date.now();
            const total = params.agents.length;
            const results: { name: string; exitCode: number; summary: string; elapsed: number }[] = [];

            // Create panes with commands baked into wrapper scripts
            const panes: { id: string; sentinelPath: string; name: string }[] = [];
            for (let i = 0; i < params.agents.length; i++) {
                const a = params.agents[i];
                const sentinelPath = join(tmpdir(), `pi-agent-exit-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
                const command = buildPiCommand({ ...a, sentinelPath });
                const paneId = i === 0
                    ? createPane(a.name, "right", command)
                    : createPane(a.name, "down", command);
                panes.push({ id: paneId, sentinelPath, name: a.name });
            }

            const effectiveSignal = signal ?? new AbortController().signal;

            // Poll all agents concurrently
            const promises = panes.map(async (pane, i) => {
                const agentStart = Date.now();
                try {
                    const result = await pollForDone(
                        pane.sentinelPath,
                        pane.id,
                        effectiveSignal,
                        1500,
                        () => {
                            // Emit combined progress
                            const lines = panes.map((p) => {
                                const done = results.find(r => r.name === p.name);
                                if (done) return `✓ ${p.name} — done (${formatElapsed(done.elapsed)})`;
                                const e = Math.floor((Date.now() - startTime) / 1000);
                                return `⟳ ${p.name} — ${formatElapsed(e)}`;
                            });
                            onUpdate?.({
                                content: [{ type: "text", text: lines.join("\n") }],
                                details: { startTime, total, completed: results.length },
                            });
                        },
                        params.timeoutMs ?? 600_000,
                    );

                    const summary = result.summary || "No output captured.";
                    try { rmSync(pane.sentinelPath, { force: true }); } catch {}

                    const elapsed = Math.floor((Date.now() - agentStart) / 1000);
                    results.push({ name: pane.name, exitCode: result.exitCode, summary, elapsed });
                } catch (err: any) {
                    try { rmSync(pane.sentinelPath, { force: true }); } catch {}
                    const elapsed = Math.floor((Date.now() - agentStart) / 1000);
                    results.push({ name: pane.name, exitCode: 1, summary: `Error: ${err?.message}`, elapsed });
                }
            });

            await Promise.all(promises);

            const totalElapsed = Math.floor((Date.now() - startTime) / 1000);
            const succeeded = results.filter(r => r.exitCode === 0).length;
            const failed = results.filter(r => r.exitCode !== 0).length;

            let resultText = `Team completed in ${formatElapsed(totalElapsed)}: ${succeeded} succeeded, ${failed} failed.\n\n`;
            for (const r of results) {
                const icon = r.exitCode === 0 ? "✓" : "✗";
                resultText += `### ${icon} ${r.name} (${formatElapsed(r.elapsed)})\n${r.summary}\n\n`;
            }

            return {
                content: [{ type: "text" as const, text: resultText }],
                details: { total, succeeded, failed, elapsed: totalElapsed },
            };
        },
    });


}
