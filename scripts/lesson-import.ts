/** Local, offline import. See docs/lesson-import.md. */
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, ToolCall } from "@earendil-works/pi-ai";
import { PATHS } from "../config.ts";
import { openPdfBytes } from "../src/agent/subagents/pdf-ops.ts";
import { teachQuizToolFor } from "../src/agent/tools.ts";
import { resolvePolicy } from "../src/agent/tools/file-access.ts";
import { resolveSourcePath } from "../src/agent/tools/fs-shared.ts";
import { planTools } from "../src/agent/tools/plan.ts";
import { probeDoneTool } from "../src/agent/tools/probe.ts";
import type { ChatRecord } from "../src/core/contracts.ts";
import {
	hasProbeDone, hasUnresolvedQuestion, newMessageId, newUserMessage, pendingQuestionOf, type LhMessage,
} from "../src/core/native-messages.ts";
import { findPendingToolCall } from "../src/core/pending.ts";
import { phaseAt3 } from "../src/core/phases.ts";
import { planBlocksFor } from "../src/core/plan-blocks.ts";
import { parseProbeDoneInput, parseQuizInput } from "../src/core/tool-parts.ts";
import { projectView } from "../src/core/view.ts";
import { fileAccessPolicy } from "../src/server/file-access.ts";
import { chatStore, saveImportedLesson } from "../src/store/chats.ts";

const text = z.string().trim().min(1);
const lessonFile = z.strictObject({
	id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80),
	title: text.max(200),
	pdf: text,
	goal: text,
	assessment: z.strictObject({
		summary: text,
		strands: z.array(z.strictObject({ strand: text, assessment: text })).min(1),
	}),
	plan: text,
	intro: text,
	quiz: z.strictObject({
		nodeId: text,
		type: z.enum(["predict", "check"]),
		question: text,
		details: text.optional(),
		options: z.array(z.strictObject({ label: text, value: text })).min(2),
		correctAnswer: text,
		explanation: text,
	}),
});
type Lesson = z.infer<typeof lessonFile>;

function assistant(call: ToolCall, intro?: string): LhMessage & AssistantMessage {
	return {
		id: newMessageId(), role: "assistant", timestamp: Date.now(),
		content: intro ? [{ type: "text", text: intro }, call] : [call],
		api: "faux", provider: "synthetic", model: "lesson-import", stopReason: "toolUse",
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	};
}

// Run the same local tools as a teaching turn. Only the in-memory draft
// receives the plan and handoff. No teacher, worker or provider is started.
async function prepare(draft: ChatRecord, lesson: Lesson, fingerprint: string) {
	const { messages } = draft;
	const context = {
		chatId: draft.id,
		chatStore: {
			...chatStore,
			getChat: () => draft,
			saveTree: (_id: string, tree: ChatRecord["tree"]) => { draft.tree = tree; },
		},
	};
	const handoff: LhMessage[] = [];
	const probe = probeDoneTool({ ...context, deliver: steer => handoff.push(steer) }).probe_done!;
	const plan = planTools(context).plan_init!;
	const quiz = teachQuizToolFor(context);
	async function run(tool: AgentTool, args: ToolCall["arguments"], intro?: string) {
		const id = "lesson_" + tool.name + "_" + fingerprint;
		const result = await tool.execute(id, args);
		const details = result.details as { ok?: boolean; error?: string } | null;
		if (result.isError || details?.ok === false) {
			throw new Error(details?.error ?? result.content.map(b => b.type === "text" ? b.text : "").join("\n"));
		}
		messages.push(assistant({ type: "toolCall", id, name: tool.name, arguments: args }, intro));
		// The quiz placeholder must never enter history. Its result is the learner's answer.
		if (tool === quiz) return;
		messages.push({
			id: newMessageId(), timestamp: Date.now(), role: "toolResult", toolCallId: id, toolName: tool.name,
			content: result.content, details: result.details, isError: false,
		});
	}

	const assessment = { assessment: lesson.assessment };
	if (!parseProbeDoneInput(assessment) || !parseQuizInput(lesson.quiz)) throw new Error("Invalid assessment or quiz.");
	await run(probe, assessment);
	messages.push(...handoff);
	await run(plan, { mermaid: lesson.plan });
	if (!draft.tree?.nodes.length) throw new Error("A lesson needs a plan.");
	const blocks = planBlocksFor([], messages, draft.tree, messages);
	messages.push(...blocks);
	await run(quiz, lesson.quiz, lesson.intro);
	const view = projectView(messages);
	const pending = findPendingToolCall(view, pendingQuestionOf(messages));
	if (blocks.length !== 1 || phaseAt3(view) !== "teach" || pending?.tool !== "quiz") {
		throw new Error("Lesson failed the plan and pending-question checks.");
	}
}

async function main() {
	const { positionals, values } = parseArgs({ allowPositionals: true, options: {
		apply: { type: "boolean" }, into: { type: "string" }, after: { type: "string" }, model: { type: "string" },
	} });
	const [file] = positionals;
	if (!file || positionals.length !== 1 || !process.env.LH_DATA_DIR || !path.isAbsolute(process.env.LH_DATA_DIR) ||
		(values.into !== undefined || values.after !== undefined) && (!values.into || !values.after || values.model !== undefined)) {
		throw new Error("Usage: LH_DATA_DIR=/absolute/profile/data npm run lesson:import -- lesson.json [--into CHAT_ID --after LAST_MESSAGE_ID | --model PROVIDER:MODEL] [--apply]");
	}
	const lesson = lessonFile.parse(JSON.parse(readFileSync(file, "utf8")));
	// The file chip uses the selected path. The file reader resolves aliases
	// (including macOS /var) and applies the same access rules as the tutor.
	const pdf = path.resolve(path.dirname(file), lesson.pdf);
	const source = resolveSourcePath(pdf, resolvePolicy(fileAccessPolicy()));
	if (!/\.pdf$/i.test(pdf) || /[\r\n\x60]/.test(pdf) || !statSync(source).isFile()) throw new Error("Expected a local PDF file.");
	const bytes = readFileSync(source);
	const fingerprint = createHash("sha256").update(JSON.stringify({ ...lesson, pdf })).update(bytes).digest("hex").slice(0, 32);
	const { doc, task } = await openPdfBytes(new Uint8Array(bytes));
	let pages: number;
	try {
		pages = doc.numPages;
		if (!pages) throw new Error("Empty PDF.");
		await doc.getPage(1);
	} finally {
		await task.destroy();
	}
	const attachment = "`" + pdf + "`";
	const id = values.into ?? "chat_lesson_" + lesson.id;
	const before = chatStore.getChat(id);
	if (before?.messages.some(m => m.role === "assistant" && m.model === "lesson-import" &&
		m.content.some(b => b.type === "toolCall" && b.id === "lesson_quiz_" + fingerprint))) {
		console.log("Already imported", id);
		return;
	}
	const now = new Date().toISOString();
	let draft: ChatRecord;
	if (values.into) {
		const last = before?.messages.at(-1);
		if (!before || before.id !== id || before.title !== lesson.title || before.kind === "practice" ||
			before.tree || hasProbeDone(before.messages) || hasUnresolvedQuestion(before.messages) ||
			last?.id !== values.after || last?.role !== "assistant" || last.stopReason !== "stop" ||
			!before.messages.some(m => m.role === "user" && typeof m.content === "string" && m.content.includes(attachment))) {
			throw new Error("Expected the specified unchanged, unplanned teaching conversation with this title and PDF.");
		}
		draft = { ...before, messages: [...before.messages], updatedAt: now };
	} else {
		if (before) throw new Error("Lesson id already in use. Refusing to replace a session.");
		draft = { id, title: lesson.title, createdAt: now, updatedAt: now,
			messages: [newUserMessage([lesson.title, lesson.goal, attachment].join("\n\n"))] };
		if (values.model !== undefined) {
			const model = /^([^\s:]+):(\S+)$/.exec(values.model);
			if (!model) throw new Error("Expected --model PROVIDER:MODEL");
			draft.settings = { model: { provider: model[1]!, id: model[2]! } };
		}
	}
	await prepare(draft, lesson, fingerprint);
	if (values.apply) saveImportedLesson(before, draft);
	console.log(JSON.stringify({ action: values.apply ? "saved" : "preview", profile: PATHS.data, id, title: draft.title,
		pages, nodes: draft.tree!.nodes.length, firstNode: lesson.quiz.nodeId, pending: "quiz" }));
}

main().catch(error => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
});
