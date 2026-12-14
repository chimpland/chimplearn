import React, { act } from "react";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import type { Dictation } from "../components/dictation.tsx";
import { setDictationActive } from "../components/dictation-state.ts";
import type { BuiltinSubmissionCapture } from "../components/plugin-submission-adapters.ts";
import { QuestionDock } from "../components/question-dock.tsx";
import type { VoiceTarget } from "../components/voice-capture.ts";
import { parseVoiceAction, type VoiceAction } from "../components/voice-commands.ts";
import { VoiceField } from "../components/voice-field.tsx";
import { VoiceSession } from "../components/voice-session.tsx";
import {
	questionDisplayOptions,
	resolveCorrect,
	type QuestionAnswerData,
	type QuestionFormDraft,
	type QuizToolInput,
} from "../src/core/question-core.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window,
	document: dom.document,
	HTMLElement: dom.window.HTMLElement,
	React,
	IS_REACT_ACT_ENVIRONMENT: true,
});

type CapturedVoiceFieldProps = {
	kind: string;
	enabled?: boolean;
	value: string;
	canSubmit?: boolean;
	onChange: (text: string) => void;
	onSubmit?: () => void;
	onSubmitChoice?: (indices: number[] | undefined, confidence?: number) => string | undefined;
	onAction?: (action: VoiceAction) => string | undefined;
};

type ReactFiber = {
	type: unknown;
	memoizedProps: unknown;
	child: ReactFiber | null;
	sibling: ReactFiber | null;
	return: ReactFiber | null;
};

function findVoiceFieldProps(host: HTMLElement): CapturedVoiceFieldProps {
	const anchor = host.querySelector('[data-testid="question-dock"]') ?? host.firstElementChild;
	assert.ok(anchor, "expected mounted QuestionDock");
	const fiberKey = Object.keys(anchor).find((k) => k.startsWith("__reactFiber$"));
	assert.ok(fiberKey, "expected React fiber on mounted DOM node");
	const start = (anchor as unknown as Record<string, ReactFiber>)[fiberKey]!;
	const walk = (node: ReactFiber | null): ReactFiber | null => {
		if (!node) return null;
		if (node.type === VoiceField) return node;
		return walk(node.child) ?? walk(node.sibling);
	};
	const found = walk(start);
	assert.ok(found, "expected VoiceField fiber inside QuestionDock");
	return found.memoizedProps as CapturedVoiceFieldProps;
}

async function withDock(
	element: React.ReactNode,
	run: (ctx: { host: HTMLElement; voiceProps: () => CapturedVoiceFieldProps; rerender: (next: React.ReactNode) => Promise<void> }) => Promise<void>,
	recording = false,
) {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	const nothing = () => {};
	const recorder: Dictation = {
		active: recording,
		levelRef: { current: 0 },
		phase: recording ? "recording" : "idle",
		destinationId: "main",
		error: null,
		toggle: nothing,
		toggleFor: nothing,
		stop: nothing,
		clearError: nothing,
		finish: async () => {},
		finishFor: async () => {},
		claimVoice: () => () => {},
		cancel: nothing,
	};
	const render = async (node: React.ReactNode) => {
		await act(async () => {
			root.render(<VoiceSession recorder={recorder}>{node}</VoiceSession>);
		});
	};
	try {
		await render(element);
		await run({ host, voiceProps: () => findVoiceFieldProps(host), rerender: render });
	} finally {
		setDictationActive(false);
		await act(async () => {
			root.unmount();
		});
		host.remove();
	}
}

const sampleQuiz: QuizToolInput = {
	type: "check",
	nodeId: "n1",
	question: "Which planet is closest to the Sun?",
	options: [
		{ label: "Mercury", value: "mercury" },
		{ label: "Venus", value: "venus" },
		{ label: "Earth", value: "earth" },
		{ label: "Mars", value: "mars" },
	],
	correctAnswer: "mercury",
	explanation: "Mercury orbits closest to the Sun.",
};

const sampleMultiQuiz: QuizToolInput = {
	type: "check",
	nodeId: "n2",
	question: "Select all prime numbers.",
	multiSelect: true,
	options: [
		{ label: "2", value: "two" },
		{ label: "3", value: "three" },
		{ label: "4", value: "four" },
		{ label: "5", value: "five" },
	],
	correctAnswer: ["two", "three", "five"],
	explanation: "2, 3, and 5 are prime.",
};

describe("parseVoiceAction — explicit choice submit & homophones", () => {
	test("combines only an explicit command with one complete confidence rating", () => {
		for (const [spoken, indices, confidence] of [
			["Submit answer C with 85% confidence.", [2], 85],
			["Submit answer A with 100% confidence.", [0], 100],
			["Submit to answer C with the confidence of 85%.", [2], 85],
			["Submit answer C with a confidence of eighty-five percent.", [2], 85],
			["Submit to answer C, I'm ninety percent confident.", [2], 90],
			["Submit answer bee. Confidence level eighty-five.", [1], 85],
			["Submit A and D, confidence 70 percent.", [0, 3], 70],
			["Submit answer C one hundred percent.", [2], 100],
			["Submit answer A at zero percent.", [0], 0],
			["Submit choice D, 57%.", [3], 57],
			["Eighty five percent confidence, submit C.", [2], 85],
			["I choose C with 80% confidence, submit.", [2], 80],
		] as const) assert.deepEqual(parseVoiceAction(spoken, true), {type:"submitChoice", indices, confidence}, spoken);
		assert.deepEqual(parseVoiceAction("Submit with 82 percent confidence.", true), {type:"submit", confidence:82});
		assert.deepEqual(parseVoiceAction("Confidence 0%, submit answer.", true), {type:"submit", confidence:0});
		assert.deepEqual(parseVoiceAction("Submit my answer and set confidence to 100%.", true), {type:"submit", confidence:100});
		for (const spoken of [
			"Do not submit C with 90% confidence.", "Should I submit C with 90% confidence?",
			"Submit answer C or D at 80%.", "Submit C at 101%.", "Submit C with -5% confidence.",
			"Submit C with 87.5% confidence.", "Submit C, 85 or 95% confidence.", "Submit C at 85%?",
			"Literal submit C at 85%.", "I'm 80% confident.", "C at 90%.", "Confidence 80%.",
			"Submit C at 80% confidence, actually 70%.", "I might submit C with 90% confidence.",
		]) assert.doesNotMatch(parseVoiceAction(spoken, true).type, /^submit/, spoken);
	});

	test("parses unambiguous whole-final single-choice submit utterances", () => {
		const cases: [string, number[]][] = [
			["Submit answer C.", [2]],
			["Submit, answer, C.", [2]],
			["Submit. Answer. C.", [2]],
			["Submit answer C, please.", [2]],
			["submit choice B", [1]],
			["Submit my answer A!", [0]],
			["Submit the option D.", [3]],
			["Submit C.", [2]],
			["submit, B", [1]],
			["Submit letter C.", [2]],
			["Send answer C.", [2]],
			["Send choice B.", [1]],
			["Submit the second option.", [1]],
			["Submit third choice.", [2]],
			["Submit answer 3.", [2]],
			["Submit answer three.", [2]],
			["Submit answer, C.", [2]],
			["Submit answer: B.", [1]],
			["Submit answer 'C'.", [2]],
			["Submit answer “B”.", [1]],
			["Submit answer C. Confirm.", [2]],
			// Common Mac speech homophones
			["Submit answer see.", [2]],
			["Submit choice sea.", [2]],
			["Submit choice be.", [1]],
			["Submit answer bee.", [1]],
			["Submit answer dee.", [3]],
			["Submit answer ay.", [0]],
			["Submit answer eh.", [0]],
			["Submit answer ef.", [5]],
			["Submit choice eff.", [5]],
			["Submit answer gee.", [6]],
			["Submit answer double u.", [22]],
			["Submit answer double you.", [22]],
			["Submit answer zee.", [25]],
			["Submit answer zed.", [25]],
			["Submit answer to.", [1]],
			["Submit choice too.", [1]],
			["Submit answer for.", [3]],
			["Submit see.", [2]],
			["Submit bee.", [1]],
			["Submit be.", [1]],
			["Submit dee.", [3]],
			// Out-of-range parses as submitChoice so the dock returns an honest error
			["Submit answer 0.", [-1]],
			["Submit answer 99.", [98]],
			["Submit answer Z.", [25]],
		];
		for (const [utterance, indices] of cases) {
			assert.deepEqual(parseVoiceAction(utterance, true), { type: "submitChoice", indices }, `choiceContext=true: ${utterance}`);
			assert.deepEqual(parseVoiceAction(utterance, false), { type: "submitChoice", indices }, `choiceContext=false: ${utterance}`);
		}
	});

	test("parses multi-choice submit utterances with conjunctions, commas, spaces, and homophones", () => {
		const cases: [string, number[]][] = [
			["Submit answers A and C.", [0, 2]],
			["Submit choices B, C, and D.", [1, 2, 3]],
			["Submit options A, C.", [0, 2]],
			["Submit answer A & D.", [0, 3]],
			["Submit answer A B.", [0, 1]],
			["Submit A B C.", [0, 1, 2]],
			["Submit A and C.", [0, 2]],
			["Submit answer be and see.", [1, 2]],
			["Submit choices bee, see, and dee.", [1, 2, 3]],
			["Submit answers 1 and 3.", [0, 2]],
			["Submit the first and third options.", [0, 2]],
			["Submit answer option A and option C.", [0, 2]],
			["Submit answer B and B.", [1]],
		];
		for (const [utterance, indices] of cases) {
			assert.deepEqual(parseVoiceAction(utterance, true), { type: "submitChoice", indices }, utterance);
		}
	});

	test("preserves ordinary { type: 'submit' } without indices", () => {
		for (const utterance of [
			"Submit answer.",
			"Submit an answer.",
			"Submit my answer.",
			"Submit the answer.",
			"Submit my work.",
			"Send message.",
			"Start session.",
			"Submit answer, confirm.",
		]) {
			const action = parseVoiceAction(utterance, true);
			assert.deepEqual(action, { type: "submit" }, utterance);
		}
	});

	test("bare and short selections choose without submitting only in choiceContext", () => {
		for (const phrase of ["I choose answer C.", "So I choose C.", "It has to be answer C.", "I think the answer is C."]) {
			assert.deepEqual(parseVoiceAction(phrase, true), { type: "choose", index: 2, remove: false });
			assert.equal(parseVoiceAction(phrase).type, "dictate");
		}
		const choiceOnly: [string, VoiceAction][] = [
			["C", { type: "choose", index: 2, remove: false }],
			["C.", { type: "choose", index: 2, remove: false }],
			["A.", { type: "choose", index: 0, remove: false }],
			["See.", { type: "choose", index: 2, remove: false }],
			["Sea.", { type: "choose", index: 2, remove: false }],
			["Be.", { type: "choose", index: 1, remove: false }],
			["Bee.", { type: "choose", index: 1, remove: false }],
			["Dee.", { type: "choose", index: 3, remove: false }],
			["Answer C.", { type: "choose", index: 2, remove: false }],
			["Answer see.", { type: "choose", index: 2, remove: false }],
			["My answer is C.", { type: "choose", index: 2, remove: false }],
			["My answer is bee.", { type: "choose", index: 1, remove: false }],
			["The answer is B.", { type: "choose", index: 1, remove: false }],
			["Answer is C.", { type: "choose", index: 2, remove: false }],
			["Option C.", { type: "choose", index: 2, remove: false }],
			["Option 2.", { type: "choose", index: 1, remove: false }],
			["Choice B.", { type: "choose", index: 1, remove: false }],
			["My choice is A.", { type: "choose", index: 0, remove: false }],
			["Letter C.", { type: "choose", index: 2, remove: false }],
			["A and C.", { type: "choose", index: 0, indices: [0, 2], remove: false }],
			["B, D.", { type: "choose", index: 1, indices: [1, 3], remove: false }],
			["My answers are A and C.", { type: "choose", index: 0, indices: [0, 2], remove: false }],
			["Options B and D.", { type: "choose", index: 1, indices: [1, 3], remove: false }],
		];
		for (const [utterance, expected] of choiceOnly) {
			assert.deepEqual(parseVoiceAction(utterance, true), expected, `choiceContext=true: ${utterance}`);
			assert.equal(parseVoiceAction(utterance, false).type, "dictate", `choiceContext=false should dictate: ${utterance}`);
		}

		// Explicit choose/pick/select/remove verbs work in both contexts
		assert.deepEqual(parseVoiceAction("Choose C.", false), { type: "choose", index: 2, remove: false });
		assert.deepEqual(parseVoiceAction("Choose see.", false), { type: "choose", index: 2, remove: false });
		assert.deepEqual(parseVoiceAction("Pick the second option.", false), { type: "choose", index: 1, remove: false });
		assert.deepEqual(parseVoiceAction("Select A and C.", false), { type: "choose", index: 0, indices: [0, 2], remove: false });
		assert.deepEqual(parseVoiceAction("Remove B.", false), { type: "choose", index: 1, remove: true });
	});

	test("never submits or misparses prose, uncertainty, negation, unsupported options, or literal escapes", () => {
		const prose = [
			"I think I should submit answer C.",
			"Don't submit answer C.",
			"Do not submit choice B.",
			"Should I submit answer C?",
			"Submit answer C?",
			"Submit an answer?",
			"Should I submit an answer?",
			"Submit an answer later.",
			"Submit answer C or D.",
			"Submit answer C maybe.",
			"Submit answer C because velocity is constant.",
			"Submit answer other.",
			"Submit other.",
			"Submit answer I don't know.",
			"Submit I don't know.",
			"Submit to.",
			"Submit for.",
			"Submit it.",
			"Submit you.",
			"Submit why.",
			"Submit a draft.",
			"Submit answer no.",
			"Submit answer yes.",
			"Submit answer all.",
			"Submit answer AB.",
			"Submit see a.",
			"Answer C is wrong.",
			"Maybe C.",
			"Not C.",
			"Answer to.",
			"Why?",
			"Oh.",
			"You.",
			"Are.",
			"Queue.",
			"Tea.",
			"5.",
			"See a.",
			"Be a.",
			"A B",
			"C or D.",
		];
		for (const utterance of prose) {
			const action = parseVoiceAction(utterance, true);
			assert.equal(action.type, "dictate", `expected dictate for: ${utterance}`);
		}
		assert.deepEqual(parseVoiceAction("I don't know.", true), { type: "unknown" });
		assert.deepEqual(parseVoiceAction("Literal submit answer C.", true), { type: "dictate", text: "submit answer C." });
		assert.deepEqual(parseVoiceAction("Literal C.", true), { type: "dictate", text: "C." });
	});
});

describe("QuestionDock — atomic choice submission, labels, guards, and native flows", () => {
	test("Tab reaches the visible notebook and returns to the row without selecting or sending", async (t) => {
		let focused: HTMLElement = document.body;
		const frames: FrameRequestCallback[] = [];
		const previousFrame = window.requestAnimationFrame;
		const previousSelection = window.getSelection;
		Object.defineProperty(document, "activeElement", { configurable: true, get: () => focused });
		window.requestAnimationFrame = callback => frames.push(callback);
		window.getSelection = () => ({ anchorNode: null, focusNode: null, rangeCount: 0 } as Selection);
		t.after(() => {
			Reflect.deleteProperty(document, "activeElement");
			window.requestAnimationFrame = previousFrame;
			window.getSelection = previousSelection;
		});
		const nextFrame = () => act(async () => { frames.splice(0).forEach(frame => frame(0)); });
		t.mock.method(HTMLElement.prototype, "focus", function (this: HTMLElement) {
			if (this.closest("[hidden]")) return;
			focused = this;
			// React was imported before LinkeDOM and uses its input polyfill.
			Object.assign(this, { attachEvent() {}, detachEvent() {} });
			this.dispatchEvent(new window.Event("focusin", { bubbles: true }));
		});
		const press = (element: HTMLElement, key: string) => act(async () => {
			element.dispatchEvent(Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key }));
		});
		for (const recording of [false, true]) {
			await withDock(
				<QuestionDock toolName="quiz" toolCallId="q-tab" input={sampleQuiz} expanded onExpand={() => {}} onSubmit={() => assert.fail("unexpected submit")} />,
				async ({ host }) => {
					const row = host.querySelector<HTMLElement>('[data-kbdrow="0"]')!;
					const editor = host.querySelector<HTMLElement>(recording ? '[aria-label="Edit spoken lines"]' : '[data-testid="thinking-field"] [role="textbox"]')!;
					await press(row, "Tab");
					assert.ok(focused === editor, "Tab from a row should reach the visible editor");
					await press(focused, "Tab");
					assert.ok(focused === row);
					if (!recording) return;
					await press(row, "Tab");
					await press(editor, " ");
					assert.equal(row.getAttribute("aria-checked"), "false", "the pencil button owns Space");
					await act(async () => editor.click());
					await nextFrame();
					assert.ok(focused === host.querySelector(".voice-source"), "opening the pencil enters its editor");
					await press(focused, "Tab");
					assert.ok(focused === row);
					await press(focused, "Tab");
					assert.ok(focused === host.querySelector(".voice-source"));
					assert.match(host.textContent!, /↵ newline/);
					assert.doesNotMatch(host.textContent!, /↵ submits/);
					const command = host.querySelector<HTMLButtonElement>('[aria-label="Type a voice command"]')!;
					await act(async () => { command.focus(); command.click(); });
					await nextFrame();
					assert.ok(focused === host.querySelector(".voice-keyboard input"));
					await press(focused, "Tab");
					await press(row, "Tab");
					assert.ok(focused === host.querySelector(".voice-keyboard input"));
					assert.match(host.textContent!, /↵ applies/);
				},
				recording,
			);
		}
	});

	test("spoken and keyboard choices reveal the live scroller without an adaptive layout request", async () => {
		await withDock(
			<QuestionDock toolName="quiz" toolCallId="q-scroll" input={sampleQuiz} expanded onExpand={() => {}} onSubmit={() => assert.fail("unexpected submit")} />,
			async ({ host, voiceProps }) => {
				const area = host.querySelector<HTMLElement>("[data-question-options]")!;
				const rows = [...area.querySelectorAll<HTMLElement>("[data-kbdrow]")];
				const rect = (top: number, height: number) => ({ top, bottom: top + height, height } as DOMRect);
				// Only the nested list scrolls in the wide workspace.
				Object.defineProperties(area, { clientHeight: {value: 100}, clientTop: {value: 0}, scrollHeight: {value: 240} });
				area.scrollTop = 0;
				area.getBoundingClientRect = () => rect(0, 100);
				rows.forEach((row, i) => { row.getBoundingClientRect = () => rect(i * 48 - area.scrollTop, 40); });
				await act(async () => { voiceProps().onAction!({ type: "choose", index: 3, remove: false }); });
				assert.equal(rows[3]!.getAttribute("aria-checked"), "true");
				assert.ok(rows[3]!.getBoundingClientRect().bottom <= 100, "D is visible");
				await act(async () => { voiceProps().onAction!({ type: "unknown" }); });
				assert.ok(rows[4]!.getBoundingClientRect().bottom <= 100, "the unknown option is visible");
				await act(async () => { host.dispatchEvent(Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key: "ArrowDown" })); });
				assert.ok(area.scrollTop <= 0, "keyboard navigation reveals the first row in DOM order");
			},
			true,
		);
	});

	test("renders subtle letter labels on single-select and multi-select, and exposes onSubmitChoice only on valid select questions", async () => {
		await withDock(
			<QuestionDock toolName="quiz" toolCallId="q-single" input={sampleQuiz} expanded onExpand={() => {}} onSubmit={() => {}} />,
			async ({ host, voiceProps }) => {
				const letters = [...host.querySelectorAll("[data-option-letter]")].map((el) => el.textContent);
				assert.deepEqual(letters, ["A", "B", "C", "D"]);
				assert.equal(typeof voiceProps().onSubmitChoice, "function");
			},
		);

		await withDock(
			<QuestionDock toolName="quiz" toolCallId="q-multi" input={sampleMultiQuiz} expanded onExpand={() => {}} onSubmit={() => {}} />,
			async ({ host, voiceProps }) => {
				const letters = [...host.querySelectorAll("[data-option-letter]")].map((el) => el.textContent);
				assert.deepEqual(letters, ["A", "B", "C", "D"]);
				assert.equal(typeof voiceProps().onSubmitChoice, "function");
			},
		);

		await withDock(
			<QuestionDock
				toolName="explain"
				toolCallId="q-explain"
				input={{ question: "Explain inertia.", correctAnswer: "Resistance to change in velocity." }}
				expanded
				onExpand={() => {}}
				onSubmit={() => {}}
			/>,
			async ({ voiceProps }) => {
				assert.equal(voiceProps().onSubmitChoice, undefined);
			},
		);

		await withDock(
			<QuestionDock
				toolName="ask_user_question"
				toolCallId="q-text-ask"
				input={{ question: "What topic next?" }}
				expanded
				onExpand={() => {}}
				onSubmit={() => {}}
			/>,
			async ({ voiceProps }) => {
				assert.equal(voiceProps().onSubmitChoice, undefined);
			},
		);
	});

	test("atomically selects and submits single-select quiz after synchronous mic cancel, preserving grading and drafts", async () => {
		const submitted: QuestionAnswerData[] = [];
		const drafts: QuestionFormDraft[] = [];
		const display = questionDisplayOptions(sampleQuiz.options, "quiz", false, "q-atomic-1");
		const correctZeroBased = resolveCorrect(sampleQuiz.correctAnswer, display.options).indices[0]! - 1;

		await withDock(
			<QuestionDock
				toolName="quiz"
				toolCallId="q-atomic-1"
				input={sampleQuiz}
				expanded
				onExpand={() => {}}
				onSubmit={(answer) => submitted.push(answer)}
				onSaveDraft={(draft) => drafts.push(draft)}
			/>,
			async ({ host, voiceProps }) => {
				const props = voiceProps();
				// Simulate live dictation active when VoiceField invokes onSubmitChoice synchronously
				setDictationActive(true);
				let result: string | undefined;
				await act(async () => {
					props.onChange("Closest orbit to the Sun.");
					assert.equal(props.onAction?.({ type: "confidence", percent: 90 }), "Confidence 90%");
					result = props.onSubmitChoice!([correctZeroBased]);
					// Accepted synchronously, native submit deferred to microtask until after mic cancel
					assert.equal(result, undefined);
					assert.equal(submitted.length, 0, "native submit must wait for microtask after sync mic cancel");
					// VoiceField cancels the mic synchronously right after acceptance
					setDictationActive(false);
				});

				assert.equal(submitted.length, 1);
				assert.equal(submitted[0]!.correct, true);
				assert.equal(submitted[0]!.confidence, 90);
				assert.equal(submitted[0]!.thinking, "Closest orbit to the Sun.");
				assert.deepEqual(submitted[0]!.answers.map((a) => a.value), ["mercury"]);
				assert.deepEqual(submitted[0]!.optionOrder, display.optionOrder);
				assert.equal(drafts.length, 1);
				assert.deepEqual([...drafts[0]!.selection.selected], [correctZeroBased]);
				assert.equal(drafts[0]!.thinking, "Closest orbit to the Sun.");
				assert.equal(host.querySelectorAll('[role="radio"]')[correctZeroBased]?.getAttribute("aria-checked"), "true");
			},
		);
	});

	test("atomically submits multi-select quiz choices and grades exact set", async () => {
		const submitted: QuestionAnswerData[] = [];
		const display = questionDisplayOptions(sampleMultiQuiz.options, "quiz", true, "q-multi-submit");
		const correctZeroBased = resolveCorrect(sampleMultiQuiz.correctAnswer, display.options).indices.map((i) => i - 1);

		await withDock(
			<QuestionDock
				toolName="quiz"
				toolCallId="q-multi-submit"
				input={sampleMultiQuiz}
				expanded
				onExpand={() => {}}
				onSubmit={(answer) => submitted.push(answer)}
			/>,
			async ({ voiceProps }) => {
				await act(async () => {
					// Pass in reverse order to confirm deterministic ordering and exact-set grading
					const err = voiceProps().onSubmitChoice!([...correctZeroBased].reverse());
					assert.equal(err, undefined);
				});
				assert.equal(submitted.length, 1);
				assert.equal(submitted[0]!.correct, true);
				assert.deepEqual(
					submitted[0]!.answers.map((a) => a.value).sort(),
					["five", "three", "two"],
				);
			},
		);
	});

	test("a delayed plugin capture and a restored draft retain the exact spoken percentage", async () => {
		const captures: BuiltinSubmissionCapture[] = [];
		const drafts: QuestionFormDraft[] = [];
		const quiz = (draft?: QuestionFormDraft) =>
			<QuestionDock key={draft ? "restored" : "first"} toolName="quiz" toolCallId="rated" input={sampleQuiz}
				expanded onExpand={() => {}} initialDraft={draft}
				onSubmit={() => assert.fail("onPrepareSubmission should own delivery")}
				onPrepareSubmission={capture => captures.push(capture)}
				onSaveDraft={draft => drafts.push(draft)} />;
		await withDock(quiz(), async ({host, voiceProps, rerender}) => {
			await act(async () => {
				assert.equal(voiceProps().onSubmitChoice!([2], 83), undefined);
				assert.equal(typeof voiceProps().onSubmitChoice!([1], 37), "string");
			});
			assert.equal(captures.length,1);
			await act(async () => { voiceProps().onAction!({type:"confidence",percent:70}); });
			const req = captures[0]!.capture();
			assert.equal(req.confidence,83);
			assert.equal(drafts[0]?.confidencePercent,83);
			await rerender(quiz(drafts[0]));
			assert.equal(host.querySelector('[data-testid="confidence-value"]')?.textContent,"83%");
			assert.equal(host.querySelector('[data-testid="confidence-slider"]')?.getAttribute("aria-valuetext"),"83 percent");
			assert.equal(host.querySelectorAll('[role="radio"]')[2]?.getAttribute("aria-checked"),"true");
		});
	});

	test("routes atomic choice submission through plugin onPrepareSubmission and saves drafts", async () => {
		const captures: BuiltinSubmissionCapture[] = [];
		const drafts: QuestionFormDraft[] = [];

		await withDock(
			<QuestionDock
				toolName="ask_user_question"
				toolCallId="q-plugin-ask"
				input={{
					question: "Pick a focus.",
					options: [
						{ label: "Kinematics", value: "kinematics" },
						{ label: "Dynamics", value: "dynamics" },
					],
				}}
				expanded
				onExpand={() => {}}
				onSubmit={() => assert.fail("onPrepareSubmission should own delivery")}
				onPrepareSubmission={(capture) => captures.push(capture)}
				onSaveDraft={(draft) => drafts.push(draft)}
			/>,
			async ({ voiceProps }) => {
				await act(async () => {
					voiceProps().onChange("Forces next.");
					assert.equal(typeof voiceProps().onSubmitChoice!([0], 85), "string", "non-quiz must not silently discard confidence");
					const err = voiceProps().onSubmitChoice!([1]);
					assert.equal(err, undefined);
				});
				assert.equal(captures.length, 1);
				assert.equal(captures[0]!.isCurrent(), true);
				const req = captures[0]!.capture();
				assert.deepEqual(req.values, ["dynamics"]);
				assert.equal(req.dontKnow, false);
				assert.equal(req.other, undefined);
				assert.equal(req.thinking, "Forces next.");
				assert.equal(drafts.length, 1);
				assert.deepEqual([...drafts[0]!.selection.selected], [1]);
			},
		);
	});

	test("rejects out-of-range, multi-choice on single-select, disabled/collapsed/overlay states, and rapid double-submit without mutating selection", async () => {
		const submitted: QuestionAnswerData[] = [];
		await withDock(
			<QuestionDock
				toolName="quiz"
				toolCallId="q-guards"
				input={sampleQuiz}
				expanded
				onExpand={() => {}}
				onSubmit={(answer) => submitted.push(answer)}
			/>,
			async ({ host, voiceProps, rerender }) => {
				// Pre-select option A so we can verify rejected submits don't clobber it
				await act(async () => {
					voiceProps().onAction?.({ type: "choose", index: 0, remove: false });
				});
				assert.equal(host.querySelectorAll('[role="radio"]')[0]?.getAttribute("aria-checked"), "true");

				// Invalid indices
				for (const bad of [[], [-1], [4], [99], [NaN], [1.5], [0, 1]]) {
					const err = voiceProps().onSubmitChoice!(bad);
					assert.equal(typeof err, "string", `expected error string for ${JSON.stringify(bad)}`);
				}

				// Modal overlay blocks submit
				const dialog = document.createElement("div");
				dialog.setAttribute("role", "dialog");
				document.body.append(dialog);
				try {
					assert.equal(typeof voiceProps().onSubmitChoice!([1]), "string");
				} finally {
					dialog.remove();
				}

				// Compacting blocks submit
				await rerender(
					<QuestionDock toolName="quiz" toolCallId="q-guards" input={sampleQuiz} expanded compactionRunning onExpand={() => {}} onSubmit={(a) => submitted.push(a)} />,
				);
				assert.equal(typeof voiceProps().onSubmitChoice!([1]), "string");

				// Preparing blocks submit
				await rerender(
					<QuestionDock toolName="quiz" toolCallId="q-guards" input={sampleQuiz} expanded preparing onExpand={() => {}} onSubmit={(a) => submitted.push(a)} />,
				);
				assert.equal(typeof voiceProps().onSubmitChoice!([1]), "string");

				// Collapsed dock blocks submit
				await rerender(
					<QuestionDock toolName="quiz" toolCallId="q-guards" input={sampleQuiz} expanded={false} onExpand={() => {}} onSubmit={(a) => submitted.push(a)} />,
				);
				assert.equal(typeof voiceProps().onSubmitChoice!([1]), "string");

				// Re-enable and verify selection is still untouched at A and nothing submitted
				await rerender(
					<QuestionDock toolName="quiz" toolCallId="q-guards" input={sampleQuiz} expanded onExpand={() => {}} onSubmit={(a) => submitted.push(a)} />,
				);
				assert.equal(submitted.length, 0);
				assert.equal(host.querySelectorAll('[role="radio"]')[0]?.getAttribute("aria-checked"), "true");

				// Rapid duplicate synchronous calls before microtask: only the first submits
				await act(async () => {
					assert.equal(voiceProps().onSubmitChoice!([2]), undefined);
					assert.equal(typeof voiceProps().onSubmitChoice!([3]), "string");
				});
				assert.equal(submitted.length, 1);
				assert.equal(submitted[0]!.answers[0]!.index, 3);
			},
		);
	});

	test("guards rapid consecutive 'choose B' then 'submit' and text final then 'submit' without intervening render", async () => {
		const selectSubmitted: QuestionAnswerData[] = [];
		await withDock(
			<QuestionDock
				toolName="quiz"
				toolCallId="q-rapid-select"
				input={sampleQuiz}
				expanded
				onExpand={() => {}}
				onSubmit={(answer) => selectSubmitted.push(answer)}
			/>,
			async ({ voiceProps }) => {
				const props = voiceProps();
				// No intervening render between choose B, confidence 70%, thinking text, and submit
				await act(async () => {
					assert.equal(props.onAction?.({ type: "choose", index: 1, remove: false }), "Selected B");
					assert.equal(props.onAction?.({ type: "confidence", percent: 70 }), "Confidence 70%");
					props.onChange("Rapid reasoning.");
					props.onSubmit?.();
				});
				assert.equal(selectSubmitted.length, 1);
				assert.equal(selectSubmitted[0]!.answers[0]!.index, 2);
				assert.equal(selectSubmitted[0]!.confidence, 70);
				assert.equal(selectSubmitted[0]!.thinking, "Rapid reasoning.");
			},
		);

		const textSubmitted: QuestionAnswerData[] = [];
		await withDock(
			<QuestionDock
				toolName="explain"
				toolCallId="q-rapid-text"
				input={{ question: "Why?", correctAnswer: "Because." }}
				expanded
				onExpand={() => {}}
				onSubmit={(answer) => textSubmitted.push(answer)}
			/>,
			async ({ voiceProps }) => {
				const props = voiceProps();
				await act(async () => {
					props.onChange("Momentum is conserved.");
					props.onSubmit?.();
				});
				assert.equal(textSubmitted.length, 1);
				assert.equal(textSubmitted[0]!.text, "Momentum is conserved.");
			},
		);
	});

	test("keeps native click + typed thinking + Submit button path intact", async () => {
		const submitted: QuestionAnswerData[] = [];
		await withDock(
			<QuestionDock
				toolName="quiz"
				toolCallId="q-typed"
				input={sampleQuiz}
				expanded
				onExpand={() => {}}
				onSubmit={(answer) => submitted.push(answer)}
			/>,
			async ({ host }) => {
				await act(async () => {
					host.querySelectorAll<HTMLButtonElement>('[role="radio"]')[0]!.click();
					const editor = host.querySelector<HTMLElement>('[data-testid="thinking-field"] [data-file-path-input]')!;
					editor.textContent = "Typed reasoning.";
					editor.dispatchEvent(new window.Event("input", { bubbles: true }));
				});
				await act(async () => {
					host.querySelector("form")!.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
				});
				assert.equal(submitted.length, 1);
				assert.equal(submitted[0]!.answers[0]!.index, 1);
				assert.equal(submitted[0]!.thinking, "Typed reasoning.");
			},
		);
	});

	test("end-to-end VoiceSession + VoiceField + QuestionDock: bare select, explicit homophone submit, multi-choice submit, and partial/prose/model-reply guards", async (t) => {
		const host = document.createElement("div");
		document.body.append(host);
		const root = createRoot(host);
		let target: VoiceTarget | undefined;
		let cancels = 0;
		const nothing = () => {};
		const recorder: Dictation = {
			active: true,
			levelRef: { current: 0 },
			phase: "recording",
			destinationId: "main",
			error: null,
			toggle: nothing,
			toggleFor: nothing,
			stop: nothing,
			clearError: nothing,
			finish: async () => {},
			finishFor: async () => {},
			claimVoice: (editor) => {
				target = editor;
				return () => { target = undefined; };
			},
			cancel: () => {
				cancels++;
				setDictationActive(false);
				target?.end();
			},
		};
		const submitted: QuestionAnswerData[] = [];
		const speak = async (words: string) => {
			await act(async () => { target!.final(words); });
		};
		let modelReply!: (res: Response) => void;
		t.mock.method(globalThis, "fetch", async () => new Promise<Response>((resolve) => { modelReply = resolve; }));

		try {
			await act(async () => {
				root.render(
					<VoiceSession recorder={recorder}>
						<QuestionDock
							toolName="quiz"
							toolCallId="q-e2e-single"
							input={sampleQuiz}
							expanded
							onExpand={() => {}}
							onSubmit={(answer) => submitted.push(answer)}
						/>
					</VoiceSession>,
				);
			});
			assert.ok(target && target.eligible());

			// Interim partial never selects or sends
			await act(async () => { target!.partial("Submit answer C."); });
			assert.equal(submitted.length, 0);

			// Prose mentioning submit answer C dictates into thinking without sending
			await speak("I think I should submit answer C.");
			assert.equal(submitted.length, 0);

			// Model edit reply containing "Submit answer C." is data, never executed as a command
			await speak("Edit my work, rewrite.");
			await act(async () => { modelReply(Response.json({ lines: ["Submit answer C."] })); });
			assert.equal(submitted.length, 0);

			// Bare "B." selects without submitting; "Answer C." moves selection to C without submitting
			await speak("B.");
			assert.equal(host.querySelectorAll('[role="radio"]')[1]?.getAttribute("aria-checked"), "true");
			assert.equal(submitted.length, 0);
			await speak("My answer is see.");
			assert.equal(host.querySelectorAll('[role="radio"]')[2]?.getAttribute("aria-checked"), "true");
			assert.equal(submitted.length, 0);

			// Out-of-range explicit submit refuses without sending
			await speak("Submit answer Z.");
			assert.equal(submitted.length, 0);

			// Explicit whole-final homophone submit cancels mic synchronously and submits via native grading
			setDictationActive(true);
			await speak("Submit choice bee.");
			assert.equal(cancels, 1);
			assert.equal(submitted.length, 1);
			assert.equal(submitted[0]!.answers[0]!.index, 2);

			// Multi-select QuestionDock end-to-end
			const multiSubmitted: QuestionAnswerData[] = [];
			await act(async () => {
				root.render(
					<VoiceSession recorder={recorder}>
						<QuestionDock
							key="q-e2e-multi"
							toolName="quiz"
							toolCallId="q-e2e-multi"
							input={sampleMultiQuiz}
							expanded
							onExpand={() => {}}
							onSubmit={(answer) => multiSubmitted.push(answer)}
						/>
					</VoiceSession>,
				);
			});
			await speak("Submit choices A and C.");
			assert.equal(multiSubmitted.length, 1);
			assert.deepEqual(multiSubmitted[0]!.answers.map((a) => a.index), [1, 3]);
		} finally {
			setDictationActive(false);
			await act(async () => { root.unmount(); });
			host.remove();
		}
	});
});
