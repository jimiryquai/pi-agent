import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";
import { Type } from "@sinclair/typebox";
import * as fs from "fs";
import * as path from "path";

export default function (pi: ExtensionAPI) {
    // Detect active agent from PI_SUBAGENT_AGENT env var (set by zellij-orchestrator for spawned agents)
    const activeAgent = process.env.PI_SUBAGENT_AGENT;
    console.log(`[Experts Extension] Booting for agent: ${activeAgent ?? "none"}`);

    const agentsHome = path.join(process.env.HOME || "", ".pi", "agent");

    // --- Load Agent Definition ---
    const loadAgentBody = (agentName: string): string | null => {
        const searchPaths = [
            path.join(process.cwd(), ".pi", "agents", `${agentName}.md`),
            path.join(process.cwd(), ".agents", `${agentName}.md`),
            path.join(agentsHome, "agents", `${agentName}.md`),
        ];
        for (const p of searchPaths) {
            if (!fs.existsSync(p)) continue;
            const content = fs.readFileSync(p, "utf8");
            return content.replace(/^---\n[\s\S]*?\n---\n*/, "").trim() || null;
        }
        return null;
    };

    const agentBody = activeAgent ? loadAgentBody(activeAgent) : null;

    // --- Tiered Learnings Resolution ---
    const projectLearnings = path.join(process.cwd(), ".learnings");
    const globalLearnings = path.join(agentsHome, "experts", "learnings");

    const getLearningsDirs = (): string[] => {
        const dirs: string[] = [];
        if (fs.existsSync(projectLearnings)) dirs.push(projectLearnings);
        if (fs.existsSync(globalLearnings)) dirs.push(globalLearnings);
        return dirs;
    };

    const findFiles = (dir: string): string[] => {
        let results: string[] = [];
        if (!fs.existsSync(dir)) return results;
        const list = fs.readdirSync(dir);
        for (const file of list) {
            const fullPath = path.join(dir, file);
            if (fs.statSync(fullPath).isDirectory()) {
                results = results.concat(findFiles(fullPath));
            } else if (file.endsWith(".md")) {
                results.push(fullPath);
            }
        }
        return results;
    };

    // --- Context Injection ---
    pi.on("before_agent_start", async (event) => {
        const parts: string[] = [];
        if (agentBody) parts.push(agentBody);
        parts.push(event.systemPrompt);
        parts.push(`=== COMPOUND LEARNINGS SYSTEM ===
You have access to a shared knowledge base of institutional learnings.
Before starting work, you MUST use the 'search_learnings' tool to find relevant patterns, gotchas, or test setups for the modules you will touch.
Read the full contents of any relevant matches with 'read_learning'.
When you solve a problem, use 'save_learning' to store the solution for future agents.
=================================`);
        return { systemPrompt: parts.join("\n\n") };
    });

    // --- UI Status ---
    if (activeAgent) {
        const icons: Record<string, string> = {
            architect: "🏗️", "backend-engineer": "🛠️", "frontend-engineer": "🎨",
            "infrastructure-engineer": "⚙️", tdm: "🎯", tester: "🧪",
            "product-manager": "📋", researcher: "🔬",
        };
        const icon = icons[activeAgent] ?? "🤖";
        const title = activeAgent.toUpperCase();
        pi.on("session_start", async (_event, ctx) => {
            ctx.ui.setStatus(activeAgent, `${icon} ${title} | Ready`);
        });
    }

    // --- Subagent Completion Signal ---
    // Spawned sub-agents call signal_done when finished. Writes sentinel file
    // so the orchestrator's pollForDone detects completion.
    const sentinelPath = process.env.PI_SENTINEL_PATH;
    if (sentinelPath) {
        pi.registerTool({
            name: "signal_done",
            label: "Signal Done",
            description: "Call this tool when you have completed your assigned task. This signals the orchestrator that you are finished.",
            parameters: Type.Object({
                summary: Type.String({ description: "A brief summary of what you accomplished." }),
            }),
            async execute(_id: string, params: { summary: string }) {
                try {
                    const data = JSON.stringify({ exitCode: 0, summary: params.summary });
                    fs.writeFileSync(sentinelPath, data, "utf8");
                } catch {}
                // Exit after a brief delay to allow the response to be sent
                setTimeout(() => process.exit(0), 500);
                return {
                    content: [{ type: "text" as const, text: `Done. Summary: ${params.summary}` }],
                    details: undefined,
                };
            },
        });
    }

    // --- Learning Tools ---

    pi.registerTool({
        name: "save_learning",
        label: "Save Learning",
        description: "Permanently stores new operational knowledge as a granular markdown file. Saves to the project-local .learnings/ directory (creates it if needed).",
        parameters: Type.Object({
            module: Type.String({ description: "The module name (e.g. 'database', 'testing', 'infrastructure')." }),
            problem_type: Type.String({ description: "The type of issue (e.g. 'best_practice', 'logic_error', 'config_error')." }),
            tags: Type.Array(Type.String(), { description: "2-4 searchable keywords." }),
            title: Type.String({ description: "A descriptive title for this learning." }),
            content: Type.String({ description: "A detailed explanation of the fix, gotcha, or pattern." })
        }),
        async execute(_toolCallId: string, params: { module: string, problem_type: string, tags: string[], title: string, content: string }, _signal: AbortSignal | undefined, _onUpdate: any, ctx: ExtensionContext) {
            const { module, problem_type, tags, title, content } = params;
            const targetDir = path.join(projectLearnings, module);
            if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
            const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
            const filePath = path.join(targetDir, `${slug}.md`);
            const fileContent = `---\nmodule: ${module}\nproblem_type: ${problem_type}\ntags: ${JSON.stringify(tags)}\n---\n### [${new Date().toISOString().split('T')[0]}] ${title}\n${content}\n`;
            fs.writeFileSync(filePath, fileContent);
            ctx.ui.notify(`🧠 Captured learning: ${title}`, "info");
            return { content: [{ type: "text" as const, text: `Learning saved to .learnings/${module}/${slug}.md` }], details: undefined };
        }
    });

    pi.registerTool({
        name: "search_learnings",
        label: "Search Learnings",
        description: "Search the institutional learnings knowledge base (project-local + global). Returns file paths and frontmatter metadata.",
        parameters: Type.Object({
            query: Type.String({ description: "Regex pattern to match against YAML frontmatter. Case-insensitive." })
        }),
        async execute(_tcId: string, params: { query: string }, _sig: any, _upd: any, ctx: ExtensionContext) {
            const regex = new RegExp(params.query, 'i');
            const matches: any[] = [];
            for (const learningsDir of getLearningsDirs()) {
                const tier = learningsDir === projectLearnings ? "project" : "global";
                for (const file of findFiles(learningsDir)) {
                    const content = fs.readFileSync(file, 'utf8');
                    const fm = content.match(/^---\n([\s\S]*?)\n---/);
                    if (fm && regex.test(fm[1])) {
                        matches.push({ file: path.relative(learningsDir, file), tier, frontmatter: fm[1].replace(/\n/g, ', ') });
                    }
                }
            }
            ctx.ui.notify(`🔍 Searched learnings for '${params.query}'`, "info");
            if (matches.length === 0) return { content: [{ type: "text", text: "No learnings matched." }], details: undefined };
            let text = `Found ${matches.length} matching learnings. Use 'read_learning' to view their full contents.\n\n`;
            for (const m of matches) text += `- [${m.tier}] ${m.file}\n  Metadata: ${m.frontmatter}\n`;
            return { content: [{ type: "text" as const, text }], details: undefined };
        }
    });

    pi.registerTool({
        name: "read_learning",
        label: "Read Learning",
        description: "Read the full content of a specific learning file. Searches project-local first, then global.",
        parameters: Type.Object({
            file: Type.String({ description: "The relative file path (e.g. 'testing/d1-kysely.md')." })
        }),
        async execute(_id: string, params: { file: string }, _sig: any, _upd: any, ctx: ExtensionContext) {
            for (const learningsDir of getLearningsDirs()) {
                const fullPath = path.join(learningsDir, params.file);
                if (fs.existsSync(fullPath)) {
                    const tier = learningsDir === projectLearnings ? "project" : "global";
                    ctx.ui.notify(`📖 Read learning [${tier}]: ${params.file}`, "info");
                    return { content: [{ type: "text", text: fs.readFileSync(fullPath, 'utf8') }], details: undefined };
                }
            }
            return { content: [{ type: "text", text: `Error: File ${params.file} not found in project or global learnings.` }], details: undefined };
        }
    });
}
