import React, { act, useState } from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import type { Dictation } from "../components/dictation.tsx";
import { PracticeDock } from "../components/practice-dock.tsx";
import { QuestionDock } from "../components/question-dock.tsx";
import { makeVoiceSheet, typedSheet, unaided, VoiceField } from "../components/voice-field.tsx";
import { VoiceSession, continueVoiceInto } from "../components/voice-session.tsx";
import { StudyRoom } from "../components/study/studio.tsx";
import { StudyLauncher } from "../components/study/context.tsx";
import { lessonRequest } from "../components/voice-lessons.ts";
import { connectNeon } from "../components/voice-setup.tsx";
import { openingTitle } from "../components/start-session.ts";
import { createUtteranceBuffer, type VoiceTarget } from "../components/voice-capture.ts";
import { correctVoiceLines, freeResponsePart, parseVoiceAction } from "../components/voice-commands.ts";
import { formatVoiceWork } from "../src/core/voice-math.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement, React,
	IS_REACT_ACT_ENVIRONMENT: true,
});

async function withEditor(children: React.ReactNode, test: (context: {
	host: HTMLElement; speak: (words: string) => Promise<void>; target: VoiceTarget;
}) => Promise<void>, idle = false) {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	let target: VoiceTarget | undefined;
	const nothing = () => {};
	const recorder: Dictation = {
		active: !idle, levelRef: { current: 0 }, phase: idle ? "idle" : "recording", destinationId: "main", error: null,
		toggle: nothing, toggleFor: nothing, stop: nothing, clearError: nothing,
		finish: async () => {}, finishFor: async () => {},
		claimVoice: editor => { target = editor; return () => { target = undefined; }; },
		cancel: () => target?.end(),
	};
	try {
		await act(async () => root.render(<VoiceSession recorder={recorder}>{children}</VoiceSession>));
		assert.ok(target && target.eligible(), "the visible editor should own speech");
		await test({ host, target, speak: async words => { await act(async () => target!.final(words)); } });
	} finally {
		await act(async () => root.unmount());
		host.remove();
	}
}

test("keyboard math preserves paragraphs, file references, existing markup and deliberate line breaks", () => {
	for (const text of [
		"Part A\n\nThe net impulse is 0 because the external forces cancel.",
		"That's $5 + 32$ in the diagram.", "Submit answer B.", "1. Opening question\n2. Final answer",
		"~~~ts\nx=2+2\n~~~", "5 *\n\n32", "Here is the file /tmp/lesson-2.txt",
	]) assert.equal(typedSheet(text).markdown, text);
	const text = "Part A\nx = 3\ny = 4\nsqrt(x^2 + y^2)\n\nPart B\nThat agrees with my estimate.";
	const sheet = typedSheet(text);
	assert.equal(sheet.lines.join("\n"), text);
	assert.equal(sheet.markdown, "Part A\n$x = 3$\n$y = 4$\n$\\sqrt{x^2 + y^2} = \\sqrt{3^2 + 4^2} = 5$\n\nPart B\nThat agrees with my estimate.");
	assert.equal(typedSheet("3cos(30°)").markdown, "$3 \\cos(30^\\circ) = 2.5981$");
});

test("typing and editing update the equation the tutor receives, and Clear can be undone", async () => {
	let answer = "";
	function Editor() {
		const [value, setValue] = useState("");
		return <VoiceField kind="answer" value={value} onChange={text => { answer = text; setValue(text); }}>
			{field => <input value={field.value} onInput={event => field.onValueChange(event.currentTarget.value)}/>}
		</VoiceField>;
	}
	await withEditor(<Editor/>, async ({host}) => {
		const input = host.querySelector("input")!;
		assert.ok(host.querySelector(".notebook-example"));
		assert.equal(input.value, "");
		assert.equal(answer.length, 0);
		const type = (text: string) => act(async () => {
			input.value = text;
			input.dispatchEvent(new dom.window.Event("input", {bubbles: true}));
		});
		await type("5*32");
		assert.equal(host.querySelector(".notebook-example"), null);
		assert.equal(input, host.querySelector("input"), "preserve the editor and caret");
		assert.equal(input.value, "5*32");
		assert.equal(answer, "5*32");
		assert.doesNotMatch(host.querySelector(".voice-preview")!.textContent!, /160/);
		const toggle = () => act(async () => { host.querySelector<HTMLElement>(".cl-calc")!.click(); });
		await toggle();
		assert.equal(answer, "$5 \\cdot 32 = 160$");
		assert.equal(host.querySelector(".voice-preview [data-tex]")!.getAttribute("data-tex"), String(answer).slice(1, -1));
		await toggle();
		assert.equal(answer, "5*32");
		await toggle();
		await type("5*33");
		assert.equal(answer, "$5 \\cdot 33 = 165$");
		const action = (name: string) => act(async () => {
			[...host.querySelectorAll("button")].find(b => b.textContent === name)!.click();
		});
		await action("Clear");
		assert.equal(answer, "");
		assert.ok(host.querySelector(".notebook-example"));
		assert.equal(host.querySelector(".voice-preview"), null);
		await action("Undo");
		assert.equal(host.querySelector(".notebook-example"), null);
		assert.equal(input.value, "5*33");
		assert.equal(answer, "$5 \\cdot 33 = 165$");
		assert.equal(host.querySelector(".voice-pad"), null);
	}, true);
});

test("typing reasoning holds the equation in view until the reader scrolls back to the end", async () => {
	function Editor() {
		const [value, setValue] = useState("");
		return <VoiceField kind="choice" value={value} onChange={setValue}>
			{field => <textarea value={field.value} onInput={event => field.onValueChange(event.currentTarget.value)}/>}
		</VoiceField>;
	}
	await withEditor(<Editor/>, async ({ host }) => {
		const input = host.querySelector("textarea")!;
		const type = (text: string) => act(async () => {
			input.value = text;
			input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
		});
		const lines = Array.from({ length: 16 }, (_, i) => "x = " + (i + 1)).join("\n");
		await type(lines);
		const preview = host.querySelector<HTMLElement>(".voice-preview")!;
		// LinkeDOM has no layout. Model four visible rows and clamp like the browser.
		let top = 0;
		Object.defineProperties(preview, {
			clientHeight: { value: 100 }, scrollHeight: { get: () => preview.childElementCount * 25 },
			clientWidth: { value: 200 }, scrollWidth: { value: 400 },
			scrollTop: { get: () => top, set: (y: number) => { top = Math.min(y, preview.scrollHeight - 100); } },
		});
		await type(lines + "\ny = 2");
		assert.equal(top, preview.scrollHeight - 100);
		const scroll = (y: number) => {
			preview.scrollTop = y;
			preview.dispatchEvent(new dom.window.Event("scroll"));
		};
		// The editor may render between a trackpad gesture and the
		// browser's next scroll event. The first keystroke must hold too.
		preview.scrollTop = 80;
		await type(lines + "\ny = 23");
		assert.equal(top, 80);
		preview.scrollLeft = 30;
		scroll(125);
		await type(lines + "\ny = 25");
		await type(lines + "\ny = 25\nz = 3");
		assert.equal(top, 125);
		assert.equal(preview.scrollLeft, 30);
		assert.equal(host.querySelector("textarea"), input);
		scroll(preview.scrollHeight);
		await type(lines + "\ny = 25\nz = 3\nx + y");
		assert.equal(top, preview.scrollHeight - 100);
		assert.equal(preview.scrollLeft, 30);
	}, true);
});

test("keeping a preview equation is local and a recalculation retires it", async () => {
	let markdown = "";
	function Editor() {
		const [value, setValue] = useState("");
		return <VoiceField kind="choice" value={value} onChange={text => { markdown = text; setValue(text); }}>
			{field => <input value={field.value} onInput={e => field.onValueChange(e.currentTarget.value)}/>}
		</VoiceField>;
	}
	await withEditor(<Editor/>, async ({ host }) => {
		const input = host.querySelector("input")!;
		const type = (text: string) => act(async () => {
			input.value = text;
			input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
		});
		const lines = "x = 5\nx * 32";
		await type(lines);
		assert.doesNotMatch(markdown, /160/);
		await act(async () => host.querySelector<HTMLButtonElement>(".cl-calc")!.click());
		const button = host.querySelector<HTMLButtonElement>('[aria-label="Keep equation 2 in view"]')!;
		assert.equal(button.type, "button");
		await act(async () => button.click());
		assert.equal(markdown, typedSheet(lines).markdown);
		await type(lines + "\nI will check the units.");
		assert.equal(host.querySelectorAll(".voice-preview > div:not([hidden])").length, 1);
		assert.match(host.querySelector(".voice-preview[data-held] [aria-pressed=true]")!.parentElement!.textContent!, /160/);
		await type("x = 6\nx * 32\nI will check the units.");
		assert.equal(host.querySelector(".voice-preview[data-held]"), null);
		assert.match(markdown, /192/);
		assert.doesNotMatch(markdown, /160|Show all|Keep equation/);
	}, true);
});

test("the blank notebook demonstrates a real calculation without creating a step or a saved value", async () => {
	const example = typedSheet("x = 5\nx × 32");
	assert.deepEqual(example.work?.variables.map(v => [v.id, v.value]), [["x", "5"]]);
	assert.equal(example.work?.result, "$160$");
	assert.equal(makeVoiceSheet(["x equals five", "x times thirty-two"]).work?.result, "$160$");
	const sent: string[] = [];
	await withEditor(<PracticeDock problemCallId="empty-page" input={{statement:"Explain your thinking."}} expanded onExpand={()=>{}}
		onSubmit={text=>sent.push(text)}/>, async ({host,target,speak}) => {
		const guide = () => host.querySelector(".notebook-example");
		assert.match(guide()!.textContent!, /160/);
		assert.equal(host.querySelector('[role="log"] .notebook-example, .voice-step, .voice-values'), null);
		await act(async()=>target.partial("My first thought"));
		assert.equal(guide(), null);
		await speak("The forces balance.");
		assert.equal(guide(), null);
		await speak("Submit answer.");
		assert.deepEqual(sent, ["The forces balance."]);
	});
});

test("Mac speech recovers FRQ headings without interpreting ordinary prose or a letter as a section", () => {
	for (const raw of ["Part A.", "Car day.", "Part Alpha."]) {
		assert.deepEqual(freeResponsePart(raw), {heading:"Part A", rest:"", jump:false});
	}
	assert.equal(freeResponsePart("For par day, initial velocity is negative 1.")?.rest, "initial velocity is negative 1.");
	assert.equal(freeResponsePart("Go to Parday.")?.jump, true);
	assert.equal(freeResponsePart("Show par day.")?.heading, "Part A");
	assert.equal(freeResponsePart("Card C.")?.heading, "Part C");
	assert.deepEqual(freeResponsePart("Car day velocity at 1 equals 1 squared minus 4."), {
		heading: "Part A", rest: "velocity at 1 equals 1 squared minus 4.", jump: false,
	});
	assert.equal(freeResponsePart("Car day velocity at the track was high."), undefined);
	assert.equal(freeResponsePart("Card B velocity at 3 equals 3 squared minus 4.")?.heading, "Part B");
	assert.equal(freeResponsePart("Part one.")?.heading, "Part 1");
	for (const raw of ["Card C has the highest value.", "A.", "Car day was fun.", "Show part B and submit."]) assert.equal(freeResponsePart(raw), undefined);
});

test("free response keeps parts and dictated math together without showing the rubric or treating parts as choices", async () => {
	const sent: { text?: string; committed?: string; correct?: boolean }[] = [];
	const rubric = "Hidden solution and grading criteria";
	await withEditor(<QuestionDock toolName="explain" toolCallId="frq" expanded onExpand={() => {}}
		input={{ question: "(a) Derive the force. (b) What changes if the mass doubles?", correctAnswer: rubric, type: "check", nodeId: "force" }}
		onSubmit={answer => sent.push(answer)} />, async ({host, speak}) => {
		assert.match(host.textContent!, /FRQ · Free response/);
		assert.doesNotMatch(host.textContent!, /Hidden solution/);
		assert.equal(host.querySelectorAll('[role="radio"]').length, 0);
		await speak("Part A, mass is 2 kilograms.");
		await speak("Acceleration is 3 meters per second square.");
		await speak("Calculate force. Part B, at fixed acceleration the force doubles.");
		await speak("Show part B.");
		assert.match(host.querySelector(".voice-step[data-located]")!.textContent!, /Part B/);
		await speak("Submit answer C.");
		assert.equal(sent.length, 0);
		await speak("Submit answer.");
		assert.equal(sent.length, 1);
		assert.match(sent[0]!.text!, /Part A.*6\\,\\text\{N\}.*Part B.*force doubles/s);
		assert.doesNotMatch(sent[0]!.text!, /submit|hidden solution/i);
		assert.equal(sent[0]!.committed, rubric);
		assert.equal(sent[0]!.correct, undefined);
	});
});

test("an FRQ shows function substitutions on the dictated line and submits the math with the reasoning", async () => {
	const answers: string[] = [];
	await withEditor(<QuestionDock toolName="explain" toolCallId="motion" expanded onExpand={() => {}}
		input={{ question: "Given $v(t)=t^2-4$, find velocity at one and three seconds.", type: "check", correctAnswer: "private rubric", nodeId: "motion" }}
		onSubmit={answer => answers.push(answer.text!)} />, async ({host, speak}) => {
		await speak("Calculator on.");
		const rows = () => [...host.querySelectorAll(".voice-step")];
		const math = (row: number) => rows()[row]?.querySelector("[data-tex]")?.getAttribute("data-tex")
			?.replace(/\\(?:left|right)|[\s{}]/g, "");
		await speak("Part A.");
		await speak("Velocity at one equals one squared -4.");
		assert.equal(rows().length, 2);
		assert.match(math(1) ?? "", /^v\(1\)=1\^2-4=-3$/);
		await speak("The signs are opposite, so the particle slows down.");
		await speak("Part B. Velocity at three.");
		await speak("Equals, um, equals three squared minus four.");
		assert.equal(rows().length, 5);
		assert.match(math(4) ?? "", /^v\(3\)=3\^2-4=5$/);
		await speak("Show part A.");
		assert.match(host.querySelector(".voice-step[data-located]")!.textContent!, /Part A/);
		assert.deepEqual(answers, []);
		await speak("Submit answer.");
		assert.equal(answers.length, 1);
		assert.match(answers[0]!, /Part A.*-3.*The signs are opposite.*Part B.*=\s*5/s);
		assert.doesNotMatch(answers[0]!, /private rubric|submit|squared/i);
	});
});

test("a pause before times time and a dropped time in times squared keep one FRQ equation and no phantom value", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const sent: string[] = [];
	const tick = (ms: number) => act(async () => { t.mock.timers.tick(ms); });
	await withEditor(<QuestionDock toolName="explain" toolCallId="cliff" expanded onExpand={() => {}}
		input={{question: "A ball starts at $37^\\circ$ above the horizontal.", type: "check", correctAnswer: "private", nodeId: "motion"}}
		onSubmit={answer => sent.push(answer.text!)} />, async ({host, speak, target}) => {
		const tex = () => host.querySelector(".voice-step[data-line='1'] [data-tex]")?.getAttribute("data-tex") ?? "";
		const rows = () => host.querySelectorAll(".voice-step").length;
		await speak("Part A.");
		await speak("Y equals 20 plus 25 times sine of 37.");
		await tick(2400);
		assert.match(tex(), /\\sin\(37\^\\circ\)$/);
		assert.ok(host.querySelector(".voice-continuing"));
		assert.equal(host.querySelector(".voice-values"), null);
		await act(async () => target.partial("Times time"));
		await tick(1400);
		assert.equal(host.querySelector(".voice-values"), null);
		await speak("Times time, plus one half times 9.8.");
		assert.equal(rows(), 2);
		await tick(15000);
		await speak("times squared.");
		assert.equal(rows(), 2);
		assert.match(tex(), /\\sin\(37\^\\circ\) \\cdot t \+ \\frac\{1\}\{2\} \\cdot 9\.8 \\cdot t\^2$/);
		assert.equal(host.querySelector(".voice-values"), null);
		assert.doesNotMatch(host.textContent!, /Incomplete expression|3\.9115/);
		await speak("The origin is the beach.");
		assert.equal(rows(), 3);
		await speak("Submit answer.");
		assert.equal(sent.length, 1);
		assert.match(sent[0]!, /Part A.*\\sin\(37\^\\circ\).*9\.8 \\cdot t\^2.*The origin is the beach/s);
		assert.doesNotMatch(sent[0]!, /private|3\.9115|times|squared|…/);
	});
});

test("speech reopens a settled equation, respects explicit breaks and flushes a pending calculation on submit", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const sent: string[] = [];
	await withEditor(<PracticeDock problemCallId="pause" expanded onExpand={() => {}}
		input={{statement: "Evaluate the expressions."}} onSubmit={value => sent.push(value)} />, async ({host, speak, target}) => {
		await speak("Calculator on.");
		const math = () => [...host.querySelectorAll(".voice-step [data-tex]")].map(n => n.getAttribute("data-tex"));
		await speak("X equals 10 plus 5.");
		assert.deepEqual(math(), ["X = 10 + 5"]);
		await act(async () => { t.mock.timers.tick(6000); });
		assert.deepEqual(math(), ["X = 10 + 5 = 15"]);
		await speak("Times two.");
		await speak("End equation.");
		assert.deepEqual(math(), ["X = 10 + 5 \\cdot 2 = 20"]);
		await speak("Minus three.");
		assert.equal(host.querySelectorAll(".voice-step").length, 2);
		await speak("Undo.");
		await speak("Undo.");
		assert.equal(host.querySelectorAll(".voice-step").length, 0);
		await speak("Redo.");
		assert.deepEqual(math(), ["X = 10 + 5 \\cdot 2 = 20"]);
		await speak("Y equals 2 plus.");
		assert.doesNotMatch(host.textContent!, /Incomplete expression/);
		await speak("Four.");
		assert.equal(host.querySelectorAll(".voice-step").length, 2);
		await act(async () => target.end());
		assert.match(math()[1]!, /2 \+ 4 = 6/);
		await speak("Z equals 6 plus 7.");
		await speak("Submit answer.");
		assert.equal(sent.length, 1);
		assert.match(sent[0]!, /X = 10 \+ 5 \\cdot 2 = 20.*Y = 2 \+ 4 = 6.*Z = 6 \+ 7 = 13/s);
	});
});

test("Mac finals with internal periods and repeated times, explicit breaks and an angle correction", async () => {
	const sent: string[] = [];
	await withEditor(<PracticeDock problemCallId="fragments" expanded onExpand={() => {}}
		input={{statement: "A ball starts at 37 degrees."}} onSubmit={value => sent.push(value)} />, async ({host, speak}) => {
		await speak("Y equals 20 plus 25 times sine of 37.");
		await speak("Times time, plus one half times 9.8. Times times squared.");
		assert.equal(host.querySelectorAll(".voice-step").length, 1);
		assert.match(host.querySelector("[data-tex]")!.getAttribute("data-tex")!, /37\^\\circ.*9\.8 \\cdot t\^2$/);
		await speak("New line.");
		await speak("Minus three.");
		assert.equal(host.querySelectorAll(".voice-step").length, 2);
		await speak("X equals 2 times cosine of 37.");
		await speak("Radians times time.");
		await speak("Submit answer.");
		assert.equal(sent.length, 1);
		const last = sent[0]!.split("\n\n").at(-1)!;
		assert.match(last, /cos.*rad.*\\cdot t/);
		assert.doesNotMatch(last, /circ/);
	});
});

test("changing a function value replaces the calculation, preserving simple units and explanatory text", () => {
	const change = {type:"replace", from:"velocity at one", to:"3", assignment:true} as const;
	assert.deepEqual(correctVoiceLines(["Velocity at one equals one squared -4."], change), ["Velocity at one equals 3."]);
	assert.deepEqual(correctVoiceLines(["Velocity at one is 4 meters per second."], change), ["Velocity at one is 3 meters per second."]);
	assert.deepEqual(correctVoiceLines(["Velocity at 1 is 4 meters per second."], {
		...change, from: "velocity at 1", to: "negative 3",
	}), ["Velocity at 1 is negative 3 meters per second."]);
	assert.deepEqual(correctVoiceLines(["Velocity at one is one squared minus four, so we slow down."], change), ["Velocity at one is 3, so we slow down."]);
});

test("a spoken function definition can be revised and undone without redictating its calls", async () => {
	await withEditor(<PracticeDock problemCallId="functions" expanded onExpand={() => {}}
		input={{ statement: "Show your work." }} onSubmit={() => assert.fail("No submission requested")} />,
	async ({ host, speak }) => {
		await speak("Calculator on.");
		const step = () => host.querySelector(".voice-step[data-line='1'] [data-tex]")?.getAttribute("data-tex");
		await speak("VFT equals T squared -4.");
		await speak("Velocity at three.");
		assert.match(step() ?? "", /=\s*5$/);
		await speak("Change line one to velocity of t equals t squared minus two.");
		assert.match(step() ?? "", /=\s*7$/);
		await speak("Undo.");
		assert.match(step() ?? "", /=\s*5$/);
		await speak("That times two.");
		assert.match(Array.from(host.querySelectorAll(".voice-step [data-tex]")).at(-1)?.getAttribute("data-tex") ?? "", /=\s*10$/);
	});
});

test("stutters across speech segments leave one editable line, preserve literal speech and submit once", async () => {
	const sent: string[] = [];
	await withEditor(<PracticeDock problemCallId="speech" expanded onExpand={() => {}}
		input={{ statement: "Show your work." }} onSubmit={value => sent.push(value)} />,
	async ({ host, speak, target }) => {
		await speak("Calculator on.");
		const buffer = createUtteranceBuffer(target);
		await act(async () => {
			buffer.receive("Five times", true, false);
			buffer.receive("times 32.", true, true);
		});
		assert.match(host.querySelector("[data-tex]")!.getAttribute("data-tex")!, /= 160$/);
		await speak("Calculate the square root of.");
		await speak("Square root of open open bracket 3 squared plus, plus 4 squared close bracket.");
		assert.equal(host.querySelectorAll(".voice-step").length, 2);
		assert.match(host.querySelector(".voice-step:last-child [data-tex]")!.getAttribute("data-tex")!, /\\sqrt\{3\^2 \+ 4\^2\} = 5$/);
		await speak("I, I think, I think the, the velocity stays negative.");
		await speak("Literal I I think the the sign matters.");
		await act(async () => target.partial("Submit submit answer."));
		assert.equal(sent.length, 0);
		await speak("Submit submit answer.");
		assert.equal(sent.length, 1);
		assert.match(sent[0]!, /160.*\\sqrt.*I think the velocity stays negative.*I I think the the sign matters/s);
		assert.doesNotMatch(sent[0]!, /submit|literal/i);
	});
});

test("stuttered speech commands respect choice ambiguity and typed commands remain verbatim", async () => {
	const sent: number[][] = [];
	function Question() {
		const [value, setValue] = useState("");
		return <VoiceField kind="choice" value={value} onChange={setValue} onSubmitChoice={ids => { assert.ok(ids); sent.push(ids); return undefined; }}><span/></VoiceField>;
	}
	await withEditor(<Question/>, async ({host, speak}) => {
		await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Type a voice command"]')!.click());
		const input = host.querySelector<HTMLInputElement>('[aria-label="Voice command or equation"]')!;
		// Linkedom doesn't fire React's controlled-input change event.
		const props = Object.entries(input).find(([key]) => key.startsWith("__reactProps$"))?.[1];
		assert.ok(props?.onChange);
		await act(async () => props.onChange({ target: { value: "Submit submit answer C." } }));
		assert.equal(input.value, "Submit submit answer C.");
		await act(async () => host.querySelector<HTMLButtonElement>(".voice-keyboard button")!.click());
		assert.match(host.querySelector(".voice-work")!.textContent!, /Submit submit answer C/);
		await speak("Submit answer C, um, B.");
		await speak("Submit answer, uh.");
		assert.deepEqual(sent, []);
		await speak("I, I choose answer C, submit, submit answer C.");
		assert.deepEqual(sent, [[2]]);
	});
});

test("practice submits corrected work directly, never from interim results", async () => {
	const sent: string[] = [];
	await withEditor(<PracticeDock problemCallId="p" expanded onExpand={() => {}}
		input={{ statement: "Find acceleration." }} onSubmit={value => sent.push(value)} />,
	async ({ host, speak, target }) => {
		for (const s of ["Initial velocity is 5 meters per second.", "Final velocity is 25 meters per second.", "Time is 4 seconds.", "Calculate acceleration."]) await speak(s);
		const result = () => host.querySelector('[data-kind="calculation"] [data-tex]')?.getAttribute("data-tex");
		assert.match(result()!, /= 5\\,\\text\{m\/s\}\^2$/);
		await act(async () => target.partial("Submit answer."));
		assert.equal(sent.length, 0);
		await speak("Change time to 2 seconds.");
		assert.match(result()!, /= 10\\,\\text\{m\/s\}\^2$/);
		await speak("Confirm.");
		assert.equal(sent.length, 0, "confirmation alone cannot submit");
		await speak("Undo.");
		assert.match(result()!, /= 5\\/);
		await speak("Redo.");
		await speak("Clear my work.");
		assert.equal(result(), undefined);
		await speak("Undo.");
		assert.match(result()!, /= 10\\/);
		await speak("Submit answer.");
		assert.equal(host.querySelector(".voice-confirm"), null);
		assert.equal(sent.length, 1);
		assert.match(sent[0]!, /\\frac.*= 10\\,\\text\{m\/s\}\^2\$$/);
		assert.doesNotMatch(sent[0]!, /(?:submit|confirm|change|calculate|redo)/i);
		assert.equal(openingTitle(sent[0]!), "Acceleration = 10 m/s²");
	});
});

test("spoken option, confidence and reasoning pass through native question grading", async () => {
	const sent: unknown[] = [];
	await withEditor(<QuestionDock toolName="quiz" toolCallId="q1" expanded onExpand={() => {}}
		input={{ question: "Choose.", options: [{ label: "Yes", value: "yes" }, { label: "No", value: "no" }],
			correctAnswer: "yes", explanation: "Yes is correct." }}
		onSubmit={answer => sent.push(answer)} />,
	async ({ host, speak }) => {
		await speak("Choose the second option.");
		assert.equal(host.querySelectorAll('[role="radio"]')[1]?.getAttribute("aria-checked"), "true");
		await speak("Confidence 90 percent.");
		await speak("I checked the sign.");
		await speak("A.");
		assert.equal(host.querySelectorAll('[role="radio"]')[0]?.getAttribute("aria-checked"), "true");
		assert.equal(sent.length, 0);
		await speak("Submit answer.");
		assert.equal(sent.length, 1);
		assert.match(JSON.stringify(sent[0]), /"confidence":90/);
		assert.match(JSON.stringify(sent[0]), /I checked the sign/);
	});
});

test("one voice final grades the requested choices and exact confidence together", async () => {
	for (const [phrases, expected, confidence] of [
		[["Submit to answer C with 85% confidence."], [3], 85],
		[["Submit answer A and D, ninety percent confidence."], [1, 4], 90],
		[["Choose B.", "Submit with 0% confidence."], [2], 0],
		[["Choose A.", "Confidence 100%, submit answer."], [1], 100],
		[["I choose C with 80% confidence.", "Submit."], [3], 80],
		[["I choose C and submit answer with seventy-five percent confidence."], [3], 75],
		[["I choose C with 80% confidence. Submit answer C."], [3], 80],
	] as const) {
		const sent: {confidence?:number; answers:{index:number}[]; thinking?:string}[] = [];
		await withEditor(<QuestionDock toolName="quiz" toolCallId="rated" expanded onExpand={() => {}}
			input={{ question: "Which options?", options: ["One","Two","Three","Four"].map(value=>({label:value,value})),
				multiSelect: expected.length > 1, correctAnswer: expected.length > 1 ? ["One","Four"] : "Three", explanation: "Review." }}
			onSubmit={answer => sent.push(answer)} />, async ({host, speak, target}) => {
			await speak("I checked the sign.");
			await act(async () => target.partial(phrases.at(-1)!));
			assert.equal(sent.length, 0);
			for (const phrase of phrases) {
				assert.equal(sent.length, 0);
				await speak(phrase);
			}
			assert.equal(sent.length, 1, phrases.join(" "));
			assert.deepEqual(sent[0]!.answers.map(a => a.index), expected);
			assert.equal(sent[0]!.confidence, confidence, phrases.join(" "));
			assert.equal(sent[0]!.thinking, "I checked the sign.");
			assert.equal(host.querySelector('[data-testid="confidence-value"]')?.textContent, confidence + "%");
		});
	}
});

test("a bad confidence or choice leaves both controls alone and keeps listening", async () => {
	await withEditor(<QuestionDock toolName="quiz" toolCallId="safe" expanded onExpand={() => {}}
		input={{question:"Choose.",options:[{label:"A",value:"a"},{label:"B",value:"b"}],correctAnswer:"a",explanation:"Review."}}
		onSubmit={() => assert.fail("Invalid voice command submitted")} />, async ({host, speak}) => {
		await speak("Submit with 90% confidence.");
		assert.equal(host.querySelector('[data-testid="confidence-value"]')?.textContent,"50%");
		await speak("Choose B.");
		await speak("Confidence 85 percent.");
		for (const line of ["Submit C at 90%.", "Submit answer A and B with 80% confidence.",
			"Submit answer A with 107% confidence.", "Submit A with 80 or 90 percent confidence.",
			"Do not submit answer A with 90% confidence.", "Submit answer A with 90% confidence?",
			"I choose A with 80% confidence. Submit answer A with 90% confidence."]) {
			await speak(line);
			assert.equal(host.querySelector('[data-testid="confidence-value"]')?.textContent,"85%",line);
			assert.equal(host.querySelectorAll('[role="radio"]')[1]?.getAttribute("aria-checked"),"true",line);
		}
	});
});

test("a non-answer cannot acquire a hidden confidence change and the summary follows pointer choices", async () => {
	const sent: number[] = [];
	await withEditor(<QuestionDock toolName="quiz" toolCallId="rating" expanded onExpand={() => {}}
		input={{question:"Choose.",options:["Blue","Violet","Green"].map(value=>({label:value,value})),correctAnswer:"Blue",explanation:"Review."}}
		onSubmit={answer=>sent.push(answer.confidence!)} />, async ({host,speak})=>{
		const summary=()=>host.querySelector("[data-choice-summary]")!.textContent;
		await speak("I don't know.");
		await speak("Confidence ninety percent.");
		assert.match(host.querySelector(".voice-notice")!.textContent!, /Choose an option/);
		assert.equal(summary(),"I don’t know");
		await speak("Choose B.");
		assert.equal(summary(),"Selected B · 50%");
		await act(async()=>host.querySelector<HTMLButtonElement>('[data-kbdrow="2"]')!.click());
		assert.equal(summary(),"Selected C · 50%");
		assert.doesNotMatch(host.textContent!, /Selected B/);
		await speak("I don’t know.");
		await speak("Choose B with 85% confidence.");
		assert.equal(summary(),"Selected B · 85%");
		await speak("Submit answer.");
		assert.deepEqual(sent,[85]);
	});
});

test("line navigation and hiding values never add words to the answer or break a paused expression", async () => {
	const answers: string[] = [];
	await withEditor(<QuestionDock toolName="explain" toolCallId="pages" expanded onExpand={() => {}}
		input={{question:"List the distances.",correctAnswer:"Private rubric",type:"check",nodeId:"distances"}}
		onSubmit={answer=>answers.push(answer.text!)} />, async ({host,speak})=>{
		await speak("Calculator on.");
		for (let i=1; i<=12; i++) await speak("Distance of " + i + " equals " + i + " meters.");
		await speak("Hide values.");
		assert.ok(host.querySelector(".voice-value-list[hidden]"));
		await speak("Show values.");
		assert.ok(!host.querySelector(".voice-value-list[hidden]"));
		await speak("Distance of one plus.");
		await speak("Go to line eleven.");
		assert.equal(host.querySelector(".voice-step[data-located]")?.getAttribute("data-line"),"10");
		await speak("Scroll the question down.");
		await speak("Distance of two.");
		await speak("End equation.");
		assert.match(host.querySelector(".voice-step:last-child [data-tex]")?.getAttribute("data-tex") ?? "", /= 3\\,\\text\{m\}/);
		await speak("Show line twenty-three.");
		assert.match(host.textContent!, /That line isn’t on this page/);
		await speak("Change line eleven to distance of eleven equals seventy meters.");
		assert.match(host.querySelector('.voice-step[data-line="10"] [data-tex]')!.getAttribute("data-tex")!, /70/);
		await speak("Delete line eleven.");
		assert.equal(host.querySelectorAll(".voice-step").length,12);
		await speak("Undo.");
		assert.equal(host.querySelectorAll(".voice-step").length,13);
		await speak("Literal scroll question up.");
		await speak("Submit answer.");
		assert.equal(answers.length,1);
		assert.match(answers[0]!,/scroll question up/i);
		assert.doesNotMatch(answers[0]!, /scroll the question|eleven|twenty-three|values|private/i);
	});
});

test("a pending correction blocks native, prepared and spoken submissions in both answer docks", async t => {
	let reply!: (response: Response) => void;
	t.mock.method(globalThis,"fetch",async (path:string)=>{
		assert.equal(path,"/api/voice/edit");
		return new Promise<Response>(done=>{reply=done;});
	});
	for (const practice of [false,true]) for (const prepared of [false,true]) {
		const sent:string[]=[];
		const send=(text:string)=>sent.push(text);
		const field=practice
			? <PracticeDock problemCallId="p" expanded onExpand={()=>{}} input={{statement:"Find the mass."}} onSubmit={send}
				onPrepareSubmission={prepared ? capture=>send(capture()) : undefined}/>
			: <QuestionDock toolName="explain" toolCallId="q" expanded onExpand={()=>{}}
				input={{question:"Find the mass.",type:"check",nodeId:"mass",correctAnswer:"Private rubric"}}
				onSubmit={answer=>send(answer.text!)} onPrepareSubmission={prepared ? attempt=>send(attempt.capture().text!) : undefined}/>;
		await withEditor(field, async ({host,speak,target})=>{
			const button=host.querySelector<HTMLButtonElement>("[data-answer-footer] button")!;
			const enter=()=>window.dispatchEvent(Object.assign(new window.Event("keydown",{bubbles:true,cancelable:true}),{key:"Enter"}));
			await speak("Mass is two kilograms.");
			await speak("Edit my work.");
			assert.ok(button.disabled);
			await speak("Redo.");
			await speak("Submit answer.");
			assert.ok(button.disabled);
			assert.equal(sent.length,0);
			await speak("Cancel.");
			assert.ok(!button.disabled);
			await act(async()=>{
				target.final("Edit my work, change the mass to ten.");
				enter();
				button.click();
			});
			assert.ok(button.disabled);
			await speak("Submit answer.");
			await act(async()=>{button.click(); enter();});
			assert.deepEqual(sent,[]);
			await act(async()=>reply(Response.json({lines:["Mass is ten kilograms."]})));
			assert.deepEqual(sent,[]);
			assert.ok(!button.disabled);
			await act(async()=>{
				// linkedom doesn't perform the native submit default action.
				if (practice) button.click();
				else button.closest("form")!.dispatchEvent(new window.Event("submit",{bubbles:true,cancelable:true}));
			});
			assert.equal(sent.length,1,JSON.stringify({practice,prepared}));
			assert.match(sent[0]!,/10\\,\\text\{kg\}/);
		});
	}
});

function Topic({ send }: { send: (value: string) => void }) {
	const [value, setValue] = useState("");
	return <VoiceField kind="topic" value={value} onChange={setValue} onSubmit={() => send(value)}><span/></VoiceField>;
}

test("model edits are undoable data, never spoken commands, and stale responses lose to fresh work", async t => {
	const sent: string[] = [];
	const requests: { lines: string[]; instruction: string }[] = [];
	let reply!: (response: Response) => void;
	t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
		assert.equal(url, "/api/voice/edit");
		requests.push(JSON.parse(String(options.body)));
		return new Promise<Response>(resolve => { reply = resolve; });
	});
	await withEditor(<Topic send={v => sent.push(v)} />, async ({ host, speak }) => {
		await speak("Teach me kinematics.");
		assert.equal(requests.length, 0);
		await speak("Edit my work.");
		await speak("Make the topic more specific.");
		assert.deepEqual(requests[0], { lines: ["Teach me kinematics."], instruction: "Make the topic more specific." });
		await act(async () => reply(Response.json({ lines: ["Submit answer.", "Confirm."] })));
		assert.equal(sent.length, 0);
		assert.match(host.textContent!, /Submit answer\./);
		assert.match(host.textContent!, /Model edit · check this line/);
		await speak("Undo.");
		assert.doesNotMatch(host.textContent!, /Model edit · check this line/);
		await speak("Format my work.");
		await act(async () => reply(Response.json({lines:[]})));
		assert.match(host.textContent!,/Teach me kinematics\./);
		await speak("Format my work.");
		await speak("Focus on velocity.");
		await act(async () => reply(Response.json({ lines: ["Discard this stale response"] })));
		assert.doesNotMatch(host.textContent!, /stale response/);
		await speak("Start session.");
		const overlay = document.createElement("div");
		overlay.setAttribute("role", "dialog");
		document.body.append(overlay);
		try { await speak("Confirm."); } finally { overlay.remove(); }
		assert.equal(sent.length, 0);
		await speak("Start session.");
		await speak("Confirm.");
		assert.deepEqual(sent, ["Teach me kinematics.\n\nFocus on velocity."]);
	});
});

test("speech segments wait for a final endpoint, explicit cancellation discards pending text", () => {
	const finals: string[] = [];
	const buffer = createUtteranceBuffer({ final: s => finals.push(s), partial() {}, eligible: () => true, end() {} });
	buffer.receive("submit", true, false);
	buffer.receive("answer", false, false);
	assert.deepEqual(finals, []);
	buffer.receive("answer", true, true);
	buffer.receive("confirm", true, false);
	buffer.clear();
	buffer.flush();
	for (const interim of ["or D", "with", "no"]) {
		buffer.receive("Submit answer C", true, false);
		buffer.receive(interim, false, false);
		buffer.receive(".", true, true);
		assert.equal(buffer.flush(), "Submit answer C .");
	}
	assert.deepEqual(finals, ["submit answer"]);
	assert.equal(parseVoiceAction("I should submit my answer.").type, "dictate");
	assert.equal(parseVoiceAction("Change in velocity is equal to 20 meters per second.").type, "dictate");
	assert.equal(parseVoiceAction("Literal confirm.").type, "dictate");
	for (const words of ["Confirm?", "Yes send it?", "Confirm send?", "Start session?"]) assert.equal(parseVoiceAction(words).type, "dictate");
});

test("local edits preserve adjacent givens and can revise a natural motion sentence", () => {
	const setDistance = parseVoiceAction("Change distance one to 80.");
	assert.ok(setDistance.type === "replace");
	for (const rhs of ["5 times 32", "the previous result", "this"]) {
		const updated = correctVoiceLines(["5 times 32.", "Distance of 1 equals " + rhs + ".", "D1 divided by 4."], setDistance);
		assert.ok(updated);
		assert.equal(formatVoiceWork(updated).result, "$20$");
	}
	const change = parseVoiceAction("Actually, change time to 2 seconds.");
	assert.ok(change.type === "replace");
	const compound = correctVoiceLines(["Time is 4 seconds, and mass is 3 kg."], change);
	assert.deepEqual(compound, ["Time is 2 seconds, and mass is 3 kg."]);
	const revised = correctVoiceLines(["The car goes from 5 to 25 meters per second in 4 seconds."], change);
	assert.ok(revised);
	assert.equal(formatVoiceWork(revised).result, "$10\\,\\text{m/s}^2$");
	assert.equal(openingTitle(formatVoiceWork(revised).steps.map(step => step.markdown).join("\n\n")), "The car goes from 5 m/s to 25 m/s in 2 s.");
});

test("Neon setup is explicit, checks availability and preserves partial or concurrent choices", async () => {
	for (const scenario of ["fresh", "partial", "changed", "missing"] as const) {
		const writes: string[] = [];
		let reads = 0;
		const request: typeof fetch = async (resource, init) => {
			const path = String(resource);
			if (path === "/api/settings") {
				reads++;
				const configured = scenario === "partial" || (scenario === "changed" && reads > 1);
				return Response.json({ settings: configured ? { models: { vision: { model: { provider: "other", id: "my-model" } } } } : null });
			}
			if (path === "/api/antigravity") {
				assert.equal(new Headers(init?.headers).get("x-learnharness-antigravity"), "1");
				return Response.json({ state: scenario === "missing" ? "not-found" : "meets-minimum" });
			}
			assert.equal(init?.method, "PUT");
			writes.push(path);
			if (path === "/api/settings/models") {
				const slots = JSON.parse(String(init?.body));
				for (const key of ["strong", "cheap", "vision"]) assert.equal(slots[key].model.id, "gemini-4-neon");
			}
			return Response.json({});
		};
		if (scenario === "fresh") await connectNeon(request);
		else await assert.rejects(connectNeon(request), scenario === "missing" ? /Install or update/ : /existing choices/);
		assert.equal(writes.includes("/api/settings/antigravity"), scenario !== "partial");
		assert.equal(writes.includes("/api/settings/models"), scenario === "fresh");
	}
});

test("Mac finals keep values in the margin, recalculate and submit the displayed third choice in one breath", async () => {
	const sent: { answers: {index: number}[]; thinking?: string }[] = [];
	await withEditor(<QuestionDock toolName="quiz" toolCallId="kinematics" expanded onExpand={() => {}}
		input={{ question: "Choose a result.", options: ["10", "20", "40", "80"].map(value => ({ label: value, value })),
			correctAnswer: "40", explanation: "Divide the distance by four." }} onSubmit={answer => sent.push(answer)}/>,
	async ({ host, speak, target }) => {
		await speak("Calculator on.");
		const equations = () => Array.from(host.querySelectorAll(".voice-work [data-tex]"), item => item.getAttribute("data-tex")!);
		const pinned = () => host.querySelector(".voice-values [data-tex]")?.getAttribute("data-tex");
		await speak("5 times 32.");
		assert.equal(equations().length, 1);
		assert.match(equations()[0]!, /5.*32 = 160$/);
		await speak("Distance of one equals this.");
		assert.match(pinned()!, /d_\{?1\}? = 160$/);
		await speak("Distance 1 divided by 4.");
		assert.match(equations().at(-1)!, /= 40$/);
		await speak("Show distance one.");
		assert.equal(host.querySelector('.voice-step[data-located]')?.getAttribute("data-line"), "1");
		await speak("Change distance 1 to 80. I choose answer C.");
		assert.equal(host.querySelectorAll('[role="radio"]')[2]?.getAttribute("aria-checked"), "true");
		assert.match(pinned()!, / = 80$/);
		assert.match(equations().at(-1)!, /= 20$/);
		await speak("Undo.");
		assert.match(equations().at(-1)!, /= 40$/);
		await speak("B.");
		await act(async () => target.partial("Submit answer C."));
		await speak("Submit answer Z.");
		assert.equal(sent.length, 0);
		assert.equal(host.querySelectorAll('[role="radio"]')[1]?.getAttribute("aria-checked"), "true");
		await speak("Submit, answer, C.");
		assert.equal(sent.length, 1);
		assert.deepEqual(sent[0]!.answers.map(a => a.index), [3]);
		assert.match(sent[0]!.thinking!, / = 40\$$/);
		assert.doesNotMatch(sent[0]!.thinking!, /submit|undo|show distance|change distance/i);
	});
});

test("home waits for Start talking and keeps the landing controls out of the open notebook", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const originalBridge = window.lhVoice;
	const focused = document.hasFocus;
	document.hasFocus = () => true;
	const autoStart = t.mock.fn(async () => true);
	window.lhVoice = { takeLaunch: autoStart } as unknown as typeof window.lhVoice;
	t.mock.method(globalThis, "fetch", async () => Response.json({ chats: [
		{ id: "a", title: "AP Physics", updatedAt: "2026-11-26" },
	] }));
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	let starts = 0;
	let target!: VoiceTarget;
	let setPhase!: (phase: Dictation["phase"]) => void;
	function Home() {
		const [draft, setDraft] = useState("");
		const [phase, changePhase] = useState<Dictation["phase"]>("idle");
		setPhase = changePhase;
		const recorder = {
			active: phase !== "idle", phase, destinationId: "main", speechSource: "mac",
			toggle: () => { starts++; changePhase("connecting"); },
			stop: () => changePhase("stopping"),
			claimVoice: (editor: VoiceTarget) => { target = editor; return () => {}; },
		} as unknown as Dictation;
		return <VoiceSession recorder={recorder}>
			<VoiceField kind="topic" value={draft} onChange={setDraft} onResume={() => {}}>
				<div data-native-draft="">{draft}</div>
			</VoiceField>
		</VoiceSession>;
	}
	const click = (selector: string) => act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
	const notebook = () => {
		assert.ok(host.querySelector(".voice-pad"));
		assert.equal(host.querySelector(".voice-recent, .voice-intro, .voice-source-picker, .voice-waiting"), null);
	};
	try {
		await act(async () => root.render(<Home/>));
		await act(async () => {
			window.dispatchEvent(new dom.window.Event("focus"));
			document.dispatchEvent(new dom.window.Event("visibilitychange"));
			t.mock.timers.tick(5000);
		});
		assert.equal(autoStart.mock.callCount(), 0, "legacy launch preference cannot start speech");
		assert.equal(starts, 0);
		assert.ok(host.querySelector(".waving-chimp"));
		assert.match(host.querySelector(".voice-recent")!.textContent!, /AP Physics/);
		await click(".voice-launch");
		notebook();
		await act(async () => setPhase("recording"));
		notebook();
		assert.equal(starts, 1);
		await click(".voice-footer button");
		notebook();
		await act(async () => { target.end(); setPhase("idle"); });
		assert.ok(host.querySelector(".voice-recent"));
		assert.ok(host.querySelector(".waving-chimp"));
		await click(".voice-launch");
		await act(async () => setPhase("recording"));
		await act(async () => target.final("Five times 32."));
		await act(async () => { target.end(); setPhase("idle"); });
		notebook();
		await click('[aria-label="Return to typing"]');
		assert.ok(host.querySelector(".voice-source-picker"));
		assert.match(host.querySelector("[data-native-draft]")!.textContent!, /160/);
		assert.equal(starts, 2);
	} finally {
		await act(async () => root.unmount());
		host.remove();
		window.lhVoice = originalBridge;
		document.hasFocus = focused;
	}
});

test("resume matches only saved lessons and hands listening to the requested session after focus returns", async t => {
	const lessons = [
		{ id: "a", title: "AP Physics C — Mechanics", updatedAt: "2026-11-26" },
		{ id: "b", title: "Physics Unit 4", updatedAt: "2026-11-23" },
	];
	assert.equal(lessonRequest("Resume physics.", lessons)?.id, "a");
	assert.equal(lessonRequest("Open lesson two.", lessons)?.id, "b");
	assert.equal(lessonRequest("Open lesson three.", lessons), null);
	assert.equal(lessonRequest("I will resume physics tomorrow.", lessons), undefined);
	const echo = { id: "echo", title: "All right, let's resume our last lesson.", updatedAt: "2026-11-27" };
	assert.equal(lessonRequest(echo.title, [echo, ...lessons])?.id, "a");
	assert.equal(lessonRequest("Okay, let’s resume our last lesson please.", [echo, ...lessons])?.id, "a");
	assert.equal(lessonRequest("Open lesson one.", [echo, ...lessons])?.id, "echo");
	assert.equal(lessonRequest("Please resume our physics lesson.", lessons)?.id, "a");
	t.mock.method(globalThis, "fetch", async () => Response.json({ chats: [...lessons].reverse() }));
	let path = "";
	await withEditor(<VoiceField kind="topic" value="" onChange={() => {}} onResume={url => { path = url; }}><div/></VoiceField>,
		async ({ host, speak }) => {
			assert.equal(host.querySelector(".voice-recent"), null, "voice can resume a lesson with its list hidden");
			await speak("All right, let's resume our last lesson.");
			assert.equal(path, "/chat/a");
			assert.equal(host.querySelectorAll(".voice-step").length, 0);
		});
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	let focused = false;
	let starts = 0;
	const before = document.hasFocus;
	document.hasFocus = () => focused;
	const recorder = { phase: "idle", toggle: () => { starts++; } } as unknown as Dictation;
	const mount = (id: string, waiting: boolean) => act(async () => {
		root.render(<VoiceSession key={id} recorder={recorder} chatId={id} waiting={waiting}><div/></VoiceSession>);
	});
	try {
		await mount("b", false);
		assert.equal(host.querySelector(".voice-waiting"), null);
		await mount("a", true);
		assert.ok(host.querySelector(".voice-waiting"));
		await mount("a", false);
		await act(() => new Promise<void>(resolve => setTimeout(resolve, 370)));
		assert.equal(starts, 0);
		focused = true;
		window.dispatchEvent(new dom.window.Event("focus"));
		await act(() => new Promise<void>(resolve => setTimeout(resolve, 400)));
		assert.equal(starts, 1);
		assert.equal(host.querySelector(".voice-waiting"), null);
	} finally {
		document.hasFocus = before;
		await act(async () => root.unmount());
		host.remove();
	}
});

test("only definitions are retained between notebook mounts and restoring them is explicit", async () => {
	let persisted: string[] = [];
	const previous = window.lhVoice;
	window.lhVoice = {
		values: async (page: string, rows?: string[]) => {
			assert.equal(page, "home");
			if (rows) persisted = rows;
			return persisted;
		},
	} as unknown as NonNullable<Window["lhVoice"]>;
	try {
		await withEditor(<Topic send={() => assert.fail()} />, async ({ speak }) => {
			await speak("I need a place to keep my working.");
			await speak("5 times 32.");
			await speak("Save that as distance one.");
			assert.deepEqual(persisted, ["$d_1 = 160$"]);
		});
		await withEditor(<Topic send={() => assert.fail()} />, async ({ host, speak }) => {
			assert.equal(host.querySelectorAll(".voice-step").length, 0);
			assert.ok(host.querySelector(".voice-saved"));
			await speak("Use saved values.");
			await speak("Distance of one divided by four.");
			assert.match(host.querySelector(".voice-step:last-child [data-tex]")?.getAttribute("data-tex") ?? "", /= 40$/);
			await speak("Forget saved values.");
			assert.deepEqual(persisted, []);
		});
	} finally { window.lhVoice = previous; }
});

test("two separate finals received before React paints still submit the current choice", async () => {
	const indices: number[] = [];
	await withEditor(<QuestionDock toolName="quiz" toolCallId="batched" expanded onExpand={() => {}}
		input={{ question: "Choose.", options: [{ label: "Yes", value: "yes" }, { label: "No", value: "no" }],
			correctAnswer: "yes", explanation: "Yes is correct." }}
		onSubmit={answer => indices.push(answer.answers[0]!.index)} />, async ({ target }) => {
		await act(async () => {
			target.final("B.");
			target.final("Submit answer.");
		});
		assert.deepEqual(indices, [2]);
	});
});

test("Mac motion corrections, notebook assumptions and merged choice retries reach one native answer", async () => {
	const sent: { answers: {index: number}[]; thinking?: string }[] = [];
	await withEditor(<QuestionDock toolName="quiz" toolCallId="speed" expanded onExpand={() => {}}
		input={{ question: "Compare the speeds.", options: ["same", "faster", "slower", "unknown"].map(value => ({ label: value, value })),
			correctAnswer: "slower", explanation: "Compare magnitudes." }} onSubmit={answer => sent.push(answer)}/>,
	async ({ host, speak, target }) => {
		for (const line of ["And the initial velocity is -one.", "The acceleration is 6 meters per 2nd square.",
			"Final velocity equals initial velocity plus acceleration times delta T.", "Delta T equals 0.1.", "Calculate final velocity."]) await speak(line);
		const velocity = () => host.querySelector(".voice-step:last-child [data-tex]")?.getAttribute("data-tex");
		assert.match(velocity()!, /-0\.4\\/);
		assert.deepEqual(Array.from(host.querySelectorAll(".voice-assumption"), el => el.textContent), ["Assumed m/s", "Assumed s"]);
		await speak("Show delta T.");
		assert.equal(host.querySelector(".voice-step[data-located]")?.getAttribute("data-line"), "3");
		await speak("Change time to 0.2.");
		assert.match(velocity()!, / = 0\.2\\/);
		await speak("Change delta T to 0.1.");
		await speak("Change initial velocity to -2.");
		assert.match(velocity()!, /-1\.4\\/);
		await speak("Undo.");
		await speak("Compare speeds.");
		await act(async () => target.partial("I choose C. Submit answer C."));
		await speak("So I submit answer it.");
		assert.match(host.querySelector(".voice-notice")!.textContent!, /Nothing sent.*Alpha/);
		assert.equal(sent.length, 0);
		await speak("I checked the signs. So I choose C. I choose answer C. Submit, answer, C.");
		assert.deepEqual(sent.map(a => a.answers[0]!.index), [3]);
		assert.match(sent[0]!.thinking!, /-0\.4\\,\\text\{m\/s\}/);
		assert.match(sent[0]!.thinking!, /I checked the signs\.$/);
		assert.doesNotMatch(sent[0]!.thinking!, /submit|assumed|choose|undefined|answer it/i);
	});
});

test("merged speech respects literal text, model and choice boundaries, and phonetic letters", async () => {
	for (const [utterance, index] of [
		["The velocity does not change, so I choose answer C, submit answer C.", 2],
		["I choose answer C, submit, answer, C.", 2],
		["So I submit answer A.", 0], ["Submit answer Alpha.", 0], ["Submit answer Bravo.", 1],
		["Submit answer, Charlie.", 2], ["Submit answer Delta.", 3], ["I choose C and submit answer.", 2],
	] as const) {
		const sent: number[][] = [];
		function Question() {
			const [value, setValue] = useState("");
			return <VoiceField kind="choice" value={value} onChange={setValue} onSubmitChoice={ids => { assert.ok(ids); sent.push(ids); return undefined; }}><span/></VoiceField>;
		}
		await withEditor(<Question/>, async ({ host, speak }) => {
			for (const rejected of ["Literal I choose answer C. Submit answer C.", "I choose C. Submit answer B.",
				"Should I choose C and submit answer C?", "Do not submit answer C.", "I think I should submit answer C.",
				"An example. I choose C. Submit answer C.", "I checked a sign. Submit answer C.", "I choose C. Send message."]) {
				await speak(rejected);
				assert.equal(sent.length, 0, rejected);
			}
			await speak(utterance);
			assert.deepEqual(sent, [[index]], utterance);
			if (utterance.startsWith("The velocity")) assert.match(host.querySelector(".voice-work")!.textContent!, /velocity does not change/);
		});
	}
});

for (const [name, utterances, expected] of [
	["an example is not a send", ["For instance, I choose C and submit answer C."], null],
	["rehearsing the command doesn't submit", ["Imagine, I choose B and submit answer B.", "As a test, I choose C. Submit answer C.",
		"I am not ready. I choose A. Submit answer A.", "This is only a test. I choose A. Submit answer A.",
		"Do not do this. I choose A. Submit answer A.", "I'm quoting my teacher. I choose A. Submit answer A."], null],
	["an uncertain preamble doesn't submit", ["I'm undecided. I choose C and submit answer C."], null],
	["a decision is still pending", ["I haven't decided. I choose A. Submit answer A."], null],
	["expressed uncertainty is not a command", ["I am uncertain. I choose A. Submit answer A."], null],
	["a practice run is not a real submission", ["Practice run. I choose A. Submit answer A."], null],
	["a question does not replace a selection", ["Choose B.", "C?", "Submit answer."], 2],
	["a question embedded in a confidence command", ["Choose A.", "Submit answer C? With ninety percent confidence."], null],
	["a question before a send", ["I choose C? And submit answer C."], null],
	["a contradictory trailing choice cannot send a prefix", ["I choose C. Submit answer C. I choose D."], null],
	["a symbol after a pause cannot change the selected option", ["Choose D.", "Final x velocity of.", "B.", "Equals 2 meters per second.", "Submit answer."], 4],
	["a repeated factor survives a pause and restart", ["Calculator on.", "Choose A.", "Five times.", "Pause.", "Resume.", "Five times five.", "Submit answer."], 1],
	["a merged send stays blocked while awaiting model instructions", ["Choose B.", "I compared the slopes.", "Edit my work.", "I choose C. Submit answer C."], null],
] as const) {
	test("speech integrity • " + name, async () => {
		const sent: {answers: {index: number}[]; thinking?: string}[] = [];
		const original = globalThis.fetch;
		let requests = 0;
		globalThis.fetch = async () => { requests++; throw new Error("Unexpected model request"); };
		try {
			await withEditor(<QuestionDock toolName="quiz" toolCallId="math" expanded onExpand={() => {}}
				input={{ question: "Which?", options: ["same", "faster", "slower", "unknown"].map(value => ({ label: value, value })),
					correctAnswer: "slower", explanation: "Compare." }} onSubmit={answer => sent.push(answer)}/>,
			async ({ speak }) => {
				for (const line of utterances) await speak(line);
				assert.deepEqual(sent.map(a => a.answers[0]!.index), expected === null ? [] : [expected]);
				assert.equal(requests, 0);
				if (expected === 1) assert.match(sent[0]!.thinking!, / = 125/);
				if (expected === 4) assert.match(sent[0]!.thinking!, /v_\{Bx,f\}/);
			});
		} finally { globalThis.fetch = original; }
	});
}

for (const [line, correction, expected] of [
	["Time is four point five seconds.", "Change time to two.", "2\\,\\text{s}"],
	["Final velocity is twenty-five meters per second.", "Change final velocity to ten.", "10\\,\\text{m/s}"],
	["Mass is one hundred kilograms.", "Change mass to ten.", "10\\,\\text{kg}"],
	["Velocity is 36 kilometers per hour.", "Change velocity to seventy two.", "72\\,\\text{km/h}"],
	["The car goes from five to twenty-five meters per second in four seconds.", "Change delta T to half a second.", "0.5\\,\\text{s}"],
] as const) {
	test("speech integrity • " + correction, () => {
		const action = parseVoiceAction(correction);
		assert.ok(action.type === "replace");
		const updated = correctVoiceLines([line], action);
		assert.ok(updated);
		assert.ok(formatVoiceWork(updated).variables.some(v => v.value === expected), JSON.stringify(updated));
	});
}

test("calculated work belongs to the answer, an unrequested inferred formula stays in the notebook", async()=>{
	const lines = ["Mass is two kilograms.", "Acceleration is 3 m/s²."];
	for (const sheet of [makeVoiceSheet(lines),typedSheet(lines.join("\n"))]) {
		assert.equal(sheet.work?.steps.at(-1)?.inferred,"F");
		assert.doesNotMatch(sheet.markdown,/F = |6\\,/);
		assert.match(sheet.markdown,/\\text\{kg\}/);
	}
	assert.match(makeVoiceSheet([...lines,"Calculate force."]).markdown,/F = .*6\\,/);
	const saved = makeVoiceSheet([...lines, "Force equals this."]);
	assert.match(saved.markdown,/F = 6\\,/);
	assert.ok(saved.work?.variables.some(v=>v.id==="F"));
	const sent:string[]=[];
	await withEditor(<Topic send={v=>sent.push(v)}/>,async({host,speak,target})=>{
		for (const line of lines) await speak(line);
		assert.match(host.textContent!,/Inferred · preview only/);
		await speak("Include calculation.");
		assert.match(host.textContent!,/Calculated/);
		assert.doesNotMatch(host.textContent!,/preview only/);
		await speak("Undo.");
		assert.match(host.textContent!,/Inferred · preview only/);
		await act(async()=>target.end("The units cancel."));
		assert.match(host.textContent!,/The units cancel/);
		assert.match(host.textContent!,/cut off/);
		await speak("Start session.");
		await act(async()=>target.end("Confirm."));
		assert.deepEqual(sent,[]);
		await speak("Start session.");
		await speak("Confirm.");
		assert.equal(sent.length,1);
		assert.doesNotMatch(sent[0]!,/F = |6\\,|Confirm/);
		assert.match(sent[0]!,/The units cancel/);
	});
});

test("opening Study room retires a pending hands-free lesson resume", async t=>{
	t.mock.timers.enable({apis:["setTimeout"]});
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	const before = document.hasFocus;
	document.hasFocus = () => true;
	let starts=0;
	const recorder = {phase:"idle", toggle:()=>starts++} as unknown as Dictation;
	const render = (waiting:boolean) => act(async()=>root.render(<StudyRoom path="/chat/one">
		<VoiceSession recorder={recorder} chatId="one" waiting={waiting}><StudyLauncher compact/></VoiceSession>
	</StudyRoom>));
	try {
		continueVoiceInto("/chat/one");
		await render(true);
		assert.ok(host.querySelector(".voice-waiting"));
		await act(async()=>host.querySelector<HTMLButtonElement>(".study-shortcut")!.click());
		await render(false);
		await act(async()=>t.mock.timers.tick(500));
		assert.equal(starts,0);
		assert.equal(host.querySelector(".voice-waiting"),null);
	} finally {
		document.hasFocus = before;
		await act(async()=>root.unmount());
		host.remove();
	}
});

for(const first of ["4","$4$ m","4m"]) test("a spoken value cannot submit a different label for "+first, async()=>{
	const sent:number[]=[];
	await withEditor(<QuestionDock toolName="quiz" toolCallId="numeric" expanded onExpand={()=>{}}
		input={{question:"Which one?", options:["4","5","6","7"].map(value=>({label:value==="4"?first:value,value})),
			correctAnswer:"4",explanation:"First."}} onSubmit={answer=>sent.push(answer.answers[0]!.index)}/>,
		async({speak,host})=>{
			for (const phrase of ["Submit answer four.", "Submit answer for.", "Submit, answer, four.", "So I submit answer four.", "Submit answer as 4."]) {
				await speak(phrase);
				assert.deepEqual(sent,[],phrase);
				assert.match(host.textContent!,/option letter/,phrase);
			}
			await speak("Submit option four.");
			assert.deepEqual(sent,[4]);
		});
});

for (const ambiguous of ["Choose four. Submit answer.", "Choose 4 and submit answer.", "Choose 4 with 90% confidence and submit answer.",
	"Submit answer four confidence 90.", "Submit answer 4 and 2.", "Submit answers A and 2.", "Submit answers 4 and C.",
	"Submit answer A, B, 4.", "Submit answer 4 and option 2.", "Submit option four and answer 2."]) {
	test("check every value before submitting a choice · " + ambiguous, async()=>{
		const sent: {answers:{index:number}[]; confidence?:number}[]=[];
		await withEditor(<QuestionDock toolName="quiz" toolCallId="numbers" expanded onExpand={()=>{}}
			input={{question:"Which two are odd or greater than 5?",options:["4","5","2","6"].map(value=>({label:value,value})),
				multiSelect:true,correctAnswer:["5","6"],explanation:"5 is odd and 6 exceeds 5."}} onSubmit={answer=>sent.push(answer)}/>,
			async({speak,host})=>{
				await speak(ambiguous);
				assert.equal(sent.length,0);
				assert.match(host.textContent!,/option letter/);
				assert.equal(host.querySelector('[data-testid="confidence-value"]')?.textContent,"50%");
				await speak("Submit options four and two with 85% confidence.");
				assert.equal(sent.length,1);
				assert.deepEqual(sent[0]!.answers.map(a=>a.index).sort(),[2,4]);
				assert.equal(sent[0]!.confidence,85);
			});
	});
}

for (const [phrase,position,rating] of [
	["Submit answer D with confidence 4.",4,4],
	["Submit to answer B with confidence 4.",2,4],
	["I calculated the answer is four. I choose D. Submit answer D.",4,50],
	["Submit the fourth option.",4,50],
	["Choose option four. Submit answer.",4,50],
] as const) {
	test("preserve explicit positions, reasoning and ratings · "+phrase, async()=>{
		const sent: {answers:{index:number}[]; confidence?:number}[]=[];
		await withEditor(<QuestionDock toolName="quiz" toolCallId="numbers" expanded onExpand={()=>{}}
			input={{question:"Which number is odd?",options:["4","5","2","6"].map(value=>({label:value,value})),
				correctAnswer:"5",explanation:"Only five is odd."}} onSubmit={answer=>sent.push(answer)}/>,
			async({speak})=>{
				await speak(phrase);
				assert.equal(sent.length,1);
				assert.equal(sent[0]!.answers[0]!.index,position);
				assert.equal(sent[0]!.confidence,rating);
			});
	});
}

test("only a confirmed endpoint may submit, including after a long gap and a socket closing", async t=>{
	t.mock.timers.enable({apis:["setTimeout"]});
	const finals:string[]=[];
	const utterance=createUtteranceBuffer({eligible:()=>true,partial(){},end(){},final:text=>finals.push(text)});
	utterance.receive("Submit answer",true,false);
	t.mock.timers.tick(30_000);
	assert.deepEqual(finals,[]);
	utterance.receive("C.",true,true);
	assert.deepEqual(finals,["Submit answer C."]);
	utterance.receive("Submit answer D.",true,false);
	assert.equal(utterance.flush(),"Submit answer D.");
	assert.deepEqual(finals,["Submit answer C."]);
});

test("a rejected spoken choice stays out of thinking and an explicit literal stays verbatim",async()=>{
	const sent:string[]=[];
	await withEditor(<QuestionDock toolName="quiz" toolCallId="prompt" expanded onExpand={()=>{}}
		input={{question:"Which?",options:["first","second","third","fourth"].map(value=>({label:value,value})),correctAnswer:"first",explanation:"First."}}
		onSubmit={answer=>sent.push(answer.thinking ?? "")}/>,async({speak})=>{
			await speak("Literal On the new line place a graph.");
			await speak("Submit answer C or D.");
			await speak("I choose C. Submit answer C. My answer is D.");
			assert.equal(sent.length,0);
			await speak("Submit answer A.");
			assert.deepEqual(sent,["On the new line place a graph."]);
		});
});

test("unaided drafts exclude inferred results, substitutions and saved references", () => {
	for (const sheet of [typedSheet("x=5\ny=x*32"), makeVoiceSheet(["5 times 32","distance equals this"])]) {
		const draft = unaided(sheet);
		assert.doesNotMatch(draft.markdown, /160/);
		assert.doesNotMatch(JSON.stringify(draft.work), /160/);
		assert.equal(draft.original, sheet);
	}
	const motion = unaided(makeVoiceSheet(["Mass is two kilograms.", "Acceleration is 3 m/s²."]));
	assert.ok(!motion.work?.steps.some(step=>step.inferred));
	assert.equal(motion.work?.result, undefined);
});

test("an unaided spoken answer sends only what was attempted", async () => {
	const sent: string[] = [];
	await withEditor(<PracticeDock problemCallId="unaided" input={{statement:"Calculate."}} expanded
		onExpand={()=>{}} onSubmit={answer=>sent.push(answer)}/>, async ({ speak }) => {
		await speak("Five times thirty-two.");
		await speak("Submit answer.");
		assert.deepEqual(sent, ["Five times thirty-two."]);
	});
});
