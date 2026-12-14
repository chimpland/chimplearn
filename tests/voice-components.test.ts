import { describe, it } from "node:test";
import assert from "node:assert/strict";
import katex from "katex";
import { formatVoiceWork, joinVoiceMath, type VoiceWorkResult } from "../src/core/voice-math.ts";
import { cleanSpokenFinal } from "../components/voice-disfluencies.ts";
import { normalizeComponentNames } from "../src/core/voice-math/component-names.ts";
import { parseDirectSymbol } from "../src/core/voice-math/lexicon.ts";

function assertCleanMarkdownAndKatex(res: VoiceWorkResult): void {
	assert.ok(Array.isArray(res.variables));
	const seenIds = new Set<string>();
	for (const v of res.variables) {
		assert.ok(v.id.length > 0);
		assert.equal(seenIds.has(v.id), false, `Duplicate variable id: ${v.id}`);
		seenIds.add(v.id);
		assert.equal(v.label.includes("$"), false);
		assert.equal(v.value.includes("$"), false);
		assert.doesNotThrow(() => katex.renderToString(v.label, { displayMode: false, throwOnError: true }), v.label);
		assert.doesNotThrow(() => katex.renderToString(v.value, { displayMode: false, throwOnError: true }), v.value);
	}
	const strings = res.steps.map(s => s.markdown);
	if (res.result !== undefined) strings.push(res.result);
	for (const md of strings) {
		assert.equal(/<\/?[a-z][^>]*>/i.test(md), false);
		for (const m of md.matchAll(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g)) {
			const tex = m[1] ?? m[2]!;
			assert.doesNotThrow(
				() => katex.renderToString(tex, { displayMode: Boolean(m[1]), throwOnError: true }),
				`Invalid KaTeX: ${tex}`,
			);
		}
	}
}

describe("physics component names and Apple word-decimal normalization", () => {
	it("keeps the second cart's mass inside a spoken or typed denominator", () => {
		const givens = ["Mass of A equals 2 kilograms.", "Mass of B equals 1 kilogram.",
			"Initial velocity of A equals 3 meters per second.", "Initial velocity of B equals zero meters per second."];
		for (const denominator of ["open parentheses mass of A plus mass of B close parentheses", "(mass of A + mass of B)"]) {
			const final = "Final velocity equals open parentheses mass of A times initial velocity of A plus mass of B times initial velocity of B close parentheses divided by " + denominator + ".";
			const work = formatVoiceWork([...givens, final]);
			assertCleanMarkdownAndKatex(work);
			assert.equal(work.result, "$2\\,\\text{m/s}$");
			assert.match(work.steps[4]!.markdown, /m_A \+ m_B/);
		}
		assert.equal(normalizeComponentNames("The mass of a closed system."), "The mass of a closed system.");
	});

	const balance = "$m_A v_{Ax,i} + m_B v_{Bx,i} = m_A v_{Ax,f} + m_B v_{Bx,f}$";
	const spoken = "M sub A times V sub A x initial plus M sub B times V sub B x initial equals M sub A times V sub A x final plus M sub B times V sub B x final";
	const natural = "A's mass times A's initial x velocity plus B's mass times B's initial x velocity equals A's mass times A's final x velocity plus B's mass times B's final x velocity";

	it("keeps each mass with its velocity and preserves the tutor's object, axis and state order", () => {
		for (const equation of [
			spoken, natural, spoken.replaceAll(" sub ", " subscript "),
			spoken.replaceAll("x initial", "x comma I").replaceAll("x final", "x comma F"),
			"m_Av_{Ax,i} + m_Bv_{Bx,i} = m_Av_{Ax,f} + m_Bv_{Bx,f}",
			"m_A v_i_A_x + m_B v_i_B_x = m_A v_f_A_x + m_B v_f_B_x",
			"m sub A v sub A x i plus m sub B v sub B x i equals m sub A v sub A x f plus m sub B v sub B x f",
		]) {
			const work = formatVoiceWork([equation]);
			assertCleanMarkdownAndKatex(work);
			assert.deepEqual(work.steps, [{ markdown: balance, kind: "math", line: 0 }], equation);
			assert.equal(work.result, undefined);
		}
	});

	it("can pause at every word, even inside the name or in the middle of a measurement", () => {
		for (const sentence of [spoken, natural, "P sub A initial equals 3 kilogram meters per second",
			"V sub B x equals five point six seven meters per second", "initial kinetic energy equals 9 joules",
			"mass of puck A times the initial x velocity of puck A"]) {
			const words = sentence.split(" ");
			const expected = formatVoiceWork([sentence]);
			assert.equal(expected.steps[0]?.kind, "math");
			let fragment = words[0] + ".";
			for (const word of words.slice(1)) {
				const combined = joinVoiceMath(fragment, word + ".");
				assert.ok(combined, fragment + " | " + word);
				fragment = combined;
			}
			assert.deepEqual(formatVoiceWork([fragment]), expected);
			for (let i = 1; i < words.length; i++) {
				const pieces = [words.slice(0, i).join(" ") + ".", words.slice(i).join(" ") + "."];
				assert.deepEqual(formatVoiceWork(pieces), expected, pieces.join(" | "));
			}
		}
	});

	it("resolves the four-term balance whether the learner starts with the law or with the values", () => {
		const givens = ["A's mass is 0.5 kilograms.", "B's mass is 0.3 kilograms.",
			"V sub A x initial equals 6 meters per second.", "V sub B x initial equals 0 meters per second.",
			"A's final x velocity equals 3 meters per second times cosine of thirty degrees."];
		for (const lines of [[spoken, ...givens], [...givens, spoken]]) {
			const work = formatVoiceWork(lines);
			assertCleanMarkdownAndKatex(work);
			assert.equal(work.result, "$5.6699\\,\\text{m/s}$");
			assert.match(work.steps.at(-1)!.markdown, /v_\{Bx,f\} = 5\.6699\\,\\text\{m\/s\}\$$/);
			assert.deepEqual(work.variables.map(v => v.id), ["m_A", "m_B", "v_i_A_x", "v_i_B_x", "v_f_A_x", "v_f_B_x"]);
			assert.equal(work.variables.at(-1)?.label, "v_{Bx,f}");
			assert.equal(formatVoiceWork([...lines, "Calculate B's final x velocity."]).result, work.result);
			assert.equal(formatVoiceWork([...lines, "calculate v sub B x initial"]).result, "$0\\,\\text{m/s}$");
		}
		assert.equal(formatVoiceWork([spoken, ...givens.slice(0, 4)]).variables.some(v => v.id === "v_f_B_x"), false);
		const mixed = formatVoiceWork([spoken, ...givens.slice(0, 4), "v sub A x final equals two kilograms"]);
		assert.equal(mixed.variables.some(v => v.id === "v_f_B_x"), false);
	});

	it("recalls signed components, energy and momentum across typed, spoken and saved labels", () => {
		const result = formatVoiceWork([
			"0.5 times 6 plus 0 equals 0.5 times open parenthesis 3 cosine 30 degrees close parenthesis plus 0.3 times v sub B x.",
			"0 plus 0 equals 0.5 times open parenthesis 3 sine 30 degrees close parenthesis plus 0.3 times v sub B y.",
			"square root of v sub B x squared plus v sub B y squared", "arc tangent of v sub B y over v sub B x",
		]);
		assertCleanMarkdownAndKatex(result);
		assert.deepEqual(result.variables.map(v => [v.label, v.value]), [["v_{Bx}", "5.6699"], ["v_{By}", "-2.5"]]);
		assert.match(result.steps[2]!.markdown, /= 6\.1966\$$/);
		assert.equal(result.result, "$-23.794^\\circ$");
		const restored = formatVoiceWork(["$v_{Bx,f} = 4$", "v sub A final equals 3 i hat minus 2 j hat", "Calculate B's final x velocity plus V sub A y final"]);
		assert.equal(restored.result, "$2$");
		const energy = formatVoiceWork(["Initial kinetic energy equals 9 joules", "K sub F equals 8.01 joules", "calculate K initial minus final kinetic energy"]);
		assert.deepEqual(energy.variables.map(v => v.label), ["K_i", "K_f"]);
		assert.equal(energy.result, "$0.99\\,\\text{J}$");
		const momentum = formatVoiceWork(["Final momentum of B equals 3 kg m/s", "calculate p_f(B)", "calculate P sub B final"]);
		assert.deepEqual(momentum.variables.map(v => v.id), ["p_f_B"]);
		assert.equal(momentum.steps.some(s => s.warning), false);
		assert.equal(momentum.result, "$3\\,\\text{kg}\\cdot\\text{m}/\\text{s}$");
	});

	it("handles Mac speech substitutions only with evidence for the symbol", () => {
		const finals = [
			"M cell A times V sub AX initial plus M cell B times V sub BX initial.",
			"Equals m salv A times v salv AX final plus m salv B times v salv BX final.",
		];
		assert.equal(formatVoiceWork(finals.map(cleanSpokenFinal)).steps[0]?.markdown, balance);
		assert.equal(formatVoiceWork(["The subscript BX equals 5.67 meters per second."].map(cleanSpokenFinal)).variables[0]?.label, "v_{Bx}");
		const measured = formatVoiceWork([
			...finals, "A's initial X velocity equals 6 meters per second.", "These initial x velocity equals 0 meters per second.",
			"A's final x velocity equals 3 meters per second times cosine of 30 degrees.", "Ace mass equals 0.5 kilograms.", "B's mass equals 0.3 kilograms.",
		].map(cleanSpokenFinal));
		assert.equal(measured.result, "$5.6699\\,\\text{m/s}$");
		for (const s of ["M subscript 8 equals 3.", "These are BX.", "These initial velocity estimates look off.", "Ace mass is important.",
			"The subscript BY is unusual.", "The massive object slowed down.", "I have a pug."]) {
			assert.equal(cleanSpokenFinal(s), s);
		}
		assert.equal(formatVoiceWork(["m subscript 8 times v subscript AX final"]).steps[0]?.markdown, "$m_8 \\cdot v_{Ax,f}$");
	});

	it("recognizes a spoken component before a pause and divides the whole difference", () => {
		for (const name of ["Final X velocity of B", "The subscript BX final", "These final x velocity"]) {
			const work = formatVoiceWork([name + " equals 0.4 times 5-0.4×2.", "All over 0.6."].map(cleanSpokenFinal));
			assert.deepEqual(work.steps.map(s => s.markdown), ["$v_{Bx,f} = \\frac{0.4 \\cdot 5 - 0.4 \\cdot 2}{0.6} = 2$"]);
		}
		const work = formatVoiceWork(["Massive A equals 0.4.", "Massive B equals 0.6.", "Mass of A plus mass of B."].map(cleanSpokenFinal));
		assert.equal(work.result, "$1$");
		for (const text of ["Massive A stars are bright.", "The subscript BX final is a label.", "These are VX final equals 0.4 times 5.",
			"Literal Massive A equals 0.4.", "Mass of 8 times 5."]) assert.equal(cleanSpokenFinal(text), text);
	});

	it("saves and renders 'Final momentum of subscript B, X equals one.3397.' as p_{f,B,x} = 1.3397", () => {
		const res = formatVoiceWork(["Final momentum of subscript B, X equals one.3397."]);
		assertCleanMarkdownAndKatex(res);
		assert.equal(res.steps.length, 1);
		assert.equal(res.steps[0]?.kind, "math");
		assert.equal(res.steps[0]?.warning, undefined);
		assert.equal(res.steps[0]?.markdown, "$p_{f,B,x} = 1.3397$");
		assert.deepEqual(res.variables, [
			{ id: "p_f_B_x", label: "p_{f,B,x}", value: "1.3397", line: 0 },
		]);
	});

	it("normalizes all natural spoken and typed variants to the same canonical symbols", () => {
		const momentumBForms = [
			"Final momentum of subscript B, X",
			"The final momentum of subscript B, X",
			"final momentum of sub B x",
			"final momentum subscript B, x",
			"final momentum of puck B, x",
			"final momentum of puck B in the x direction",
			"final momentum in the x direction of puck B",
			"final momentum of B x",
			"final momentum of B, x",
			"final x momentum of puck B",
			"final x-momentum of B",
			"x component of final momentum of puck B",
			"the x-component of the final momentum of B",
			"puck B's final momentum in the x direction",
			"puck B final x momentum",
			"p f B x",
			"P F B X",
			"p f, B, x",
			"p sub f B x",
			"p subscript f, B, x",
			"p sub f sub B sub x",
			"p_f sub B, x",
			"p_fBx",
			"p_fbx",
			"p_f_Bx",
			"p_fB_x",
			"p_f_B_x",
			"p_{f,B,x}",
			"p_{f, B, x}",
			"p_{B,f,x}",
			"p_Bfx",
			"pfBx",
			"pfbx",
			"p_f(B), x",
			"p B f x",
		];
		for (const form of momentumBForms) {
			const norm = normalizeComponentNames(form);
			assert.equal(norm, "p_f_B_x", `Expected p_f_B_x for "${form}", got "${norm}"`);
			// Idempotent
			assert.equal(normalizeComponentNames(norm), "p_f_B_x");
		}
		assert.deepEqual(parseDirectSymbol("p_f_B_x"), { id: "p_f_B_x", latex: "p_{f,B,x}" });
		assert.deepEqual(parseDirectSymbol("p_{f,B,x}"), { id: "p_f_B_x", latex: "p_{f,B,x}" });

		const velocityForms: Array<[string, string, { id: string; latex: string }]> = [
			["final velocity of B", "v_f_B", { id: "v_f_B", latex: "v_{f,B}" }],
			["final velocity of puck B", "v_f_B", { id: "v_f_B", latex: "v_{f,B}" }],
			["v_f(B)", "v_f_B", { id: "v_f_B", latex: "v_{f,B}" }],
			["v_f,B", "v_f_B", { id: "v_f_B", latex: "v_{f,B}" }],
			["v f B", "v_f_B", { id: "v_f_B", latex: "v_{f,B}" }],
			["vfB", "v_f_B", { id: "v_f_B", latex: "v_{f,B}" }],
			["v_{f,B}", "v_f_B", { id: "v_f_B", latex: "v_{f,B}" }],
			["initial velocity of puck A", "v_i_A", { id: "v_i_A", latex: "v_{i,A}" }],
			["initial velocity of cart C", "v_i_C", { id: "v_i_C", latex: "v_{i,C}" }],
			["v_i(D)", "v_i_D", { id: "v_i_D", latex: "v_{i,D}" }],
			["v f B x", "v_f_B_x", { id: "v_f_B_x", latex: "v_{f,B,x}" }],
			["v_fBx", "v_f_B_x", { id: "v_f_B_x", latex: "v_{f,B,x}" }],
			["initial velocity of puck A in the y direction", "v_i_A_y", { id: "v_i_A_y", latex: "v_{i,A,y}" }],
			["y component of initial velocity of puck A", "v_i_A_y", { id: "v_i_A_y", latex: "v_{i,A,y}" }],
			["final velocity in the x direction", "v_f_x", { id: "v_f_x", latex: "v_{f,x}" }],
			["initial momentum of puck A, y", "p_i_A_y", { id: "p_i_A_y", latex: "p_{i,A,y}" }],
			["final momentum of puck 1, x", "p_f_1_x", { id: "p_f_1_x", latex: "p_{f,1,x}" }],
			["mass of puck A", "m_A", { id: "m_A", latex: "m_A" }],
			["puck B's mass", "m_B", { id: "m_B", latex: "m_B" }],
		];
		for (const [raw, expectedNorm, expectedSym] of velocityForms) {
			const norm = normalizeComponentNames(raw);
			assert.equal(norm, expectedNorm, `Expected ${expectedNorm} for "${raw}", got "${norm}"`);
			assert.equal(normalizeComponentNames(norm), expectedNorm);
			assert.deepEqual(parseDirectSymbol(norm), expectedSym);
		}
	});

	it("handles velocity-only forms from the previous parser regex as well as momentum forms in formatVoiceWork", () => {
		const res = formatVoiceWork([
			"initial velocity of puck A equals two.5 meters per second",
			"final velocity of B equals one.5 m/s",
			"v_f(A) = 1.0 m/s",
			"v_i,B = 0 m/s",
			"calculate final velocity of B plus v_f(A)",
		]);
		assertCleanMarkdownAndKatex(res);
		assert.equal(res.steps[0]?.markdown, "$v_{i,A} = 2.5\\,\\text{m/s}$");
		assert.equal(res.steps[1]?.markdown, "$v_{f,B} = 1.5\\,\\text{m/s}$");
		assert.equal(res.steps[2]?.markdown, "$v_{f,A} = 1\\,\\text{m/s}$");
		assert.equal(res.steps[3]?.markdown, "$v_{i,B} = 0\\,\\text{m/s}$");
		assert.equal(res.steps[4]?.kind, "calculation");
		assert.equal(res.result, "$2.5\\,\\text{m/s}$");
		assert.deepEqual(res.variables.map(v => v.id), ["v_i_A", "v_f_B", "v_f_A", "v_i_B"]);
	});

	it("reuses saved component variables across arithmetic, magnitude, angle, vector, and nested calculations", () => {
		// Arithmetic + magnitude + angle (arctan) + vector reuse across mixed spoken/typed spellings
		const res = formatVoiceWork([
			"Final momentum of subscript B, X equals one.3397.",
			"Final momentum of subscript B, Y equals zero.7735.",
			"calculate square root of p f B x squared plus p_fBy squared",
			"calculate inverse tangent of (p_{f,B,y} / p_fBx)",
			"final momentum of puck B = p_fBx i hat + p_fBy j hat",
		]);
		assertCleanMarkdownAndKatex(res);
		assert.equal(res.steps[0]?.markdown, "$p_{f,B,x} = 1.3397$");
		assert.equal(res.steps[1]?.markdown, "$p_{f,B,y} = 0.7735$");
		assert.equal(res.steps[2]?.kind, "calculation");
		assert.match(res.steps[2]!.markdown, /\\sqrt\{p_\{f,B,x\}\^2 \+ p_\{f,B,y\}\^2\}/);
		assert.match(res.steps[2]!.markdown, /= 1\.547\$$/);
		assert.equal(res.steps[3]?.kind, "calculation");
		assert.match(res.steps[3]!.markdown, /= 30\.0008\^\\circ\$$/);
		assert.equal(res.steps[4]?.kind, "calculation");
		assert.match(res.steps[4]!.markdown, /\\vec\{p\}_\{B,f\} = p_\{f,B,x\}\\,\\hat\{\\imath\} \+ p_\{f,B,y\}\\,\\hat\{\\jmath\} = 1\.3397\\,\\hat\{\\imath\} \+ 0\.7735\\,\\hat\{\\jmath\}/);
		assert.equal(res.steps.some(s => s.warning), false);

		// Nested 2D collision conservation calculation with explicit masses and trig components (no inferred masses/units/signs)
		const collision = formatVoiceWork([
			"mass of puck A is zero.5 kg",
			"initial velocity of puck A, x equals four.0 meters per second",
			"p_iAx = m_A * v_iAx",
			"p_{f,A,x} = 0.6603 kg*m/s",
			"p_iAx = p_fAx + p_fBx",
			"v f B x = p_fBx / zero.5 kg",
		]);
		assertCleanMarkdownAndKatex(collision);
		assert.equal(collision.steps.some(s => s.warning), false);
		assert.equal(collision.variables.find(v => v.id === "p_i_A_x")?.value, "2\\,\\text{kg}\\cdot\\text{m/s}");
		assert.ok(collision.steps.some(s => s.kind === "calculation" && /p_\{f,B,x\} = .*1\.3397\\,\\text\{kg\}\\cdot\\text\{m\/s\}\$$/.test(s.markdown)));
		assert.equal(collision.result, "$2.6794\\,\\text{m/s}$");

		// Already-formatted TeX component assignment, trig decomposition, spokenMagnitude brackets, and delta component
		const extra = formatVoiceWork([
			"$p_{f,B,x} = 1.3397$",
			"calculate p f B x * 2",
			"final velocity of B = 4",
			"v_f_B_x = final velocity of B * cosine of 60 degrees",
			"p_iBx = 0.5",
			"change in momentum of puck B, x = p_fBx - p_iBx",
			"square root of open parenthesis p f B x close parenthesis squared plus open parenthesis p_iBx close parenthesis squared",
		]);
		assertCleanMarkdownAndKatex(extra);
		assert.equal(extra.steps.some(s => s.warning), false);
		assert.equal(extra.steps[1]?.markdown, "$p_{f,B,x} \\cdot 2 = 1.3397 \\cdot 2 = 2.6794$");
		assert.equal(extra.variables.find(v => v.id === "v_f_B_x")?.value, "2");
		assert.equal(extra.variables.find(v => v.id === "Delta_p_B_x")?.value, "0.8397");
		assert.match(extra.steps.at(-1)!.markdown, /\\sqrt\{.*p_\{f,B,x\}.*\^2 \+ .*p_\{i,B,x\}.*\^2\} = .* = 1\.43\$$/);
	});

	it("normalizes Apple word-decimal numbers everywhere in math without touching prose or sentence boundaries", () => {
		const res = formatVoiceWork([
			"x = one.3397",
			"y = -zero.25",
			"calculate two.5 times four.2",
			"calculate twenty-five.5 plus ten.25",
			"calculate twenty five.5 plus negative one.25",
			"calculate two.0 * cosine of thirty.0 degrees",
			"one.5 i hat minus zero.5 j hat",
		]);
		assertCleanMarkdownAndKatex(res);
		assert.equal(res.steps[0]?.markdown, "$x = 1.3397$");
		assert.equal(res.steps[1]?.markdown, "$y = -0.25$");
		assert.equal(res.steps[2]?.markdown, "$2.5 \\cdot 4.2 = 10.5$");
		assert.equal(res.steps[3]?.markdown, "$25.5 + 10.25 = 35.75$");
		assert.equal(res.steps[4]?.markdown, "$25.5 + -1.25 = 24.25$");
		assert.match(res.steps[5]!.markdown, /2 \\cdot \\cos\(30\^\\circ\) = 1\.7321/);
		assert.equal(res.steps[6]?.markdown, "$1.5\\,\\hat{\\imath} - 0.5\\,\\hat{\\jmath}$");

		// Never alter non-decimal words or sentence boundaries
		assert.equal(normalizeComponentNames("done.3397"), "done.3397");
		assert.equal(normalizeComponentNames("Section one. 3397 is next."), "Section one. 3397 is next.");
		assert.equal(normalizeComponentNames("foo.one.5"), "foo.one.5");
		assert.equal(normalizeComponentNames("And the initial velocity is -one."), "And the initial velocity is -one.");
	});

	it("does not infer omitted masses, units, signs, or values", () => {
		// Unitless assignment stays unitless (no inferred kg*m/s or m/s)
		const unitless = formatVoiceWork([
			"Final momentum of subscript B, X equals one.3397.",
			"final velocity of B equals two.5",
		]);
		assertCleanMarkdownAndKatex(unitless);
		assert.equal(unitless.steps[0]?.markdown, "$p_{f,B,x} = 1.3397$");
		assert.equal(unitless.steps[0]?.assumedUnit, undefined);
		assert.equal(unitless.steps[1]?.markdown, "$v_{f,B} = 2.5$");
		assert.equal(unitless.steps[1]?.assumedUnit, undefined);

		// Asking for an undefined component warns instead of inventing values or masses
		const missing = formatVoiceWork([
			"Final momentum of subscript B, X equals one.3397.",
			"calculate v f B x",
		]);
		assertCleanMarkdownAndKatex(missing);
		assert.equal(missing.result, undefined);
		assert.match(missing.steps[1]?.warning ?? "", /missing values/i);
	});

	it("preserves English prose, user functions like v(t), numbered subscripts, pi, vector i-hat, and multiply x", () => {
		const res = formatVoiceWork([
			"v(t) = t^2 - 4",
			"velocity of t",
			"v(3)",
			"distance of 1 equals 12 meters",
			"time of two is 4 seconds",
			"calculate pi times 2",
			"The initial velocity of a car is fast.",
			"We solve via conservation of momentum.",
			"In question 2, I have a different idea.",
			"The final velocity of a ball is unknown.",
			"v_f_B = 5",
			"v_f_B x 2",
		]);
		assertCleanMarkdownAndKatex(res);
		assert.equal(res.steps[0]?.markdown, "$v(t) = t^2 - 4$");
		assert.equal(res.steps[1]?.markdown, "$v(t)$");
		assert.equal(res.steps[2]?.markdown, "$v(3) = 3^2 - 4 = 5$");
		assert.equal(res.steps[3]?.markdown, "$d_1 = 12\\,\\text{m}$");
		assert.equal(res.steps[4]?.markdown, "$t_2 = 4\\,\\text{s}$");
		assert.match(res.steps[5]!.markdown, /\\pi \\cdot 2 = 6\.2832/);
		assert.equal(res.steps[6]?.kind, "text");
		assert.equal(res.steps[6]?.markdown, "The initial velocity of a car is fast.");
		assert.equal(res.steps[7]?.kind, "text");
		assert.equal(res.steps[7]?.markdown, "We solve via conservation of momentum.");
		assert.equal(res.steps[8]?.kind, "text");
		assert.equal(res.steps[8]?.markdown, "In question 2, I have a different idea.");
		assert.equal(res.steps[9]?.kind, "text");
		assert.equal(res.steps[9]?.markdown, "The final velocity of a ball is unknown.");
		assert.equal(res.steps[10]?.markdown, "$v_{f,B} = 5$");
		assert.equal(res.steps[11]?.markdown, "$v_{f,B} \\cdot 2 = 5 \\cdot 2 = 10$");

		// Direct guard checks on edge tokens
		assert.equal(normalizeComponentNames("v(t)"), "v(t)");
		assert.equal(normalizeComponentNames("velocity of t"), "velocity of t");
		assert.equal(normalizeComponentNames("v i hat + u j hat"), "v i hat + u j hat");
		assert.equal(normalizeComponentNames("v f(x)"), "v f(x)");
		assert.equal(normalizeComponentNames("via conservation of momentum"), "via conservation of momentum");
		assert.equal(normalizeComponentNames("pi * r^2"), "pi * r^2");
		assert.equal(normalizeComponentNames("v_idx"), "v_idx");
		assert.equal(normalizeComponentNames("v_avg"), "v_avg");
		assert.equal(normalizeComponentNames("v_f d"), "v_f d");
		assert.equal(normalizeComponentNames("for p I got 5"), "for p I got 5");

		// Bounded on oversized input
		const oversized = "final momentum of subscript B, X ".repeat(100);
		assert.equal(normalizeComponentNames(oversized), oversized);
	});
});
