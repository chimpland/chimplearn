import { describe, it } from "node:test";
import assert from "node:assert/strict";
import katex from "katex";
import { formatVoiceWork, type VoiceWorkResult } from "../src/core/voice-math.ts";

/** Verify every inline/display math span and variable entry renders cleanly in KaTeX with no HTML or $ wrappers on variables. */
function assertCleanMarkdownAndKatex(res: VoiceWorkResult): void {
	assert.ok(Array.isArray(res.variables), "Expected required variables array on VoiceWorkResult");
	const seenIds = new Set<string>();
	for (const v of res.variables) {
		assert.ok(v.id.length > 0, "Variable id must be non-empty");
		assert.equal(seenIds.has(v.id), false, `Duplicate variable id: ${v.id}`);
		seenIds.add(v.id);
		assert.equal(v.label.includes("$"), false, `Variable label must not include $: ${v.label}`);
		assert.equal(v.value.includes("$"), false, `Variable value must not include $: ${v.value}`);
		assert.ok(Number.isInteger(v.line) && v.line >= 0, `Invalid variable line index: ${v.line}`);
		assert.doesNotThrow(
			() => katex.renderToString(v.label, { displayMode: false, throwOnError: true }),
			`Invalid KaTeX in variable label: ${v.label}`,
		);
		assert.doesNotThrow(
			() => katex.renderToString(v.value, { displayMode: false, throwOnError: true }),
			`Invalid KaTeX in variable value: ${v.value}`,
		);
	}

	const strings = res.steps.map(s => s.markdown);
	if (res.result !== undefined) strings.push(res.result);

	for (const md of strings) {
		assert.equal(/<\/?[a-z][^>]*>/i.test(md), false, `Unexpected HTML in markdown: ${md}`);
		const matches = md.matchAll(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g);
		for (const m of matches) {
			const tex = m[1] ?? m[2]!;
			const displayMode = Boolean(m[1]);
			assert.doesNotThrow(
				() => katex.renderToString(tex, { displayMode, throwOnError: true }),
				`Invalid KaTeX emitted: ${tex}`,
			);
		}
	}
}

describe("spoken and typed function notation", () => {
	it("understands standard function definitions, evaluations and the short spoken notation", () => {
		const example = formatVoiceWork([
			"Define the function f of x as x squared minus four.",
			"Evaluate f at x equals one.",
			"Find the value of f at x equals three.",
			"What is f evaluated at three?",
			"Evaluate the function at x equals three.",
		]);
		assertCleanMarkdownAndKatex(example);
		assert.deepEqual(example.steps.map(s => s.markdown), [
			"$f(x) = x^2 - 4$", "$f(1) = 1^2 - 4 = -3$",
			"$f(3) = 3^2 - 4 = 5$", "$f(3) = 3^2 - 4 = 5$", "$f(3) = 3^2 - 4 = 5$",
		]);
		const velocity = formatVoiceWork([
			"Velocity as a function of time equals t squared minus four.",
			"Evaluate the velocity at three seconds.",
			"What is v of three?",
		]);
		assertCleanMarkdownAndKatex(velocity);
		assert.deepEqual(velocity.steps.map(s => s.markdown), [
			"$v(t) = t^2 - 4$", "$v(3\\,\\text{s}) = 3^2 - 4 = 5$", "$v(3) = 3^2 - 4 = 5$",
		]);
		assert.equal(velocity.steps.some(s => s.warning), false);
		const short = formatVoiceWork(["Let v of t equal t squared minus four.", "Evaluate it at t equals three."]);
		assert.equal(short.steps[1]?.markdown, "$v(3) = 3^2 - 4 = 5$");
		const ambiguous = formatVoiceWork(["v(t) = t^2 - 4", "a(t) = 2t", "Evaluate it at t equals three."]);
		assert.equal(ambiguous.steps[2]?.kind, "text");
	});

	it("associates a spoken result unit with the entire substitution and keeps typed units explicit", () => {
		for (const input of [
			"At t equals 1 second, velocity equals 1 squared -4 meters per second.",
			"Velocity at one second equals one squared minus four meters per second.",
		]) {
			const work = formatVoiceWork([input]);
			assertCleanMarkdownAndKatex(work);
			assert.equal(work.steps[0]?.markdown, "$v(1\\,\\text{s}) = (1^2 - 4)\\,\\text{m/s} = -3\\,\\text{m/s}$");
		}
		for (const input of ["v(1)=1^2-4 m/s", "Velocity at one second equals five seconds minus three meters per second."]) {
			const work = formatVoiceWork([input]);
			assert.match(work.steps[0]?.warning ?? "", /incompatible units/i);
			assert.equal(work.result, undefined);
		}
		const point = formatVoiceWork(["v(1) = 3", "velocity at one meter"]);
		assert.ok(point.steps[1]?.warning, "A saved point at t = 1 cannot supply a value at one meter");
	});

	it("formats the exact FRQ screenshot transcript with inline local result and preserves Part A", () => {
		const res = formatVoiceWork([
			"Part A",
			"Velocity at one equals one squared -4.",
		]);
		assertCleanMarkdownAndKatex(res);
		assert.equal(res.steps.length, 2);
		assert.deepEqual(res.steps[0], { markdown: "Part A", kind: "text", line: 0 });
		assert.deepEqual(res.steps[1], {
			markdown: "$v(1) = 1^2 - 4 = -3$",
			kind: "calculation",
			line: 1,
		});
		assert.equal(res.result, "$-3$");
		assert.equal(res.motion, undefined);
		assert.equal(res.steps.some(s => s.warning), false);
		assert.equal(res.steps.some(s => s.assumedUnit), false);
		assert.equal(res.variables.some(v => v.id === "t" || v.id === "v"), false);
		assert.deepEqual(res.variables, [
			{ id: "v(1)", label: "v(1)", value: "-3", line: 1 },
		]);
	});

	it("handles standalone spoken and typed function evaluations across words, digits, negatives, and decimals", () => {
		const cases: Array<[string, string, string]> = [
			["Velocity at 1 equals 1 squared minus 4.", "$v(1) = 1^2 - 4 = -3$", "$-3$"],
			["v(1) = 1^2 - 4", "$v(1) = 1^2 - 4 = -3$", "$-3$"],
			["v at 1 equals 1 squared - 4", "$v(1) = 1^2 - 4 = -3$", "$-3$"],
			["acceleration at three equals two times three", "$a(3) = 2 \\cdot 3 = 6$", "$6$"],
			["a(3) = 2 * 3", "$a(3) = 2 \\cdot 3 = 6$", "$6$"],
			["velocity at negative two equals (-2)^2 - 4", "$v(-2) = (-2)^2 - 4 = 0$", "$0$"],
			["velocity at one point five equals 1.5 squared minus 4", "$v(1.5) = 1.5^2 - 4 = -1.75$", "$-1.75$"],
			["f at 2 equals 3 times 2 plus 1", "$f(2) = 3 \\cdot 2 + 1 = 7$", "$7$"],
			["f of 2 equals 2 squared plus 1", "$f(2) = 2^2 + 1 = 5$", "$5$"],
			["velocity at t equals one equals one squared -4.", "$v(1) = 1^2 - 4 = -3$", "$-3$"],
			["So velocity at one equals one squared -4.", "So $v(1) = 1^2 - 4 = -3$", "$-3$"],
		];
		for (const [line, expectedStep, expectedResult] of cases) {
			const res = formatVoiceWork([line]);
			assertCleanMarkdownAndKatex(res);
			assert.equal(res.steps.length, 1, `Expected 1 step for: ${line}`);
			assert.equal(res.steps[0]?.kind, "calculation", `Expected calculation kind for: ${line}`);
			assert.equal(res.steps[0]?.markdown, expectedStep, `Unexpected markdown for: ${line}`);
			assert.equal(res.result, expectedResult, `Unexpected result for: ${line}`);
		}

		// Direct value assignments with and without explicit units
		const direct = formatVoiceWork([
			"position at two seconds equals ten meters",
			"velocity at t = 0 is negative 4 meters per second",
		]);
		assertCleanMarkdownAndKatex(direct);
		assert.equal(direct.steps[0]?.markdown, "$x(2\\,\\text{s}) = 10\\,\\text{m}$");
		assert.equal(direct.steps[0]?.kind, "math");
		assert.equal(direct.steps[1]?.markdown, "$v(0) = -4\\,\\text{m/s}$");
		assert.equal(direct.steps[1]?.kind, "math");
	});

	it("defines and reuses functions across subsequent lines without redefining global t", () => {
		const reuse = formatVoiceWork([
			"v(t) = t² - 4",
			"velocity at one",
			"velocity at three",
			"velocity at negative two",
			"velocity at one point five",
		]);
		assertCleanMarkdownAndKatex(reuse);
		assert.equal(reuse.steps[0]?.markdown, "$v(t) = t^2 - 4$");
		assert.equal(reuse.steps[0]?.kind, "math");
		assert.equal(reuse.steps[1]?.markdown, "$v(1) = 1^2 - 4 = -3$");
		assert.equal(reuse.steps[1]?.kind, "calculation");
		assert.equal(reuse.steps[2]?.markdown, "$v(3) = 3^2 - 4 = 5$");
		assert.equal(reuse.steps[2]?.kind, "calculation");
		assert.equal(reuse.steps[3]?.markdown, "$v(-2) = (-2)^2 - 4 = 0$");
		assert.equal(reuse.steps[4]?.markdown, "$v(1.5) = 1.5^2 - 4 = -1.75$");
		assert.equal(reuse.result, "$-1.75$");
		assert.deepEqual(reuse.variables, [
			{ id: "v(t)", label: "v(t)", value: "t^2 - 4", line: 0 },
		]);

		// Global t defined beforehand must remain untouched by v(t) and its evaluations
		const withGlobalT = formatVoiceWork([
			"t = 10",
			"v(t) = t^2 - 4",
			"velocity at one",
			"velocity at t equals three",
			"what is t",
		]);
		assertCleanMarkdownAndKatex(withGlobalT);
		assert.equal(withGlobalT.steps[2]?.markdown, "$v(1) = 1^2 - 4 = -3$");
		assert.equal(withGlobalT.steps[3]?.markdown, "$v(3) = 3^2 - 4 = 5$");
		assert.equal(withGlobalT.steps[4]?.markdown, "$t = 10$");
		assert.equal(withGlobalT.result, "$10$");
		assert.deepEqual(withGlobalT.variables, [
			{ id: "t", label: "t", value: "10", line: 0 },
			{ id: "v(t)", label: "v(t)", value: "t^2 - 4", line: 1 },
		]);
	});

	it("supports spoken definitions, symbolic references, STT capitalization, and already-formatted KaTeX", () => {
		const spokenDef = formatVoiceWork([
			"velocity of t equals t squared minus four",
			"v of t",
			"velocity at t equals one",
			"velocity at t=3",
			"v of 2",
		]);
		assertCleanMarkdownAndKatex(spokenDef);
		assert.equal(spokenDef.steps[0]?.markdown, "$v(t) = t^2 - 4$");
		assert.equal(spokenDef.steps[1]?.markdown, "$v(t)$");
		assert.equal(spokenDef.steps[1]?.kind, "math");
		assert.equal(spokenDef.steps[1]?.warning, undefined);
		assert.equal(spokenDef.steps[2]?.markdown, "$v(1) = 1^2 - 4 = -3$");
		assert.equal(spokenDef.steps[3]?.markdown, "$v(3) = 3^2 - 4 = 5$");
		assert.equal(spokenDef.steps[4]?.markdown, "$v(2) = 2^2 - 4 = 0$");
		assert.equal(spokenDef.result, "$0$");

		// Speech-recognizer capitalized T in body or sentence-initial F
		const sttCaps = formatVoiceWork([
			"v of t equals T squared -4.",
			"V at 1",
		]);
		assertCleanMarkdownAndKatex(sttCaps);
		assert.equal(sttCaps.steps[0]?.markdown, "$v(t) = t^2 - 4$");
		assert.equal(sttCaps.steps[1]?.markdown, "$v(1) = 1^2 - 4 = -3$");
		assert.equal(sttCaps.result, "$-3$");

		const symbolicFx = formatVoiceWork([
			"f of x",
			"f of x equals 2 x plus 1",
			"f(-3)",
			"F of 4",
		]);
		assertCleanMarkdownAndKatex(symbolicFx);
		assert.equal(symbolicFx.steps[0]?.markdown, "$f(x)$");
		assert.equal(symbolicFx.steps[0]?.warning, undefined);
		assert.equal(symbolicFx.steps[1]?.markdown, "$f(x) = 2 x + 1$");
		assert.equal(symbolicFx.steps[2]?.markdown, "$f(-3) = 2 \\cdot -3 + 1 = -5$");
		assert.equal(symbolicFx.steps[3]?.markdown, "$f(4) = 2 \\cdot 4 + 1 = 9$");
		assert.equal(symbolicFx.result, "$9$");

		// Already-formatted KaTeX function definition participates in later calls
		const formattedTex = formatVoiceWork([
			"$v(t) = t^2 - 4$",
			"velocity at one",
		]);
		assertCleanMarkdownAndKatex(formattedTex);
		assert.equal(formattedTex.steps[0]?.markdown, "$v(t) = t^2 - 4$");
		assert.equal(formattedTex.steps[1]?.markdown, "$v(1) = 1^2 - 4 = -3$");
		assert.equal(formattedTex.result, "$-3$");

		// Implicit multiplication inside a function body (t is not a defined function)
		const factoredBody = formatVoiceWork([
			"v(t) = t(t - 4)",
			"v(5)",
		]);
		assertCleanMarkdownAndKatex(factoredBody);
		assert.equal(factoredBody.steps[0]?.markdown, "$v(t) = t (t - 4)$");
		assert.equal(factoredBody.result, "$5$");
	});

	it("handles explicit units properly without inventing units and warns on dimensional mismatches", () => {
		// Dimensionless formula queried with explicit time unit -> evaluates scalar, does NOT invent m/s
		const unitlessWithTime = formatVoiceWork([
			"v(t) = t^2 - 4",
			"velocity at t equals one second",
			"what is the velocity at t equals 500 milliseconds",
		]);
		assertCleanMarkdownAndKatex(unitlessWithTime);
		assert.equal(unitlessWithTime.steps[1]?.markdown, "$v(1\\,\\text{s}) = 1^2 - 4 = -3$");
		assert.equal(unitlessWithTime.steps[1]?.assumedUnit, undefined);
		assert.equal(unitlessWithTime.steps[2]?.markdown, "$v(500\\,\\text{ms}) = 0.5^2 - 4 = -3.75$");
		assert.equal(unitlessWithTime.result, "$-3.75$");

		// Dimensionless linear formula a(t) = 2t queried with 3 seconds -> must NOT emit "6 s"
		const linearNoBogusUnit = formatVoiceWork([
			"a(t) = 2 t",
			"acceleration at t equals 3 seconds",
		]);
		assertCleanMarkdownAndKatex(linearNoBogusUnit);
		assert.equal(linearNoBogusUnit.steps[1]?.markdown, "$a(3\\,\\text{s}) = 2 \\cdot 3 = 6$");
		assert.equal(linearNoBogusUnit.result, "$6$");

		// Dimensioned formula preserves full dimensional arithmetic and unit conversion
		const dimensioned = formatVoiceWork([
			"x(t) = 5 m/s * t + 2 m",
			"position at t equals 3 seconds",
		]);
		assertCleanMarkdownAndKatex(dimensioned);
		assert.equal(dimensioned.steps[1]?.markdown, "$x(3\\,\\text{s}) = 5\\,\\text{m/s} \\cdot 3\\,\\text{s} + 2\\,\\text{m} = 17\\,\\text{m}$");
		assert.equal(dimensioned.result, "$17\\,\\text{m}$");

		// Incompatible unit passed to time parameter t -> explicit warning, no guessed result
		const wrongUnit = formatVoiceWork([
			"v(t) = t^2 - 4",
			"velocity at t equals 2 meters",
		]);
		assertCleanMarkdownAndKatex(wrongUnit);
		assert.equal(wrongUnit.result, undefined);
		assert.match(wrongUnit.steps[1]?.warning ?? "", /incompatible units/i);
	});

	it("evaluates compound expressions, speed magnitude, function redefinition, and out-of-order queries", () => {
		const compound = formatVoiceWork([
			"v(t) = t^2 - 4",
			"v(3) - v(1)",
			"velocity at 3 minus velocity at 1",
			"a_avg = (v(3) - v(1)) / (3 - 1)",
			"speed at one",
		]);
		assertCleanMarkdownAndKatex(compound);
		assert.equal(compound.steps[1]?.markdown, "$v(3) - v(1) = 5 - (-3) = 8$");
		assert.equal(compound.steps[2]?.markdown, "$v(3) - v(1) = 5 - (-3) = 8$");
		assert.equal(compound.steps[3]?.markdown, "$a_{\\text{avg}} = \\frac{v(3) - v(1)}{3 - 1} = \\frac{5 - (-3)}{3 - 1} = 4$");
		assert.equal(compound.steps[4]?.markdown, "$\\left|v(1)\\right| = \\left|1^2 - 4\\right| = 3$");
		assert.equal(compound.result, "$3$");

		// Redefining a function preserves earlier steps and uses new definition afterward
		const redef = formatVoiceWork([
			"v(t) = t^2 - 4",
			"velocity at one",
			"v(t) = 2 t + 1",
			"velocity at one",
		]);
		assertCleanMarkdownAndKatex(redef);
		assert.equal(redef.steps[1]?.markdown, "$v(1) = 1^2 - 4 = -3$");
		assert.equal(redef.steps[3]?.markdown, "$v(1) = 2 \\cdot 1 + 1 = 3$");
		assert.equal(redef.result, "$3$");
		assert.deepEqual(redef.variables, [
			{ id: "v(t)", label: "v(t)", value: "2 t + 1", line: 2 },
		]);

		// Out-of-order query resolves once function definition appears later
		const outOfOrder = formatVoiceWork([
			"find velocity at t equals one",
			"v(t) = t^2 - 4",
		]);
		assertCleanMarkdownAndKatex(outOfOrder);
		assert.equal(outOfOrder.steps[0]?.markdown, "$v(1) = 1^2 - 4 = -3$");
		assert.equal(outOfOrder.steps[0]?.kind, "calculation");
		assert.equal(outOfOrder.result, "$-3$");

		// Nested defined functions
		const nested = formatVoiceWork([
			"f(x) = x + 1",
			"g(x) = f(x)^2",
			"g(2)",
		]);
		assertCleanMarkdownAndKatex(nested);
		assert.equal(nested.result, "$9$");
	});

	it("supports prior-result references into and out of function evaluations", () => {
		// Prior result out of a standalone function evaluation
		const outRef = formatVoiceWork([
			"Velocity at one equals one squared -4.",
			"that times two",
			"v(1) + 10",
		]);
		assertCleanMarkdownAndKatex(outRef);
		assert.equal(outRef.steps[0]?.markdown, "$v(1) = 1^2 - 4 = -3$");
		assert.equal(outRef.steps[1]?.markdown, "$-3 \\cdot 2 = -6$");
		assert.equal(outRef.steps[2]?.markdown, "$v(1) + 10 = -3 + 10 = 7$");
		assert.equal(outRef.result, "$7$");

		// Prior result as argument and RHS
		const inRef = formatVoiceWork([
			"1 plus 2",
			"v(t) = t^2 - 4",
			"velocity at that",
			"velocity at 5 equals the previous result",
		]);
		assertCleanMarkdownAndKatex(inRef);
		assert.equal(inRef.steps[2]?.markdown, "$v(3) = 3^2 - 4 = 5$");
		assert.equal(inRef.steps[3]?.markdown, "$v(5) = 5$");
		assert.equal(inRef.steps[3]?.kind, "math");

		// Missing previous result warns without inventing
		const missingPrev = formatVoiceWork([
			"velocity at one equals this",
			"velocity at two equals the previous result",
		]);
		assertCleanMarkdownAndKatex(missingPrev);
		assert.match(missingPrev.steps[0]?.warning ?? "", /no previous result/i);
		assert.match(missingPrev.steps[1]?.warning ?? "", /no previous result/i);
		assert.equal(missingPrev.result, undefined);
	});

	it("does not implicitly solve unseen tutor questions and stays bounded on errors and recursion", () => {
		// Querying v(1) without defining v(t) never guesses t^2 - 4 or invents global t
		const unseen = formatVoiceWork([
			"velocity at t equals one",
			"velocity at t equals one second",
			"find velocity at one",
		]);
		assertCleanMarkdownAndKatex(unseen);
		assert.equal(unseen.result, undefined);
		assert.deepEqual(unseen.variables, []);
		assert.equal(unseen.steps[0]?.markdown, "$v(1)$");
		assert.match(unseen.steps[0]?.warning ?? "", /not defined/i);
		assert.equal(unseen.steps[1]?.markdown, "$v(1\\,\\text{s})$");
		assert.match(unseen.steps[1]?.warning ?? "", /not defined/i);
		assert.equal(unseen.steps[2]?.markdown, "Find $v(1)$");
		assert.match(unseen.steps[2]?.warning ?? "", /not defined/i);

		// Recursion, division by zero, domain error, and incomplete phrase are safely bounded
		const recursive = formatVoiceWork(["f(x) = f(x)", "f(1)"]);
		assertCleanMarkdownAndKatex(recursive);
		assert.equal(recursive.result, undefined);
		assert.match(recursive.steps[1]?.warning ?? "", /nested too deeply/i);

		const mutual = formatVoiceWork(["f(x) = x + 1", "g(x) = f(x)", "f(x) = g(x)", "f(2)"]);
		assertCleanMarkdownAndKatex(mutual);
		assert.equal(mutual.result, undefined);
		assert.match(mutual.steps[3]?.warning ?? "", /nested too deeply/i);

		const divZero = formatVoiceWork(["v(t) = 10 / t", "velocity at zero"]);
		assertCleanMarkdownAndKatex(divZero);
		assert.equal(divZero.result, undefined);
		assert.match(divZero.steps[1]?.warning ?? "", /division by zero/i);

		const badRoot = formatVoiceWork(["f(x) = sqrt(x)", "f(-4)"]);
		assertCleanMarkdownAndKatex(badRoot);
		assert.equal(badRoot.result, undefined);
		assert.match(badRoot.steps[1]?.warning ?? "", /negative/i);

		const incomplete = formatVoiceWork(["velocity at t equals", "velocity at one equals"]);
		assertCleanMarkdownAndKatex(incomplete);
		assert.equal(incomplete.result, undefined);
		assert.match(incomplete.steps[0]?.warning ?? "", /incomplete/i);
		assert.match(incomplete.steps[1]?.warning ?? "", /incomplete/i);
	});

	it("preserves natural language false positives, existing subscripts, and algebraic juxtaposition", () => {
		const proseLines = [
			"Part A",
			"Part B.",
			"The velocity at rest is zero.",
			"The velocity at the top is zero.",
			"Velocity at first is positive.",
			"The velocity at this point is increasing.",
			"Look at one example.",
			"We meet at five.",
			"Work at home.",
			"Work at two jobs.",
			"Work at 2.",
			"Time is running out.",
			"Speed of light is constant.",
			"Rate of change is positive.",
			"Direction of motion changes.",
			"Center of mass is here.",
			"Distance of 12 meters",
			"Force of gravity is downward.",
			"Force of friction opposes motion.",
			"A car at 50 miles per hour.",
			"Acceleration is constant at all times.",
			"I am at 3.",
			"Position at the origin.",
			"VFT is useful.",
			"The object starts at zero and moves right.",
		];
		const prose = formatVoiceWork(proseLines);
		assertCleanMarkdownAndKatex(prose);
		assert.equal(prose.result, undefined);
		assert.deepEqual(prose.variables, []);
		assert.equal(prose.steps.length, proseLines.length);
		for (let i = 0; i < proseLines.length; i++) {
			assert.equal(prose.steps[i]?.kind, "text", `Expected prose for: ${proseLines[i]}`);
			assert.equal(prose.steps[i]?.warning, undefined, `Unexpected warning for: ${proseLines[i]}`);
			assert.equal(prose.steps[i]?.markdown, proseLines[i], `Unexpected rewrite for: ${proseLines[i]}`);
		}

		// Numbered subscripts and implicit multiplication still work identically
		const compat = formatVoiceWork([
			"distance of 1 equals 12 meters",
			"time of two equals 4 seconds",
			"distance of 1 divided by time of two",
			"2 x (y + 1)",
		]);
		assertCleanMarkdownAndKatex(compat);
		assert.equal(compat.steps[0]?.markdown, "$d_1 = 12\\,\\text{m}$");
		assert.equal(compat.steps[1]?.markdown, "$t_2 = 4\\,\\text{s}$");
		assert.equal(compat.steps[2]?.markdown, "$d_1 \\div t_2 = 12\\,\\text{m} \\div 4\\,\\text{s} = 3\\,\\text{m/s}$");
		assert.equal(compat.steps[3]?.markdown, "$2 x (y + 1)$");
	});
});
