import React, { act, useCallback, useRef, useState } from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import type { Dictation } from "../components/dictation.tsx";
import { QuestionDock } from "../components/question-dock.tsx";
import { VoiceSession } from "../components/voice-session.tsx";
import type { VoiceTarget } from "../components/voice-capture.ts";
import type { QuestionAnswerData } from "../src/core/question-core.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement, React,
	IS_REACT_ACT_ENVIRONMENT: true,
});

interface EditorContext {
	host: HTMLElement;
	target: VoiceTarget;
	speak: (words: string) => Promise<void>;
	partial: (words: string) => Promise<void>;
	stopMic: () => Promise<void>;
	startMic: () => Promise<void>;
	phase: () => Dictation["phase"];
}

async function withEditor(children: React.ReactNode, run: (context: EditorContext) => Promise<void>) {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	const targetRef = { current: undefined as VoiceTarget | undefined };
	const phaseRef = { current: "recording" as Dictation["phase"] };

	function Harness() {
		const [phase, updatePhase] = useState<Dictation["phase"]>("recording");
		phaseRef.current = phase;
		const levelRef = useRef(0);
		const claimVoice = useCallback((editor: VoiceTarget) => {
			targetRef.current = editor;
			return () => { if (targetRef.current === editor) targetRef.current = undefined; };
		}, []);
		const finishRun = useCallback(() => {
			if (phaseRef.current === "idle") return;
			targetRef.current?.end();
			phaseRef.current = "idle";
			updatePhase("idle");
		}, []);
		const startRun = useCallback(() => {
			if (phaseRef.current !== "idle") return;
			phaseRef.current = "recording";
			updatePhase("recording");
		}, []);
		const toggle = useCallback(() => {
			if (phaseRef.current === "idle") startRun();
			else finishRun();
		}, [finishRun, startRun]);
		const recorder: Dictation = {
			active: phase !== "idle",
			phase,
			destinationId: "main",
			speechSource: "mac",
			error: null,
			levelRef,
			toggle,
			toggleFor: toggle,
			stop: finishRun,
			cancel: finishRun,
			clearError: () => {},
			finish: async () => finishRun(),
			finishFor: async () => finishRun(),
			claimVoice,
		};
		return <VoiceSession recorder={recorder}>{children}</VoiceSession>;
	}

	try {
		await act(async () => root.render(<Harness />));
		assert.ok(targetRef.current && targetRef.current.eligible(), "the visible editor should own speech");
		await run({
			host,
			get target() { return targetRef.current!; },
			speak: async words => {
				assert.equal(phaseRef.current, "recording", "speech finals arrive while recording");
				await act(async () => targetRef.current!.final(words));
			},
			partial: async words => {
				assert.equal(phaseRef.current, "recording", "partials arrive while recording");
				await act(async () => targetRef.current!.partial(words));
			},
			stopMic: async () => {
				const button = host.querySelector<HTMLButtonElement>(".voice-footer button");
				assert.ok(button && /Stop/.test(button.textContent ?? ""), "expected Stop button");
				await act(async () => button.click());
				assert.equal(phaseRef.current, "idle");
			},
			startMic: async () => {
				const button = host.querySelector<HTMLButtonElement>(".voice-footer button");
				assert.ok(button && /Dictate/.test(button.textContent ?? ""), "expected Dictate button");
				await act(async () => button.click());
				assert.equal(phaseRef.current, "recording");
			},
			phase: () => phaseRef.current,
		});
	} finally {
		await act(async () => root.unmount());
		host.remove();
	}
}

function stepRows(host: HTMLElement) {
	return [...host.querySelectorAll(".voice-step")];
}

function stepNumbers(host: HTMLElement) {
	return stepRows(host).map(row => row.querySelector(".voice-index")?.textContent?.trim());
}

function stepTex(host: HTMLElement, index: number) {
	return stepRows(host)[index]?.querySelector("[data-tex]")?.getAttribute("data-tex") ?? "";
}

test("a four-term momentum equation with mid-subscript pauses stays together through submission", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const sent: QuestionAnswerData[] = [];
	const equation = "m_A v_{Ax,i} + m_B v_{Bx,i} = m_A v_{Ax,f} + m_B v_{Bx,f}";
	await withEditor(<QuestionDock toolName="explain" toolCallId="puck-law" expanded onExpand={() => {}}
		input={{ question: "Write the conservation equation and find B's final x velocity.", correctAnswer: "rubric", type: "check", nodeId: "pucks" }}
		onSubmit={answer => sent.push(answer)} />, async ({ host, speak, stopMic, startMic }) => {
		for (const phrase of ["M sub A times V sub.", "A.", "X initial.", "Plus M sub B times V sub B X.",
			"Initial.", "Equals A's mass times A's final x velocity.", "Plus B's mass times B's final x velocity."]) {
			await speak(phrase);
			await act(async () => { t.mock.timers.tick(45000); });
			if (phrase === "A.") { await stopMic(); await startMic(); }
			assert.deepEqual(stepNumbers(host), ["01"], phrase);
			assert.doesNotMatch(host.textContent!, /Incomplete expression/);
		}
		assert.equal(stepTex(host, 0), equation);
		for (const phrase of ["A's mass equals 0.5 kg.", "B's mass equals 0.3 kg.",
			"A's initial x velocity equals 6 meters per second.", "B's initial x velocity equals zero meters per second.",
			"V sub A X final equals 3 meters per second times cosine of thirty degrees.", "End equation."]) await speak(phrase);
		assert.doesNotMatch(host.querySelector(".voice-values")?.textContent ?? "", /5\.6699/);
		await speak("Calculator on.");
		const values = [...host.querySelectorAll(".voice-values [data-tex]")].map(node => node.getAttribute("data-tex"));
		assert.ok(values.includes("v_{Bx,f} = 5.6699\\,\\text{m/s}"));
		assert.equal(sent.length, 0);
		await speak("Submit an answer.");
		assert.equal(sent.length, 1);
		assert.doesNotMatch(sent[0]!.text!, /submit an answer/i);
		assert.equal(sent[0]?.text?.split("\n\n")[0], "$" + equation + "$");
		assert.match(sent[0]!.text!, /v_\{Bx,f\} = 5\.6699\\,\\text\{m\/s\}/);
	});
});

test("vector equations and square root magnitude stay single numbered steps across long pauses", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const sent: QuestionAnswerData[] = [];
	const tick = (ms: number) => act(async () => { t.mock.timers.tick(ms); });

	await withEditor(<QuestionDock toolName="explain" toolCallId="pucks-vectors" expanded onExpand={() => {}}
		input={{ question: "Find puck A's velocity vectors and speed after the collision at $30^\\circ$.", correctAnswer: "rubric", type: "check", nodeId: "momentum" }}
		onSubmit={answer => sent.push(answer)} />, async ({ host, speak, partial }) => {
		await speak("Calculator on.");
		await speak("Initial velocity of A, equals 0.5 times 6 I hat + 0 J hat.");
		assert.deepEqual(stepNumbers(host), ["01"]);
		assert.match(stepTex(host, 0), /\\vec\{v\}_\{A,i\} = 0\.5 \\cdot 6\\,\\hat\{\\imath\} \+ 0\\,\\hat\{\\jmath\} = 3\\,\\hat\{\\imath\} \+ 0\\,\\hat\{\\jmath\}/);

		await speak("Final velocity of a equals.");
		await tick(15000);
		assert.equal(sent.length, 0);
		assert.deepEqual(stepNumbers(host), ["01", "02"]);
		assert.doesNotMatch(host.textContent!, /Incomplete expression/);
		assert.ok(stepRows(host)[1]?.querySelector(".voice-continuing"));

		await partial("3 times cosine 30 degrees");
		await speak("3 times cosine 30 degrees, I have +3 times sine 30 degrees J-hap.");
		assert.deepEqual(stepNumbers(host), ["01", "02"]);
		assert.match(stepTex(host, 1), /\\vec\{v\}_\{A,f\} = 3 \\cdot \\cos\(30\^\\circ\)\\,\\hat\{\\imath\} \+ 3 \\cdot \\sin\(30\^\\circ\)\\,\\hat\{\\jmath\} = 2\.5981\\,\\hat\{\\imath\} \+ 1\.5\\,\\hat\{\\jmath\}/);

		await speak("Square root of open parentheses, open parentheses, 3 times cosine of 30 degrees.");
		await tick(15000);
		await partial("Submit answer.");
		assert.equal(sent.length, 0, "pause or partial must never submit");
		assert.deepEqual(stepNumbers(host), ["01", "02", "03"]);
		assert.doesNotMatch(host.textContent!, /Incomplete expression/);
		assert.ok(stepRows(host)[2]?.querySelector(".voice-continuing"));

		await speak("Close parentheses, squared, plus Open parentheses, 3 times sine of 30 degrees squared, close parentheses.");
		await tick(4000);
		assert.deepEqual(stepNumbers(host), ["01", "02", "03"]);
		assert.match(stepTex(host, 2), /\\sqrt\{\(3 \\cdot \\cos\(30\^\\circ\)\)\^2 \+ \(3 \\cdot \\sin\(30\^\\circ\)\)\^2\} = 3$/);
		assert.doesNotMatch(host.textContent!, /Incomplete expression/);
		assert.equal(sent.length, 0);

		await speak("Submit answer.");
		assert.equal(sent.length, 1);
		assert.match(sent[0]!.text!, /\\vec\{v\}_\{A,i\}.*= 3\\,\\hat\{\\imath\} \+ 0\\,\\hat\{\\jmath\}/);
		assert.match(sent[0]!.text!, /\\vec\{v\}_\{A,f\}.*= 2\.5981\\,\\hat\{\\imath\} \+ 1\.5\\,\\hat\{\\jmath\}/);
		assert.match(sent[0]!.text!, /\\sqrt\{\(3 \\cdot \\cos\(30\^\\circ\)\)\^2 \+ \(3 \\cdot \\sin\(30\^\\circ\)\)\^2\} = 3/);
		assert.doesNotMatch(sent[0]!.text!, /Incomplete expression|…|submit/i);
	});
});

test("momentum balance survives long pauses and mic stop/restart as one v_{f,B} = 1.3397 line", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const sent: QuestionAnswerData[] = [];
	const tick = (ms: number) => act(async () => { t.mock.timers.tick(ms); });

	await withEditor(<QuestionDock toolName="explain" toolCallId="puck-b" expanded onExpand={() => {}}
		input={{ question: "Solve for the final velocity of puck B along the x-axis.", correctAnswer: "rubric", type: "check", nodeId: "momentum" }}
		onSubmit={answer => sent.push(answer)} />, async ({ host, speak, stopMic, startMic }) => {
		await speak("Calculator on.");
		await speak("0.50 times 6.0+0.30×0 equals.");
		await tick(15000);
		assert.deepEqual(stepNumbers(host), ["01"]);
		assert.doesNotMatch(host.textContent!, /Incomplete expression/);
		assert.ok(stepRows(host)[0]?.querySelector(".voice-continuing"));

		// Explicit stop and restart between fragments keeps the equation open.
		await stopMic();
		await tick(10000);
		assert.equal(sent.length, 0);
		assert.deepEqual(stepNumbers(host), ["01"]);
		assert.doesNotMatch(host.textContent!, /Incomplete expression/);
		await startMic();

		await speak("3.0 cosine 30 degrees Plus 0.30 times.");
		assert.deepEqual(stepNumbers(host), ["01"]);
		assert.doesNotMatch(host.textContent!, /Incomplete expression/);
		assert.ok(stepRows(host)[0]?.querySelector(".voice-continuing"));

		// A second explicit stop and restart still keeps the equation open.
		await stopMic();
		await tick(8000);
		assert.equal(sent.length, 0);
		assert.doesNotMatch(host.textContent!, /Incomplete expression/);
		await startMic();

		await speak("Final velocity of B.");
		assert.deepEqual(stepNumbers(host), ["01"]);
		assert.match(stepTex(host, 0), /^0\.5 \\cdot 6 \+ 0\.3 \\cdot 0 = 3 \\cos\(30\^\\circ\) \+ 0\.3 \\cdot v_\{f,B\}$/);
		assert.equal(sent.length, 0);

		// Settling after the quiet window computes v_{f,B} = 1.3397 without corrupting the line.
		await tick(4000);
		assert.deepEqual(stepNumbers(host), ["01"]);
		assert.match(stepTex(host, 0), /0\.5 \\cdot 6 \+ 0\.3 \\cdot 0 = 3 \\cos\(30\^\\circ\) \+ 0\.3 \\cdot v_\{f,B\} \\quad\\Rightarrow\\quad v_\{f,B\} = 1\.3397/);
		assert.match(host.querySelector(".voice-values [data-tex]")?.getAttribute("data-tex") ?? "", /v_\{f,B\} = 1\.3397/);
		assert.doesNotMatch(host.textContent!, /Incomplete expression/);

		await speak("Submit answer.");
		assert.equal(sent.length, 1);
		assert.equal(sent[0]!.text!.split("\n\n").length, 1);
		assert.match(sent[0]!.text!, /v_\{f,B\} = 1\.3397/);
		assert.doesNotMatch(sent[0]!.text!, /Incomplete expression|…|submit/i);
	});
});

test("voice pause/resume and stop-listening keep an incomplete equation open on restart", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const sent: QuestionAnswerData[] = [];
	const tick = (ms: number) => act(async () => { t.mock.timers.tick(ms); });

	await withEditor(<QuestionDock toolName="explain" toolCallId="puck-b-voice-stop" expanded onExpand={() => {}}
		input={{ question: "Solve for the final velocity of puck B.", correctAnswer: "rubric", type: "check", nodeId: "momentum" }}
		onSubmit={answer => sent.push(answer)} />, async ({ host, speak, startMic }) => {
		await speak("Calculator on.");
		await speak("0.50 times 6.0+0.30×0 equals.");
		await speak("Pause.");
		await tick(10000);
		await speak("Resume.");
		await speak("3.0 cosine 30 degrees Plus 0.30 times.");
		assert.deepEqual(stepNumbers(host), ["01"]);

		await speak("Stop listening.");
		await tick(8000);
		await startMic();
		await speak("Final velocity of B.");
		assert.deepEqual(stepNumbers(host), ["01"]);
		assert.equal(sent.length, 0);

		// Immediate submit flushes the pending calculation without waiting for the quiet timer.
		await speak("Submit answer.");
		assert.equal(sent.length, 1);
		assert.equal(sent[0]!.text!.split("\n\n").length, 1);
		assert.match(sent[0]!.text!, /v_\{f,B\} = 1\.3397/);
	});
});

test("manual line breaks and manual edits stay separate boundaries while ordinary sentence pauses join", async t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const sent: QuestionAnswerData[] = [];
	const tick = (ms: number) => act(async () => { t.mock.timers.tick(ms); });

	await withEditor(<QuestionDock toolName="explain" toolCallId="boundaries" expanded onExpand={() => {}}
		input={{ question: "Explain momentum conservation and show each step.", correctAnswer: "rubric", type: "check", nodeId: "momentum" }}
		onSubmit={answer => sent.push(answer)} />, async ({ host, speak, stopMic, startMic }) => {
		await speak("Calculator on.");
		// Pause inside an ordinary sentence rejoins onto one prose line.
		await speak("Momentum is conserved because.");
		await tick(12000);
		await stopMic();
		await startMic();
		await speak("There is no net external force.");
		assert.deepEqual(stepNumbers(host), ["01"]);
		assert.equal(stepRows(host)[0]?.getAttribute("data-kind"), "text");
		assert.match(stepRows(host)[0]!.textContent!, /Momentum is conserved because there is no net external force\./);

		// A separate complete sentence starts a new numbered step.
		await speak("The collision is inelastic.");
		assert.deepEqual(stepNumbers(host), ["01", "02"]);

		// Explicit voice break keeps the next math fragment on a new step.
		await speak("X equals 4 plus 2.");
		await speak("New line.");
		await speak("Times 3.");
		assert.deepEqual(stepNumbers(host), ["01", "02", "03", "04"]);
		assert.match(stepTex(host, 2), /X = 4 \+ 2 = 6/);

		// Manual edit in the source textarea blocks continuation onto the edited line.
		await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Edit spoken lines"]')!.click());
		const textarea = host.querySelector<HTMLTextAreaElement>("textarea.voice-source")!;
		const props = Object.entries(textarea).find(([key]) => key.startsWith("__reactProps$"))?.[1] as
			{ value?: string; onChange?: (event: { target: { value: string } }) => void } | undefined;
		assert.ok(props?.onChange && props.value);
		const edited = props.value.replace("Times 3.", "Y equals 5 plus");
		await act(async () => props.onChange!({ target: { value: edited } }));
		await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Edit spoken lines"]')!.click());

		await speak("Two.");
		assert.deepEqual(stepNumbers(host), ["01", "02", "03", "04", "05"]);
		assert.equal(sent.length, 0);

		await speak("Submit answer.");
		assert.equal(sent.length, 1);
		assert.match(sent[0]!.text!, /Momentum is conserved because there is no net external force\./);
		assert.match(sent[0]!.text!, /The collision is inelastic\./);
		assert.match(sent[0]!.text!, /X = 4 \+ 2 = 6/);
	});
});
