import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import { tinyPdf } from "./helpers/tiny-pdf.ts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lesson-import-"));
process.env.LH_DATA_DIR = path.join(root, "data");
process.env.LH_AUTH_FILE = path.join(root, "auth.json");
after(() => fs.rmSync(root, { recursive: true, force: true }));
const { chatStore, saveImportedLesson } = await import("../src/store/chats.ts");
const { newUserMessage, pendingQuestionOf, questionCallsOf } = await import("../src/core/native-messages.ts");
const { inputAppends, parseChatInput } = await import("../src/core/input-events.ts");
const { projectView } = await import("../src/core/view.ts");
const { findPendingToolCall } = await import("../src/core/pending.ts");
const { parseQuizInput } = await import("../src/core/tool-parts.ts");
const { buildAnswer, questionDisplayOptions, resolveCorrect, toClientQuestion } = await import("../src/core/question-core.ts");

const pdf = path.join(root, "practice sheet.pdf");
fs.writeFileSync(pdf, tinyPdf([{ runs: [{ text: "Practice", x: 72, y: 720 }] }]));
const lesson = {
	id: "parity", title: "Even and odd", pdf: path.basename(pdf), goal: "Recognize even numbers.",
	assessment: { summary: "Check grouping.", strands: [{ strand: "Pairs", assessment: "Counting is familiar. Pairing is untested." }] },
	plan: "graph TD\ncount[Counting] --> pairs[Pairs] --> even[Even numbers]",
	intro: "Imagine pairing up six socks.",
	quiz: {
		nodeId: "count", type: "check", question: "How many pairs are there?",
		options: [{ label: "Three", value: "three" }, { label: "Six", value: "six" }],
		correctAnswer: "three", explanation: "Each pair uses two socks.",
	},
};
function run(data: unknown, ...args: string[]) {
	const file = path.join(root, "lesson.json");
	fs.writeFileSync(file, JSON.stringify(data));
	const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/lesson-import.ts", file, ...args], { encoding: "utf8" });
	if (result.error) throw result.error;
	return result;
}

test("preview, native plan, pending dock, grading and replay after progress", () => {
	const preview = run(lesson);
	assert.equal(preview.status, 0, preview.stderr);
	assert.match(preview.stdout, /preview/);
	assert.ok(!fs.existsSync(process.env.LH_DATA_DIR!));
	const saved = run(lesson, "--apply", "--model", "local:example");
	assert.equal(saved.status, 0, saved.stderr);
	const [summary] = chatStore.listChats();
	assert.equal(summary?.phase, "teach");
	assert.equal(summary.pendingQuestion, true);
	const record = chatStore.getChat(summary.id)!;
	assert.equal(record.settings?.model?.id, "example");
	assert.equal(record.tree?.nodes.length, 3);
	assert.ok(String(record.messages[0]?.content).includes("`" + pdf + "`"));
	assert.equal(record.turns, undefined);
	assert.equal(questionCallsOf(record.messages).length, 1);
	const view = projectView(record.messages);
	assert.equal(view.flatMap(m => m.parts).filter(p => p.type === "data-plan-block").length, 1);
	const pending = findPendingToolCall(view, pendingQuestionOf(record.messages));
	assert.ok(pending);
	const input = parseQuizInput(pending.input)!;
	const { options, optionOrder } = questionDisplayOptions(input.options, "quiz", false, pending.toolCallId);
	const q = {
		id: pending.toolCallId, kind: "quiz", question: input.question, mode: "single-select", options, optionOrder,
		correctIndices: resolveCorrect(input.correctAnswer, options).indices, explanation: input.explanation, createdAt: record.createdAt,
	} as const;
	assert.ok(!("correctIndices" in toClientQuestion(q)));
	assert.ok(!("explanation" in toClientQuestion(q)));
	assert.equal(buildAnswer(q, { values: ["six"] }).correct, false);
	const answer = buildAnswer(q, { values: ["three"] });
	assert.equal(answer.correct, true);
	const submission = parseChatInput({ type: "answer", toolCallId: pending.toolCallId, answer });
	chatStore.saveMessages(record.id, [...record.messages, ...inputAppends(record, submission)]);
	const answered = chatStore.getChat(record.id)!;
	assert.equal(pendingQuestionOf(answered.messages), null);
	assert.match(run(lesson, "--apply").stdout, /Already imported/);
	assert.notEqual(run({ ...lesson, intro: "Changed" }, "--apply").status, 0);
	assert.deepEqual(chatStore.getChat(record.id), answered);
});

test("rejects malformed input, cycles, ungradable questions and missing or corrupt PDFs before writing", () => {
	const before = chatStore.listChats();
	fs.writeFileSync(path.join(root, "bad.pdf"), "not a PDF");
	const invalidCases = [
		[{ id: "../outside" }, /Invalid string|Invalid input|Invalid format/i],
		[{ plan: "graph TD\na --> b --> a" }, /cycle/],
		[{ quiz: { ...lesson.quiz, nodeId: "absent" } }, /nodeId/],
		[{ quiz: { ...lesson.quiz, correctAnswer: "absent" } }, /Invalid assessment or quiz/],
		[{ pdf: "absent.pdf" }, /ENOENT/],
		[{ pdf: "bad.pdf" }, /PDF/i],
	] as const;
	for (const [changes, expected] of invalidCases) {
		const result = run({ ...lesson, id: "different", ...changes }, "--apply");
		assert.equal(result.status, 1, result.stdout);
		assert.match(result.stderr, expected);
	}
	assert.deepEqual(chatStore.listChats(), before);
});

test("respects the profile's permitted file locations", () => {
	const settings = path.join(process.env.LH_DATA_DIR!, "settings.json");
	fs.mkdirSync(process.env.LH_DATA_DIR!, { recursive: true });
	fs.writeFileSync(settings, JSON.stringify({ version: 1, agent: { fileAccess: { restricted: true, folders: [] } } }));
	try {
		const blocked = run({ ...lesson, id: "restricted" }, "--apply");
		assert.equal(blocked.status, 1);
		assert.match(blocked.stderr, /allowed folders/);
		assert.equal(chatStore.getChat("chat_lesson_restricted"), null);
	} finally {
		fs.unlinkSync(settings);
	}
});

test("append requires an exact target and preserves history, settings and other chats", () => {
	const other = chatStore.createChat("Another lesson");
	const target = chatStore.createChat(lesson.title);
	chatStore.saveSettings(target.id, { thinkingLevel: "medium" });
	chatStore.saveMessages(target.id, [
		newUserMessage("`" + pdf + "`"),
		{ ...fauxAssistantMessage("Let's begin.", { stopReason: "stop" }), id: "last" },
	]);
	const before = chatStore.getChat(target.id)!;
	const args = ["--apply", "--into", target.id, "--after"];
	assert.equal(run(lesson, ...args, "old").status, 1);
	assert.deepEqual(chatStore.getChat(target.id), before);
	const saved = run(lesson, ...args, "last");
	assert.equal(saved.status, 0, saved.stderr);
	const after = chatStore.getChat(target.id)!;
	assert.deepEqual(after.messages.slice(0, before.messages.length), before.messages);
	assert.deepEqual(after.settings, before.settings);
	assert.ok(pendingQuestionOf(after.messages));
	assert.throws(() => saveImportedLesson(before, after), /changed/);
	assert.match(run(lesson, ...args, "last").stdout, /Already imported/);
	assert.deepEqual(chatStore.getChat(target.id), after);
	assert.deepEqual(chatStore.getChat(other.id), other);
});
