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

describe("formatVoiceWork", () => {
	it("computes kinematics acceleration from explicit formula and spoken givens", () => {
		const res = formatVoiceWork([
			"acceleration equals final velocity minus initial velocity all over time",
			"initial velocity is five meters per second",
			"final velocity is 25 meters per second",
			"time is four seconds",
		]);
		assertCleanMarkdownAndKatex(res);
		assert.equal(res.result, "$5\\,\\text{m/s}^2$");
		assert.equal(res.steps.length, 5);
		assert.equal(res.steps[0]?.kind, "math");
		assert.equal(res.steps[0]?.markdown, "$a = \\frac{v_f - v_i}{t}$");
		assert.equal(res.steps[1]?.markdown, "$v_i = 5\\,\\text{m/s}$");
		assert.equal(res.steps[2]?.markdown, "$v_f = 25\\,\\text{m/s}$");
		assert.equal(res.steps[3]?.markdown, "$t = 4\\,\\text{s}$");
		assert.equal(res.steps[4]?.kind, "calculation");
		assert.match(res.steps[4]!.markdown, /25\\,\\text\{m\/s\} - 5\\,\\text\{m\/s\}/);
		assert.match(res.steps[4]!.markdown, /= 5\\,\\text\{m\/s\}\^2\$$/);
	});

	it("handles variable assignments in any order and recomputes cleanly from scratch on edits", () => {
		const givensFirst = formatVoiceWork([
			"time is four seconds",
			"final velocity is 25 meters per second",
			"initial velocity is five meters per second",
			"acceleration equals final velocity minus initial velocity all over time",
		]);
		assertCleanMarkdownAndKatex(givensFirst);
		assert.equal(givensFirst.result, "$5\\,\\text{m/s}^2$");

		// Edit time from 4 seconds to 2 seconds -> recomputes from scratch
		const edited = formatVoiceWork([
			"acceleration equals final velocity minus initial velocity all over time",
			"initial velocity is five meters per second",
			"final velocity is 25 meters per second",
			"time is two seconds",
		]);
		assertCleanMarkdownAndKatex(edited);
		assert.equal(edited.result, "$10\\,\\text{m/s}^2$");
	});

	it("splits multi-sentence and compound spoken assignments in a single line", () => {
		const res = formatVoiceWork([
			"Initial velocity is 5 meters per second. Final velocity is 25 meters per second, and time is 4 seconds.",
		]);
		assertCleanMarkdownAndKatex(res);
		assert.equal(res.result, "$5\\,\\text{m/s}^2$");
		assert.ok(res.steps.some(s => s.kind === "calculation"));
	});

	it("supports spelled numbers, negatives, decimals, powers, roots, fractions, and parentheses", () => {
		const cases: [string[], string][] = [
			[["calculate two hundred thirty five plus fifteen"], "$250$"],
			[["what is negative five times three point two"], "$-16$"],
			[["calculate open paren three plus four close paren times two"], "$14$"],
			[["calculate the quantity two plus three squared"], "$25$"],
			[["what is the square root of 144"], "$12$"],
			[["calculate cube root of 27"], "$3$"],
			[["calculate 2 to the power of 5"], "$32$"],
			[["calculate two to the fourth power"], "$16$"],
			[["what is 25 percent of 80"], "$20$"],
			[["calculate one half times 10 plus three quarters times 4"], "$8$"],
			[["what is zero point five plus point five"], "$1$"],
			[["calculate 3 times 10 to the negative 2"], "$0.03$"],
		];
		for (const [lines, expected] of cases) {
			const res = formatVoiceWork(lines);
			assertCleanMarkdownAndKatex(res);
			assert.equal(res.result, expected, `Failed for: ${lines.join(" | ")}`);
			assert.equal(res.steps[0]?.kind, "calculation", `Expected calculation step for: ${lines.join(" | ")}`);
		}
	});

	it("supports Greek letters, subscripts, deltas, and trig with degrees", () => {
		const deltaRes = formatVoiceWork([
			"delta v is 20 meters per second",
			"delta t is 4 seconds",
			"acceleration equals delta v over delta t",
		]);
		assertCleanMarkdownAndKatex(deltaRes);
		assert.equal(deltaRes.result, "$5\\,\\text{m/s}^2$");
		assert.equal(deltaRes.steps[0]?.markdown, "$\\Delta v = 20\\,\\text{m/s}$");
		assert.equal(deltaRes.steps[2]?.markdown, "$a = \\frac{\\Delta v}{\\Delta t}$");

		const trigRes = formatVoiceWork([
			"theta is 30 degrees",
			"calculate sine of theta",
		]);
		assertCleanMarkdownAndKatex(trigRes);
		assert.equal(trigRes.result, "$0.5$");
		assert.equal(trigRes.steps[0]?.markdown, "$\\theta = 30^\\circ$");

		const subRes = formatVoiceWork([
			"mu is 0.3",
			"normal force is 50 newtons",
			"F sub f equals mu times normal force",
		]);
		assertCleanMarkdownAndKatex(subRes);
		assert.equal(subRes.result, "$15\\,\\text{N}$");
		assert.equal(subRes.steps[0]?.markdown, "$\\mu = 0.3$");
		assert.equal(subRes.steps[2]?.markdown, "$F_f = \\mu \\cdot F_N$");

		const piRes = formatVoiceWork([
			"radius is 2 meters",
			"calculate pi times radius squared",
		]);
		assertCleanMarkdownAndKatex(piRes);
		assert.equal(piRes.result, "$12.5664\\,\\text{m}^2$");
	});

	it("computes clear unique physics targets from givens and handles unit conversions", () => {
		const fma = formatVoiceWork([
			"mass is 500 grams",
			"acceleration is 2 meters per second squared",
		]);
		assertCleanMarkdownAndKatex(fma);
		assert.equal(fma.steps[0]?.markdown, "$m = 500\\,\\text{g}$");
		assert.equal(fma.result, "$1\\,\\text{N}$");

		const accelFromForce = formatVoiceWork([
			"force is 20 newtons",
			"mass is 4 kilograms",
		]);
		assertCleanMarkdownAndKatex(accelFromForce);
		assert.equal(accelFromForce.result, "$5\\,\\text{m/s}^2$");

		const vel = formatVoiceWork([
			"distance is 100 meters",
			"time is 10 seconds",
		]);
		assertCleanMarkdownAndKatex(vel);
		assert.equal(vel.result, "$10\\,\\text{m/s}$");
	});

	it("does not guess ambiguous physics targets unless explicitly requested", () => {
		// m and v could be momentum (mv) or kinetic energy (1/2 mv^2) -> NOT unique!
		const ambiguous = formatVoiceWork([
			"mass is 4 kilograms",
			"velocity is 5 meters per second",
		]);
		assertCleanMarkdownAndKatex(ambiguous);
		assert.equal(ambiguous.result, undefined);
		assert.equal(ambiguous.steps.length, 2);

		const ke = formatVoiceWork([
			"mass is 4 kilograms",
			"velocity is 5 meters per second",
			"find kinetic energy",
		]);
		assertCleanMarkdownAndKatex(ke);
		assert.equal(ke.result, "$50\\,\\text{J}$");

		const mom = formatVoiceWork([
			"mass is 4 kilograms",
			"velocity is 5 meters per second",
			"what is the momentum",
		]);
		assertCleanMarkdownAndKatex(mom);
		assert.equal(mom.result, "$20\\,\\text{kg}\\cdot\\text{m/s}$");
	});

	it("rearranges explicit equations for a single unknown and chains multi-step formulas", () => {
		const rearranged = formatVoiceWork([
			"force equals mass times acceleration",
			"force is 20 newtons",
			"mass is 4 kilograms",
		]);
		assertCleanMarkdownAndKatex(rearranged);
		assert.equal(rearranged.result, "$5\\,\\text{m/s}^2$");

		const chained = formatVoiceWork([
			"acceleration equals final velocity minus initial velocity all over time",
			"initial velocity is 5 meters per second",
			"final velocity is 25 meters per second",
			"time is 4 seconds",
			"mass is 10 kilograms",
			"force equals mass times acceleration",
		]);
		assertCleanMarkdownAndKatex(chained);
		assert.equal(chained.result, "$50\\,\\text{N}$");
		const calcSteps = chained.steps.filter(s => s.kind === "calculation");
		assert.equal(calcSteps.length, 2);
	});

	it("preserves raw prose, mixed reasoning, and already formatted math", () => {
		const res = formatVoiceWork([
			"First, let's list what we know.",
			"Time is running out before the bell rings.",
			"Force is a vector quantity.",
			"Because net force is constant, acceleration equals final velocity minus initial velocity all over time.",
			"We know initial velocity is 5 meters per second.",
			"$v_f = 25\\,\\text{m/s}$",
			"Using $F = m a$, we see force scales linearly.",
			"So time is 4 seconds because the stopwatch stopped at four.",
		]);
		assertCleanMarkdownAndKatex(res);
		assert.equal(res.steps[0]?.kind, "text");
		assert.equal(res.steps[0]?.markdown, "First, let's list what we know.");
		assert.equal(res.steps[1]?.kind, "text");
		assert.equal(res.steps[1]?.markdown, "Time is running out before the bell rings.");
		assert.equal(res.steps[2]?.kind, "text");
		assert.equal(res.steps[2]?.markdown, "Force is a vector quantity.");
		assert.equal(res.steps[3]?.kind, "math");
		assert.equal(res.steps[3]?.markdown, "Because net force is constant, $a = \\frac{v_f - v_i}{t}$");
		assert.equal(res.steps[4]?.markdown, "We know $v_i = 5\\,\\text{m/s}$");
		assert.equal(res.steps[5]?.markdown, "$v_f = 25\\,\\text{m/s}$");
		assert.equal(res.steps[5]?.kind, "math");
		assert.equal(res.steps[6]?.markdown, "Using $F = m a$, we see force scales linearly.");
		assert.equal(res.steps[6]?.kind, "text");
		assert.equal(res.steps[7]?.markdown, "So $t = 4\\,\\text{s}$ because the stopwatch stopped at four.");
		// Even with mixed prose and already-formatted $v_f$, the equation still computes!
		assert.equal(res.result, "$5\\,\\text{m/s}^2$");
	});

	it("handles undefined variables, missing givens, incompatible units, division by zero, and incomplete phrases without inventing", () => {
		// Undefined variable in explicit calculate
		const undef = formatVoiceWork(["calculate x plus 5"]);
		assertCleanMarkdownAndKatex(undef);
		assert.equal(undef.result, undefined);
		assert.match(undef.steps[0]?.warning ?? "", /undefined variable/i);

		// Missing givens: never invent g = 9.8 or missing time
		const missingG = formatVoiceWork(["mass is 5 kilograms", "find weight"]);
		assertCleanMarkdownAndKatex(missingG);
		assert.equal(missingG.result, undefined);
		assert.match(missingG.steps[1]?.warning ?? "", /missing values/i);

		// Incompatible units
		const badUnits = formatVoiceWork(["what is 5 meters plus 3 seconds"]);
		assertCleanMarkdownAndKatex(badUnits);
		assert.equal(badUnits.result, undefined);
		assert.match(badUnits.steps[0]?.warning ?? "", /incompatible units/i);

		const badSqrtUnits = formatVoiceWork(["calculate square root of 9 meters"]);
		assertCleanMarkdownAndKatex(badSqrtUnits);
		assert.equal(badSqrtUnits.result, undefined);
		assert.match(badSqrtUnits.steps[0]?.warning ?? "", /incompatible units/i);

		// Division by zero (direct and substituted)
		const divZero = formatVoiceWork(["calculate 10 divided by 0"]);
		assertCleanMarkdownAndKatex(divZero);
		assert.equal(divZero.result, undefined);
		assert.match(divZero.steps[0]?.warning ?? "", /division by zero/i);

		const subDivZero = formatVoiceWork([
			"acceleration equals final velocity minus initial velocity all over time",
			"initial velocity is 5 meters per second",
			"final velocity is 25 meters per second",
			"time is 0 seconds",
		]);
		assertCleanMarkdownAndKatex(subDivZero);
		assert.equal(subDivZero.result, undefined);
		assert.ok(subDivZero.steps.some(s => /division by zero/i.test(s.warning ?? "")));

		// Five independent unfinished lines, explicitly separated by the
		// learner. Pauses in a continuous utterance can instead join them.
		const incomplete = formatVoiceWork([
			"",
			"   ",
			"acceleration equals",
			"initial velocity is",
			"5 plus",
			"square root of",
			"open paren 3 plus 4",
		], { joinAcrossLines: false });
		assertCleanMarkdownAndKatex(incomplete);
		assert.equal(incomplete.result, undefined);
		assert.equal(incomplete.steps.length, 5);
		for (const step of incomplete.steps) {
			assert.equal(step.kind, "text");
			assert.match(step.warning ?? "", /incomplete/i);
		}
	});

	it("stays safely bounded on deeply nested, huge-exponent, and oversized inputs", () => {
		const deep = "(".repeat(50) + "1" + ")".repeat(50);
		const deepRes = formatVoiceWork([`calculate ${deep}`]);
		assertCleanMarkdownAndKatex(deepRes);
		assert.equal(deepRes.result, undefined);
		assert.ok(deepRes.steps[0]?.warning);

		const hugeExp = formatVoiceWork(["calculate 10 to the power of 5000"]);
		assertCleanMarkdownAndKatex(hugeExp);
		assert.equal(hugeExp.result, undefined);
		assert.match(hugeExp.steps[0]?.warning ?? "", /range/i);

		const hugeLine = formatVoiceWork(["1 + ".repeat(700) + "1"]);
		assertCleanMarkdownAndKatex(hugeLine);
		assert.equal(hugeLine.result, undefined);
		assert.ok(hugeLine.steps[0]?.warning);
	});

	it("handles fractional physics formulas, unit conversions, negative substitution, and quantity grouping", () => {
		const keSpoken = formatVoiceWork([
			"kinetic energy equals one half m v squared",
			"mass is 4 kilograms",
			"velocity is 5 meters per second",
		]);
		assertCleanMarkdownAndKatex(keSpoken);
		assert.equal(keSpoken.steps[0]?.markdown, "$K = \\frac{1}{2} m v^2$");
		assert.equal(keSpoken.result, "$50\\,\\text{J}$");

		const keCompact = formatVoiceWork([
			"K = 1/2 m v^2",
			"m = 4 kg",
			"v = 5 m/s",
		]);
		assertCleanMarkdownAndKatex(keCompact);
		assert.equal(keCompact.result, "$50\\,\\text{J}$");

		const unitConv = formatVoiceWork([
			"velocity is 36 kilometers per hour",
			"time is 10 seconds",
		]);
		assertCleanMarkdownAndKatex(unitConv);
		assert.equal(unitConv.result, "$100\\,\\text{m}$");

		const unitSums = formatVoiceWork([
			"calculate 5 kilometers plus 500 meters",
			"calculate 5 kilometers plus 3 kilometers",
		]);
		assertCleanMarkdownAndKatex(unitSums);
		assert.match(unitSums.steps[0]!.markdown, /= 5500\\,\\text\{m\}\$$/);
		assert.equal(unitSums.result, "$8\\,\\text{km}$");

		const negSub = formatVoiceWork([
			"acceleration equals final velocity minus initial velocity all over time",
			"v naught is negative 5 meters per second",
			"final velocity is 15 meters per second",
			"time is 4 seconds",
		]);
		assertCleanMarkdownAndKatex(negSub);
		assert.equal(negSub.result, "$5\\,\\text{m/s}^2$");
		assert.match(negSub.steps[4]!.markdown, /15\\,\\text\{m\/s\} - \(-5\\,\\text\{m\/s\}\)/);

		const accelUnits = formatVoiceWork([
			"First, mass is 10 kg and acceleration is 2 meters per second per second.",
		]);
		assertCleanMarkdownAndKatex(accelUnits);
		assert.equal(accelUnits.steps[0]?.markdown, "First, $m = 10\\,\\text{kg}$");
		assert.equal(accelUnits.result, "$20\\,\\text{N}$");

		const qtyCases = formatVoiceWork([
			"calculate the quantity 2 plus 3 times 4",
			"calculate square root of the quantity 3 squared plus 4 squared",
		]);
		assertCleanMarkdownAndKatex(qtyCases);
		assert.match(qtyCases.steps[0]!.markdown, /= 20\$$/);
		assert.equal(qtyCases.result, "$5$");

		const outOfOrderQuery = formatVoiceWork([
			"calculate x squared plus 3",
			"x is negative 5",
		]);
		assertCleanMarkdownAndKatex(outOfOrderQuery);
		assert.equal(outOfOrderQuery.result, "$28$");
		assert.match(outOfOrderQuery.steps[0]!.markdown, /\(-5\)\^2/);

		const extraWarnings = formatVoiceWork([
			"calculate square root of negative 9",
			"calculate 2 to the power of 3 meters",
			"a car is red",
			"a is a letter",
		]);
		assertCleanMarkdownAndKatex(extraWarnings);
		assert.equal(extraWarnings.result, undefined);
		assert.match(extraWarnings.steps[0]?.warning ?? "", /negative/i);
		assert.match(extraWarnings.steps[1]?.warning ?? "", /dimensionless/i);
		assert.equal(extraWarnings.steps[2]?.kind, "text");
		assert.equal(extraWarnings.steps[2]?.warning, undefined);
		assert.equal(extraWarnings.steps[3]?.kind, "text");
		assert.equal(extraWarnings.steps[3]?.warning, undefined);
	});
});

describe("continuous speech", () => {
	it("resolves separately capitalized Delta T, square/squared and omitted SI measurements on a motion page", () => {
		const givens = [
			"And the initial velocity is -one.",
			"The acceleration is 6 meters per 2nd square.",
			"Final velocity equals initial velocity plus acceleration times delta T.",
			"Delta T equals 0.10.",
		];
		const missing = formatVoiceWork([...givens.slice(0, 3), "Calculate final velocity."]);
		assert.match(missing.steps.at(-1)?.warning ?? "", /elapsed time \(Δt\)/);
		const work = formatVoiceWork([...givens, "Calculate final velocity.", "Initial velocity plus acceleration times delta T.",
			"Calculate initial velocity plus acceleration times delta T.", "Delta T equals 0.1."]);
		assertCleanMarkdownAndKatex(work);
		assert.equal(work.steps.some(s => s.warning), false);
		assert.equal(work.result, "$-0.4\\,\\text{m/s}$");
		assert.deepEqual(work.steps.map(s => s.assumedUnit).filter(Boolean), ["m/s", "s", "s"]);
		assert.equal(work.steps[1]?.markdown, "$a = 6\\,\\text{m/s}^2$");
		assert.equal(work.steps[3]?.markdown, "$\\Delta t = 0.1\\,\\text{s}$");
		assert.equal(work.variables.filter(v => v.id.startsWith("Delta")).length, 1);
		assert.equal(work.variables.find(v => v.id === "v_f")?.value, "-0.4\\,\\text{m/s}");
		assert.deepEqual(work.motion, { initial: -1, duration: 0.1, acceleration: 6 });
		const automatic = formatVoiceWork([givens[0]!, "Acceleration equals 6 m per 2nd square.", "Delta T is 0.1.", "Calculate final velocity."]);
		assert.equal(automatic.result, work.result);
		assert.equal(formatVoiceWork([givens[0]!, givens[1]!, "Delta T is half a second.", "Calculate final velocity."]).result, "$2\\,\\text{m/s}$");
		const explicitClock = formatVoiceWork(["Time is 1 second.", "Delta T is 0.1 seconds.", "Initial velocity is -1 m/s.", "calculate time minus delta t"]);
		assert.equal(explicitClock.result, "$0.9\\,\\text{s}$");
		const laterUnit = formatVoiceWork(["Delta T is 0.1.", "Initial velocity is -1.", givens[2]!, "Acceleration equals 6 meters per second square."]);
		assert.equal(laterUnit.result, work.result);
		assert.equal(formatVoiceWork([givens[0]!, givens[1]!, "Delta T is 0.1.", "calculate initial velocity plus acceleration times time"]).result, work.result);
	});
	it("keeps thermal ΔT, dimensional errors, and unitless algebra distinct", () => {
		for (const line of ["Change in temperature is 5 kelvin.", "Delta T is 5 kelvins.", "ΔT = 5 K", "$\\Delta T = 5\\,\\text{K}$"]) {
			const work = formatVoiceWork(["Initial velocity is 4 m/s.", line, "Calculate final velocity."]);
			assert.ok(work.variables.some(v => v.id === "Delta_T"), line);
			assert.ok(!work.variables.some(v => v.id === "Delta_t"), line);
			assert.equal(work.result, undefined);
		}
		assert.equal(formatVoiceWork(["Delta T equals 20."]).variables[0]?.id, "Delta_T");
		assert.equal(formatVoiceWork(["a=3", "t=4", "a times t"]).result, "$12$");
		const wrong = formatVoiceWork(["Initial velocity is 3 seconds", "acceleration is 2 m/s²", "delta T is 4 seconds", "calculate final velocity"]);
		assert.equal(wrong.result, undefined);
		assert.match(wrong.steps.at(-1)?.warning ?? "", /incompatible units/i);
		assert.equal(wrong.steps.some(s => s.assumedUnit), false);
	});
	it("uses magnitudes for speed requests without changing the velocity or the next substitution", () => {
		const data = ["Initial velocity is -4 m/s", "Acceleration is 3 m/s²", "Delta T equals 1 second"];
		const speed = formatVoiceWork(["Calculate final speed", ...data]);
		assertCleanMarkdownAndKatex(speed);
		assert.equal(speed.result, "$1\\,\\text{m/s}$");
		const comparison = formatVoiceWork([...data, "Calculate final velocity", "Calculate final speed", "Compare speeds", "Calculate final velocity"]);
		assertCleanMarkdownAndKatex(comparison);
		assert.match(comparison.steps.at(-2)!.markdown, /1\\,\\text\{m\/s\} < 4\\,\\text\{m\/s\}/);
		assert.equal(comparison.result, "$-1\\,\\text{m/s}$");
	});
	it("keeps sums of squares together and recognizes vector notation inside reasoning", () => {
		const work = formatVoiceWork(["And then, 3 times two.", "It has an acceleration of -one, I have +3 J hat.",
			"Then we get 2 I hat +6 J hat.", "So I need to take the square root of one squared +3 squared, which is close to three."]);
		assertCleanMarkdownAndKatex(work);
		assert.match(work.steps[0]!.markdown, /3 \\cdot 2 = 6/);
		assert.match(work.steps[1]!.markdown, /-1\\,\\hat\{\\imath\} \+ 3\\,\\hat\{\\jmath\}/);
		assert.match(work.steps[2]!.markdown, /2\\,\\hat\{\\imath\} \+ 6\\,\\hat\{\\jmath\}/);
		assert.match(work.steps[3]!.markdown, /\\sqrt\{1\^2 \+ 3\^2\} = 3\.1623\$, which is close to three\./);
		assert.equal(formatVoiceWork(["Calculate square root of 3 squared plus 4 squared"]).result, "$5$");
		assert.equal(formatVoiceWork(["Calculate square root of 4 plus 5"]).result, "$7$");
		assert.equal(formatVoiceWork(["sqrt(3^2) + 4^2"]).result, "$19$");
		assert.equal(formatVoiceWork(["In question 2, I have a different idea."]).steps[0]!.kind, "text");
		const axes = formatVoiceWork(["The force acts in the Why direction.", "A fictionless puck travels in the wide direction.", "I wonder why direction matters."]);
		assert.deepEqual(axes.steps.map(s => s.markdown), ["The force acts in the y direction.", "A frictionless puck travels in the y direction.", "I wonder why direction matters."]);
	});
	it("reads shared velocity units, rest and speech recognition spelling", () => {
		for (const phrase of [
			"The car goes from 5 to 25 meters per 2nd in 4 seconds.",
			"The car starts from rest and reaches twenty meters per second in four seconds.",
			"Velocity changes from 18 km/h to 90 km/h over 4 seconds.",
		]) {
			const work = formatVoiceWork([phrase]);
			assertCleanMarkdownAndKatex(work);
			assert.equal(work.result, "$5\\,\\text{m/s}^2$", phrase);
		}
		assert.equal(formatVoiceWork(["The car goes from 5 to 25 in 4 seconds."]).result, undefined);
		assert.equal(formatVoiceWork(["The car goes from 5 seconds to 25 meters in 4 seconds."]).result, undefined);
		assert.equal(formatVoiceWork(["F equals MA."]).steps[0]?.markdown, "$F = m a$");
		assert.equal(formatVoiceWork(["a equals V F minus V I all over t."]).steps[0]?.markdown, "$a = \\frac{v_f - v_i}{t}$");
	});
	it("links expressions across a pause, keeps unrelated reasoning and preserves long drafts", () => {
		assert.equal(formatVoiceWork(["Calculate 12 divided by.", "Four."]).result, "$3$");
		assert.equal(formatVoiceWork(["Acceleration equals.", "Final velocity minus initial velocity all over time."]).steps[0]?.markdown, "$a = \\frac{v_f - v_i}{t}$");
		assert.equal(formatVoiceWork(["Acceleration equals.", "I need a minute."]).steps[1]?.markdown, "I need a minute.");
		assert.equal(formatVoiceWork([...Array<string>(500).fill("Thinking."), "Last sentence."]).steps.at(-1)?.markdown, "Last sentence.");
	});

	it("reassembles a position formula before evaluating, including punctuation inside a single final", () => {
		const start = "Y equals 20 plus 25 times sine of 37.";
		const middle = "Times time, plus one half times 9.8.";
		const end = "Times squared.";
		for (const segments of [[start, middle, end], [start, middle + " " + end], [start + " " + middle, end], [[start, middle, end].join(" ")]]) {
			const work = formatVoiceWork(segments);
			assertCleanMarkdownAndKatex(work);
			assert.deepEqual(work.steps, [{ kind:"math", line:0, markdown:"$Y = 20 + 25 \\cdot \\sin(37) \\cdot t + \\frac{1}{2} \\cdot 9.8 \\cdot t^2$" }]);
			assert.equal(work.result, undefined);
			assert.deepEqual(work.variables, []);
		}
		const grouped = formatVoiceWork(["Square root of open bracket 3 squared.", "Plus 4 squared.", "Close bracket."]);
		assert.equal(grouped.steps[0]?.markdown, "$\\sqrt{3^2 + 4^2} = 5$");
		const separate = formatVoiceWork(["5 times 32.", "Plus I know the signs are different.", "Time is 3 seconds."]);
		assert.equal(separate.steps[0]?.markdown, "$5 \\cdot 32 = 160$");
		assert.equal(separate.steps[1]?.kind, "text");
		assert.equal(separate.steps[2]?.line, 2);
		assert.equal(formatVoiceWork(["5 times 32.", "Plus 10."], {joinAcrossLines:false}).steps.length, 2);
	});
});

describe("notebook math", () => {
	it("tolerates an acoustic endpoint between any two words in a puck calculation", () => {
		for (const sentence of [
			"0.50 times 6.0 plus 0.30 times 0 equals 3.0 cosine 30 degrees plus 0.30 times final velocity of B",
			"Initial velocity of A, equals 0.5 times 6 I hat + 0 J hat",
			"Final velocity of A equals 3 times cosine 30 degrees, I have +3 times sine 30 degrees J-hap",
			"Square root of open parentheses, open parentheses, 3 times cosine of 30 degrees close parentheses, squared, plus open parentheses, 3 times sine of 30 degrees squared, close parentheses",
			"Arch tangent of 5 divided by one.3397",
		]) {
			const expected = formatVoiceWork([sentence + "."]);
			assertCleanMarkdownAndKatex(expected);
			assert.equal(expected.steps.length, 1);
			assert.equal(expected.steps[0]!.kind, "calculation");
			const words = sentence.split(" ");
			for (let i = 1; i < words.length; ++i) {
				const fragments = [words.slice(0, i).join(" ") + ".", words.slice(i).join(" ") + "."];
				assert.deepEqual(formatVoiceWork(fragments), expected, fragments.join(" / "));
			}
		}
	});

	it("replays Mac dictation with a dropped close, multiple homophones and a split vector", () => {
		const root = formatVoiceWork(["Square root of open parentheses open parentheses 3 times cosine of 30 degrees.",
			"squared plus open parentheses 3 times sine of 30 degrees squared close parentheses."]);
		assert.equal(root.result, "$3$");
		assertCleanMarkdownAndKatex(root);
		const vector = formatVoiceWork(["Final velocity equals 1.3397", "I had +5 J hat."]);
		assert.equal(vector.steps.length, 1);
		assert.equal(vector.variables[0]?.value, "1.3397\\,\\hat{\\imath} + 5\\,\\hat{\\jmath}");
		assertCleanMarkdownAndKatex(vector);
		for (const words of ["Our tangent of 5 divided by 1.3397.", "R 10 of 5÷1.3397.", "In verse tangent of 5/1.3397."]) {
			assert.equal(formatVoiceWork([words]).result, "$75.0005^\\circ$");
		}
		for (const text of ["Our tangent of interest is shown.", "I have two pens.", "R 10 is the next example."]) {
			assert.equal(formatVoiceWork([text]).steps[0]!.markdown, text);
		}
	});

	it("solves a single unknown on either side while preserving the original factors", () => {
		for (const text of ["2 * x + 1 = 11", "5 + 6 = 2 * x + 1"]) {
			assert.equal(formatVoiceWork([text]).result, "$5$");
		}
		for (const text of ["x * 0 + 3 = 7", "3 * x + 1 = 7 * y", "sqrt(x) = -1", "2 * x + 1 m = 3 s"]) {
			assert.equal(formatVoiceWork([text]).result, undefined);
		}
	});

	it("keeps the vector's signed components at full precision for later lines", () => {
		const vector = "Final velocity of B equals 3 cosine 30 degrees I hat minus 3 sine 30 degrees J hat.";
		const work = formatVoiceWork([vector, "Calculate final velocity of B y.", "sqrt(v_f_B_x^2 + v_f_B_y^2)"]);
		assertCleanMarkdownAndKatex(work);
		assert.equal(work.variables.length, 1);
		assert.match(work.steps[1]!.markdown, /-1\.5/);
		assert.equal(work.result, "$3$");
	});
	it("evaluates natural arithmetic without 'calculate' on a single non-duplicated line", () => {
		const cases: Array<[string, string, string]> = [
			["5 times 32", "$5 \\cdot 32 = 160$", "$160$"],
			["5 x 32", "$5 \\cdot 32 = 160$", "$160$"],
			["5 X 32", "$5 \\cdot 32 = 160$", "$160$"],
			["5×32", "$5 \\cdot 32 = 160$", "$160$"],
			["5x32", "$5 \\cdot 32 = 160$", "$160$"],
			["5 x 3 x 2", "$5 \\cdot 3 \\cdot 2 = 30$", "$30$"],
			["5 x (3 + 4)", "$5 \\cdot (3 + 4) = 35$", "$35$"],
			["2.5 x 4.2", "$2.5 \\cdot 4.2 = 10.5$", "$10.5$"],
			["0.1 + 0.2", "$0.1 + 0.2 = 0.3$", "$0.3$"],
			[".5 + .25", "$0.5 + 0.25 = 0.75$", "$0.75$"],
			["three point five times two", "$3.5 \\cdot 2 = 7$", "$7$"],
			["half of 50", "$\\frac{1}{2} \\cdot 50 = 25$", "$25$"],
			["5 meters x 3", "$5\\,\\text{m} \\cdot 3 = 15\\,\\text{m}$", "$15\\,\\text{m}$"],
		];
		for (const [phrase, expectedStep, expectedResult] of cases) {
			const res = formatVoiceWork([phrase]);
			assertCleanMarkdownAndKatex(res);
			assert.equal(res.steps.length, 1, `Expected single step for: ${phrase}`);
			assert.equal(res.steps[0]?.kind, "calculation", `Expected calculation kind for: ${phrase}`);
			assert.equal(res.steps[0]?.markdown, expectedStep, `Unexpected markdown for: ${phrase}`);
			assert.equal(res.steps[0]?.line, 0, `Expected line 0 for: ${phrase}`);
			assert.equal(res.result, expectedResult, `Unexpected result for: ${phrase}`);
			assert.deepEqual(res.variables, [], `Expected no variables for arithmetic-only phrase: ${phrase}`);
		}

		// Preserve algebraic variable x when not in numeric multiplication context
		const alg = formatVoiceWork(["2 x + 3", "2 x (y + 1)"]);
		assertCleanMarkdownAndKatex(alg);
		assert.equal(alg.steps[0]?.kind, "math");
		assert.equal(alg.steps[0]?.markdown, "$2 x + 3$");
		assert.equal(alg.steps[1]?.kind, "math");
		assert.equal(alg.steps[1]?.markdown, "$2 x (y + 1)$");
		assert.equal(alg.result, undefined);
	});

	it("supports spoken and typed numbered variables across assignments, expressions, units, and recalculation", () => {
		const res = formatVoiceWork([
			"distance of 1 equals 12 meters",
			"distance two is 8 meters",
			"time of two equals 4 seconds",
			"distance sub 1 plus d2",
			"d1 over time 2",
		]);
		assertCleanMarkdownAndKatex(res);
		assert.equal(res.steps[0]?.markdown, "$d_1 = 12\\,\\text{m}$");
		assert.equal(res.steps[1]?.markdown, "$d_2 = 8\\,\\text{m}$");
		assert.equal(res.steps[2]?.markdown, "$t_2 = 4\\,\\text{s}$");
		assert.equal(res.steps[3]?.kind, "calculation");
		assert.equal(res.steps[3]?.markdown, "$d_1 + d_2 = 12\\,\\text{m} + 8\\,\\text{m} = 20\\,\\text{m}$");
		assert.equal(res.steps[4]?.kind, "calculation");
		assert.equal(res.steps[4]?.markdown, "$\\frac{d_1}{t_2} = \\frac{12\\,\\text{m}}{4\\,\\text{s}} = 3\\,\\text{m/s}$");
		assert.equal(res.result, "$3\\,\\text{m/s}$");
		assert.deepEqual(res.variables, [
			{ id: "d_1", label: "d_1", value: "12\\,\\text{m}", line: 0 },
			{ id: "d_2", label: "d_2", value: "8\\,\\text{m}", line: 1 },
			{ id: "t_2", label: "t_2", value: "4\\,\\text{s}", line: 2 },
		]);

		// All spoken/typed forms for the same numbered variable resolve to the same symbol (d_1 / t_2)
		const crossForms = formatVoiceWork([
			"distance one is 10 meters",
			"time of two is 2 seconds",
			"distance of 1 divided by t_2",
			"d_1 times 3",
			"d sub 1 plus 5 meters",
		]);
		assertCleanMarkdownAndKatex(crossForms);
		assert.equal(crossForms.steps[2]?.markdown, "$d_1 \\div t_2 = 10\\,\\text{m} \\div 2\\,\\text{s} = 5\\,\\text{m/s}$");
		assert.equal(crossForms.steps[3]?.markdown, "$d_1 \\cdot 3 = 10\\,\\text{m} \\cdot 3 = 30\\,\\text{m}$");
		assert.equal(crossForms.steps[4]?.markdown, "$d_1 + 5\\,\\text{m} = 10\\,\\text{m} + 5\\,\\text{m} = 15\\,\\text{m}$");
		assert.equal(crossForms.result, "$15\\,\\text{m}$");

		// Expected unit dimension still resolves "m" as meters on d_1 even when mass m is in scope
		const unitDisambig = formatVoiceWork([
			"m = 5 kg",
			"d1 = 12 m",
			"t1 = 3 s",
			"v1 = d1 / t1",
		]);
		assertCleanMarkdownAndKatex(unitDisambig);
		assert.equal(unitDisambig.steps[1]?.markdown, "$d_1 = 12\\,\\text{m}$");
		assert.equal(unitDisambig.result, "$4\\,\\text{m/s}$");
		assert.deepEqual(unitDisambig.variables, [
			{ id: "m", label: "m", value: "5\\,\\text{kg}", line: 0 },
			{ id: "d_1", label: "d_1", value: "12\\,\\text{m}", line: 1 },
			{ id: "t_1", label: "t_1", value: "3\\,\\text{s}", line: 2 },
			{ id: "v_1", label: "v_1", value: "4\\,\\text{m/s}", line: 3 },
		]);

		// Do not turn measurement phrases like "distance of 12 meters" into variable subscripts
		const proseMeasurements = formatVoiceWork([
			"distance of 12 meters",
			"force 20 newtons",
		]);
		assertCleanMarkdownAndKatex(proseMeasurements);
		assert.equal(proseMeasurements.steps[0]?.kind, "text");
		assert.equal(proseMeasurements.steps[1]?.kind, "text");
		assert.deepEqual(proseMeasurements.variables, []);
	});

	it("binds and chains last-result references without interpreting ordinary prose", () => {
		const res = formatVoiceWork([
			"5 times 32",
			"distance of 1 equals this",
			"that times two",
			"distance of 2 equals that result",
			"the previous result plus 10",
			"d3 = the previous result",
			"d1 + d2 + d3",
		]);
		assertCleanMarkdownAndKatex(res);
		assert.equal(res.steps[0]?.markdown, "$5 \\cdot 32 = 160$");
		assert.equal(res.steps[1]?.markdown, "$d_1 = 160$");
		assert.equal(res.steps[2]?.markdown, "$160 \\cdot 2 = 320$");
		assert.equal(res.steps[3]?.markdown, "$d_2 = 320$");
		assert.equal(res.steps[4]?.markdown, "$320 + 10 = 330$");
		assert.equal(res.steps[5]?.markdown, "$d_3 = 330$");
		assert.equal(res.steps[6]?.markdown, "$d_1 + d_2 + d_3 = 160 + 320 + 330 = 810$");
		assert.equal(res.result, "$810$");
		assert.deepEqual(res.variables, [
			{ id: "d_1", label: "d_1", value: "160", line: 1 },
			{ id: "d_2", label: "d_2", value: "320", line: 3 },
			{ id: "d_3", label: "d_3", value: "330", line: 5 },
		]);

		// Preserves units and negative values across result references
		const withUnitsAndNeg = formatVoiceWork([
			"5 meters times 4",
			"distance of 1 equals this",
			"that divided by 2 seconds",
			"5 minus 12",
			"that squared",
		]);
		assertCleanMarkdownAndKatex(withUnitsAndNeg);
		assert.equal(withUnitsAndNeg.steps[1]?.markdown, "$d_1 = 20\\,\\text{m}$");
		assert.equal(withUnitsAndNeg.steps[2]?.markdown, "$20\\,\\text{m} \\div 2\\,\\text{s} = 10\\,\\text{m/s}$");
		assert.equal(withUnitsAndNeg.steps[4]?.markdown, "$(-7)^2 = 49$");
		assert.equal(withUnitsAndNeg.result, "$49$");

		// Ordinary prose containing "this" / "that" stays verbatim text even after calculations
		const proseAfterCalc = formatVoiceWork([
			"5 times 32",
			"time is 4 seconds",
			"This is a clear result.",
			"That makes sense.",
			"This time.",
			"That distance.",
			"What is that?",
			"This.",
			"That.",
			"that x 2",
		]);
		assertCleanMarkdownAndKatex(proseAfterCalc);
		for (let idx = 2; idx <= 8; idx++) {
			assert.equal(proseAfterCalc.steps[idx]?.kind, "text", `Expected prose at step ${idx}: ${proseAfterCalc.steps[idx]?.markdown}`);
			assert.equal(proseAfterCalc.steps[idx]?.warning, undefined, `Unexpected warning at step ${idx}`);
		}
		assert.equal(proseAfterCalc.steps[9]?.kind, "calculation");
		assert.equal(proseAfterCalc.steps[9]?.markdown, "$160 \\cdot 2 = 320$");
		assert.equal(proseAfterCalc.result, "$320$");

		// Explicit previous-result phrase with no prior result warns without inventing
		const noPrev = formatVoiceWork([
			"distance of 1 equals the previous result",
			"Force is that.",
			"Distance of one equals this.",
		]);
		assertCleanMarkdownAndKatex(noPrev);
		assert.match(noPrev.steps[0]?.warning ?? "", /no previous result/i);
		assert.equal(noPrev.steps[1]?.kind, "text");
		assert.equal(noPrev.steps[1]?.warning, undefined);
		assert.match(noPrev.steps[2]?.warning ?? "", /no previous result/i);
		assert.deepEqual(noPrev.variables, []);
		assert.equal(noPrev.result, undefined);
	});

	it("preserves prior lines on redefinition and uses latest values for later lines without stale results", () => {
		const seq = formatVoiceWork([
			"distance of 1 equals 10 meters",
			"time of 1 equals 2 seconds",
			"v1 = d1 / t1",
			"d1 * 2",
			"distance of 1 equals 20 meters",
			"v2 = d1 / t1",
			"d1 * 2",
		]);
		assertCleanMarkdownAndKatex(seq);
		// Prior v1 calculation (5 m/s) and prior d1 * 2 (20 m) are preserved
		assert.ok(seq.steps.some(s => s.kind === "calculation" && s.markdown.endsWith("= 5\\,\\text{m/s}$")));
		assert.ok(seq.steps.some(s => s.kind === "calculation" && s.markdown === "$d_1 \\cdot 2 = 10\\,\\text{m} \\cdot 2 = 20\\,\\text{m}$" && s.line === 3));
		// Later v2 calculation (10 m/s) and later d1 * 2 (40 m) use redefined d1 = 20 m
		assert.ok(seq.steps.some(s => s.kind === "calculation" && s.markdown.endsWith("= 10\\,\\text{m/s}$")));
		assert.ok(seq.steps.some(s => s.kind === "calculation" && s.markdown === "$d_1 \\cdot 2 = 20\\,\\text{m} \\cdot 2 = 40\\,\\text{m}$" && s.line === 6));
		assert.equal(seq.result, "$40\\,\\text{m}$");
		// variables are deduped to latest d_1 definition at line 4
		assert.deepEqual(seq.variables, [
			{ id: "d_1", label: "d_1", value: "20\\,\\text{m}", line: 4 },
			{ id: "t_1", label: "t_1", value: "2\\,\\text{s}", line: 1 },
			{ id: "v_1", label: "v_1", value: "5\\,\\text{m/s}", line: 2 },
			{ id: "v_2", label: "v_2", value: "10\\,\\text{m/s}", line: 5 },
		]);

		// Re-assigning the same symbolic variable and self-referencing redefinition
		const reassignSame = formatVoiceWork([
			"x = 5",
			"what is x",
			"x = x + 3",
			"what is x",
		]);
		assertCleanMarkdownAndKatex(reassignSame);
		assert.equal(reassignSame.steps[1]?.markdown, "$x = 5$");
		assert.equal(reassignSame.steps[1]?.line, 1);
		assert.equal(reassignSame.steps[4]?.markdown, "$x = 8$");
		assert.equal(reassignSame.steps[4]?.line, 3);
		assert.equal(reassignSame.result, "$8$");
		assert.deepEqual(reassignSame.variables, [
			{ id: "x", label: "x", value: "8", line: 2 },
		]);

		// Physics target queries invalidate stale derived values when an input is redefined
		const physicsRedef = formatVoiceWork([
			"mass is 4 kilograms",
			"velocity is 5 meters per second",
			"find kinetic energy",
			"velocity is 10 meters per second",
			"find kinetic energy",
		]);
		assertCleanMarkdownAndKatex(physicsRedef);
		assert.match(physicsRedef.steps[2]?.markdown ?? "", /= 50\\,\\text\{J\}\$$/);
		assert.equal(physicsRedef.steps[2]?.line, 2);
		assert.match(physicsRedef.steps[4]?.markdown ?? "", /= 200\\,\\text\{J\}\$$/);
		assert.equal(physicsRedef.steps[4]?.line, 4);
		assert.equal(physicsRedef.result, "$200\\,\\text{J}$");
		// Only explicit assignments m and v are in variables (not query-derived K)
		assert.deepEqual(physicsRedef.variables, [
			{ id: "m", label: "m", value: "4\\,\\text{kg}", line: 0 },
			{ id: "v", label: "v", value: "10\\,\\text{m/s}", line: 3 },
		]);
	});

	it("tracks exact zero-based original source line indices across blank lines, pause-joins, and derived steps", () => {
		const res = formatVoiceWork([
			"",
			"Thinking out loud.",
			"distance of 1 equals.",
			"12 meters.",
			"",
			"time of 1 is 3 seconds",
			"d1 / t1",
		]);
		assertCleanMarkdownAndKatex(res);
		assert.equal(res.steps[0]?.markdown, "Thinking out loud.");
		assert.equal(res.steps[0]?.line, 1);
		assert.equal(res.steps[1]?.markdown, "$d_1 = 12\\,\\text{m}$");
		assert.equal(res.steps[1]?.line, 2);
		assert.equal(res.steps[2]?.markdown, "$t_1 = 3\\,\\text{s}$");
		assert.equal(res.steps[2]?.line, 5);
		assert.equal(res.steps[3]?.markdown, "$\\frac{d_1}{t_1} = \\frac{12\\,\\text{m}}{3\\,\\text{s}} = 4\\,\\text{m/s}$");
		assert.equal(res.steps[3]?.line, 6);
		assert.deepEqual(res.variables, [
			{ id: "d_1", label: "d_1", value: "12\\,\\text{m}", line: 2 },
			{ id: "t_1", label: "t_1", value: "3\\,\\text{s}", line: 5 },
		]);

		// Inferred physics targets and unresolved/failed assignments never invent variable entries
		const noInvented = formatVoiceWork([
			"mass is 500 grams",
			"acceleration is 2 meters per second squared",
		]);
		assertCleanMarkdownAndKatex(noInvented);
		assert.equal(noInvented.result, "$1\\,\\text{N}$");
		assert.equal(noInvented.steps[0]?.line, 0);
		assert.equal(noInvented.steps[1]?.line, 1);
		assert.equal(noInvented.steps[2]?.line, undefined);
		assert.deepEqual(noInvented.variables, [
			{ id: "m", label: "m", value: "500\\,\\text{g}", line: 0 },
			{ id: "a", label: "a", value: "2\\,\\text{m/s}^2", line: 1 },
		]);
	});
});

it("keeps the measured duration in the notebook, displayed substitution and graph",()=>{
	const work = formatVoiceWork(["Initial velocity is -2.52 meters per second.",
		"Final velocity is -0.9 meters per second.","Time is 0.001234 seconds."]);
	assertCleanMarkdownAndKatex(work);
	assert.equal(work.variables.find(v=>v.id==="t")?.value,"0.001234\\,\\text{s}");
	assert.match(work.steps.at(-1)!.markdown, /0\.001234.*1312\.8039/);
	assert.ok(work.motion && !("warning" in work.motion));
	assert.equal(work.motion.duration,0.001234);
	assert.ok(Math.abs(work.motion.acceleration - 1.62/0.001234) < 1e-9);
});
