import { describe, it } from "node:test";
import assert from "node:assert/strict";
import katex from "katex";
import { formatVoiceWork, type VoiceWorkResult } from "../src/core/voice-math.ts";
import { parseExpression } from "../src/core/voice-math/parser.ts";

function assertCleanMarkdownAndKatex(res: VoiceWorkResult): void {
	const strings = res.steps.map(s => s.markdown);
	if (res.result !== undefined) strings.push(res.result);
	for (const v of res.variables) {
		assert.doesNotThrow(
			() => katex.renderToString(v.label, { displayMode: false, throwOnError: true }),
			`Invalid KaTeX in variable label: ${v.label}`,
		);
		assert.doesNotThrow(
			() => katex.renderToString(v.value, { displayMode: false, throwOnError: true }),
			`Invalid KaTeX in variable value: ${v.value}`,
		);
	}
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

describe("inverse trigonometric functions", () => {
	it("formats exact physics screenshot dictations as one KaTeX arctan of the entire fraction in degrees", () => {
		const exactInputs = [
			"Arc 10 of 5÷1.3397.",
			"Arch tangent of 5 divided by one.3397.",
		];
		for (const input of exactInputs) {
			const res = formatVoiceWork([input]);
			assertCleanMarkdownAndKatex(res);
			assert.equal(res.steps.length, 1, `Expected single step for: ${input}`);
			assert.equal(res.steps[0]?.kind, "calculation", `Expected calculation for: ${input}`);
			assert.equal(res.steps[0]?.warning, undefined, `Unexpected warning for: ${input}`);
			assert.equal(
				res.steps[0]?.markdown,
				"$\\arctan\\left(\\frac{5}{1.3397}\\right) = 75.0005^\\circ$",
				`Unexpected markdown for: ${input}`,
			);
			assert.equal(res.result, "$75.0005^\\circ$", `Unexpected result for: ${input}`);
		}
	});

	it("supports spoken inverse tangent, sine, and cosine variants", () => {
		const cases: [string, string, string][] = [
			["arctan of 5 divided by 1.3397", "$\\arctan\\left(\\frac{5}{1.3397}\\right) = 75.0005^\\circ$", "$75.0005^\\circ$"],
			["arc tangent of 5 over 1.3397", "$\\arctan\\left(\\frac{5}{1.3397}\\right) = 75.0005^\\circ$", "$75.0005^\\circ$"],
			["inverse tangent of 5 / 1.3397", "$\\arctan\\left(\\frac{5}{1.3397}\\right) = 75.0005^\\circ$", "$75.0005^\\circ$"],
			["what is the inverse tangent of 1", "$\\arctan(1) = 45^\\circ$", "$45^\\circ$"],
			["tangent inverse of 1", "$\\arctan(1) = 45^\\circ$", "$45^\\circ$"],
			["arc ten of 5 divided by 1.3397", "$\\arctan\\left(\\frac{5}{1.3397}\\right) = 75.0005^\\circ$", "$75.0005^\\circ$"],
			["arch tan of 1", "$\\arctan(1) = 45^\\circ$", "$45^\\circ$"],
			["tangent to the negative one of 1", "$\\arctan(1) = 45^\\circ$", "$45^\\circ$"],
			["arcsin of 0.5", "$\\arcsin(0.5) = 30^\\circ$", "$30^\\circ$"],
			["arc sine of 1 over 2", "$\\arcsin\\left(\\frac{1}{2}\\right) = 30^\\circ$", "$30^\\circ$"],
			["arc sign of 0.5", "$\\arcsin(0.5) = 30^\\circ$", "$30^\\circ$"],
			["inverse sine of 0.5", "$\\arcsin(0.5) = 30^\\circ$", "$30^\\circ$"],
			["sine inverse of 0.5", "$\\arcsin(0.5) = 30^\\circ$", "$30^\\circ$"],
			["sine to the negative one of 0.5", "$\\arcsin(0.5) = 30^\\circ$", "$30^\\circ$"],
			["arccos of 0.5", "$\\arccos(0.5) = 60^\\circ$", "$60^\\circ$"],
			["arc cosine of 1 divided by 2", "$\\arccos\\left(\\frac{1}{2}\\right) = 60^\\circ$", "$60^\\circ$"],
			["arc cosign of 0.5", "$\\arccos(0.5) = 60^\\circ$", "$60^\\circ$"],
			["arc co sign of 0.5", "$\\arccos(0.5) = 60^\\circ$", "$60^\\circ$"],
			["inverse cosine of 0.5", "$\\arccos(0.5) = 60^\\circ$", "$60^\\circ$"],
			["cosine inverse of 0.5", "$\\arccos(0.5) = 60^\\circ$", "$60^\\circ$"],
			["cosine to the negative 1 of 0.5", "$\\arccos(0.5) = 60^\\circ$", "$60^\\circ$"],
			["arcsin of square root of 3 over 2", "$\\arcsin\\left(\\frac{\\sqrt{3}}{2}\\right) = 60^\\circ$", "$60^\\circ$"],
			["arctan of 1 over square root of 3", "$\\arctan\\left(\\frac{1}{\\sqrt{3}}\\right) = 30^\\circ$", "$30^\\circ$"],
			["arctan of negative 5 divided by 1.3397", "$\\arctan\\left(\\frac{-5}{1.3397}\\right) = -75.0005^\\circ$", "$-75.0005^\\circ$"],
			["arctan of the quantity 3 plus 2 divided by 1.3397", "$\\arctan\\left(\\frac{3 + 2}{1.3397}\\right) = 75.0005^\\circ$", "$75.0005^\\circ$"],
		];
		for (const [input, expectedMd, expectedRes] of cases) {
			const res = formatVoiceWork([input]);
			assertCleanMarkdownAndKatex(res);
			assert.equal(res.steps.length, 1, `Expected 1 step for: ${input}`);
			assert.equal(res.steps[0]?.kind, "calculation", `Expected calculation for: ${input}`);
			assert.equal(res.steps[0]?.markdown, expectedMd, `Markdown mismatch for: ${input}`);
			assert.equal(res.result, expectedRes, `Result mismatch for: ${input}`);
		}
	});

	it("supports typed atan/asin/acos, arctan/arcsin/arccos, and ^-1 / ⁻¹ forms", () => {
		const cases: [string, string, string][] = [
			["atan(5/1.3397)", "$\\arctan\\left(\\frac{5}{1.3397}\\right) = 75.0005^\\circ$", "$75.0005^\\circ$"],
			["arctan(5/1.3397)", "$\\arctan\\left(\\frac{5}{1.3397}\\right) = 75.0005^\\circ$", "$75.0005^\\circ$"],
			["tan^-1(5/1.3397)", "$\\arctan\\left(\\frac{5}{1.3397}\\right) = 75.0005^\\circ$", "$75.0005^\\circ$"],
			["tan^(-1)(5/1.3397)", "$\\arctan\\left(\\frac{5}{1.3397}\\right) = 75.0005^\\circ$", "$75.0005^\\circ$"],
			["tan⁻¹(5/1.3397)", "$\\arctan\\left(\\frac{5}{1.3397}\\right) = 75.0005^\\circ$", "$75.0005^\\circ$"],
			["arc-tan(1)", "$\\arctan(1) = 45^\\circ$", "$45^\\circ$"],
			["asin(0.5)", "$\\arcsin(0.5) = 30^\\circ$", "$30^\\circ$"],
			["arcsin(-0.5)", "$\\arcsin(-0.5) = -30^\\circ$", "$-30^\\circ$"],
			["sin^-1(1)", "$\\arcsin(1) = 90^\\circ$", "$90^\\circ$"],
			["sin⁻¹(-1)", "$\\arcsin(-1) = -90^\\circ$", "$-90^\\circ$"],
			["acos(0.5)", "$\\arccos(0.5) = 60^\\circ$", "$60^\\circ$"],
			["arccos(-1)", "$\\arccos(-1) = 180^\\circ$", "$180^\\circ$"],
			["cos^-1(0)", "$\\arccos(0) = 90^\\circ$", "$90^\\circ$"],
			["cos^(-1)(-0.5)", "$\\arccos(-0.5) = 120^\\circ$", "$120^\\circ$"],
			["cos⁻¹(1)", "$\\arccos(1) = 0^\\circ$", "$0^\\circ$"],
		];
		for (const [input, expectedMd, expectedRes] of cases) {
			const res = formatVoiceWork([input]);
			assertCleanMarkdownAndKatex(res);
			assert.equal(res.steps.length, 1, `Expected 1 step for: ${input}`);
			assert.equal(res.steps[0]?.kind, "calculation", `Expected calculation for: ${input}`);
			assert.equal(res.steps[0]?.markdown, expectedMd, `Markdown mismatch for: ${input}`);
			assert.equal(res.result, expectedRes, `Result mismatch for: ${input}`);
		}
	});

	it("returns angles in radians when explicitly requested while preserving inches", () => {
		const radCases: [string, string, string][] = [
			["atan(1) in radians", "$\\arctan(1) = 0.7854\\,\\text{rad}$", "$0.7854\\,\\text{rad}$"],
			["arctan of 5 divided by 1.3397 in radians", "$\\arctan\\left(\\frac{5}{1.3397}\\right) = 1.309\\,\\text{rad}$", "$1.309\\,\\text{rad}$"],
			["arcsin(1) in rad", "$\\arcsin(1) = 1.5708\\,\\text{rad}$", "$1.5708\\,\\text{rad}$"],
			["arccos(-1) in radians", "$\\arccos(-1) = 3.1416\\,\\text{rad}$", "$3.1416\\,\\text{rad}$"],
			["arctan(1) in degrees", "$\\arctan(1) = 45^\\circ$", "$45^\\circ$"],
		];
		for (const [input, expectedMd, expectedRes] of radCases) {
			const res = formatVoiceWork([input]);
			assertCleanMarkdownAndKatex(res);
			assert.equal(res.steps[0]?.kind, "calculation", `Expected calculation for: ${input}`);
			assert.equal(res.steps[0]?.markdown, expectedMd, `Markdown mismatch for: ${input}`);
			assert.equal(res.result, expectedRes, `Result mismatch for: ${input}`);
		}

		const radChained = formatVoiceWork([
			"theta = atan(1) in radians",
			"sin(theta)",
		]);
		assertCleanMarkdownAndKatex(radChained);
		assert.equal(radChained.steps[0]?.markdown, "$\\theta = \\arctan(1) = 0.7854\\,\\text{rad}$");
		assert.equal(radChained.result, "$0.7071$");

		// Ensure "in" still parses as inches in ordinary measurements
		const inches = formatVoiceWork(["10 in + 5 in"]);
		assertCleanMarkdownAndKatex(inches);
		assert.equal(inches.result, "$15\\,\\text{in}$");
	});

	it("preserves typed parentheses scope, reciprocals, and compound expressions", () => {
		const outsideDiv = formatVoiceWork(["atan(5)/1.3397"]);
		assertCleanMarkdownAndKatex(outsideDiv);
		assert.equal(outsideDiv.steps[0]?.markdown, "$\\frac{\\arctan(5)}{1.3397} = 58.7371^\\circ$");
		assert.equal(outsideDiv.result, "$58.7371^\\circ$");

		const outsidePowDiv = formatVoiceWork(["tan^-1(5)/2"]);
		assertCleanMarkdownAndKatex(outsidePowDiv);
		assert.equal(outsidePowDiv.steps[0]?.markdown, "$\\frac{\\arctan(5)}{2} = 39.345^\\circ$");

		// Reciprocal tan(45°)^-1 must NOT be rewritten as arctan
		const reciprocal = formatVoiceWork(["tan(45 degrees)^-1"]);
		assertCleanMarkdownAndKatex(reciprocal);
		assert.equal(reciprocal.steps[0]?.markdown, "$(\\tan(45^\\circ))^{-1} = 1$");
		assert.equal(reciprocal.result, "$1$");

		// Additive terms outside unparenthesized inverse trig stay outside
		const supplement = formatVoiceWork(["180 degrees - arctan of 5 divided by 1.3397"]);
		assertCleanMarkdownAndKatex(supplement);
		assert.equal(supplement.steps[0]?.markdown, "$180^\\circ - \\arctan\\left(\\frac{5}{1.3397}\\right) = 104.9995^\\circ$");
		assert.equal(supplement.result, "$104.9995^\\circ$");

		const added = formatVoiceWork(["arctan of 5 / 1.3397 + 180 degrees"]);
		assertCleanMarkdownAndKatex(added);
		assert.equal(added.steps[0]?.markdown, "$\\arctan\\left(\\frac{5}{1.3397}\\right) + 180^\\circ = 255.0005^\\circ$");
		assert.equal(added.result, "$255.0005^\\circ$");

		const scaled = formatVoiceWork(["2 * atan(1)"]);
		assertCleanMarkdownAndKatex(scaled);
		assert.equal(scaled.result, "$90^\\circ$");
	});

	it("handles physics variables, canceling units, trig round-trips, and previous-result chaining", () => {
		const vecAngle = formatVoiceWork([
			"v_y = 5 m/s",
			"v_x = 1.3397 m/s",
			"theta = arctan of v_y over v_x",
			"sin(theta)",
		]);
		assertCleanMarkdownAndKatex(vecAngle);
		assert.equal(vecAngle.steps[2]?.markdown, "$\\theta = \\arctan\\left(\\frac{v_y}{v_x}\\right)$");
		assert.equal(vecAngle.steps[3]?.markdown, "$\\theta = \\arctan\\left(\\frac{5\\,\\text{m/s}}{1.3397\\,\\text{m/s}}\\right) = 75.0005^\\circ$");
		assert.equal(vecAngle.result, "$0.9659$");

		const cancelingUnits = formatVoiceWork(["arcsin of 3 meters divided by 5 meters"]);
		assertCleanMarkdownAndKatex(cancelingUnits);
		assert.equal(cancelingUnits.result, "$36.8699^\\circ$");

		const convertedUnits = formatVoiceWork(["arcsin(30 cm / 0.5 m)"]);
		assertCleanMarkdownAndKatex(convertedUnits);
		assert.equal(convertedUnits.result, "$36.8699^\\circ$");

		// Round-trips in degrees and radians, including boundary clamping
		assert.equal(formatVoiceWork(["sin(arctan(3/4))"]).result, "$0.6$");
		assert.equal(formatVoiceWork(["sin(arctan(3/4) in radians)"]).result, "$0.6$");
		assert.equal(formatVoiceWork(["cos(arccos(0.6))"]).result, "$0.6$");
		assert.equal(formatVoiceWork(["tan(arctan(5/1.3397))"]).result, "$3.7322$");
		assert.equal(formatVoiceWork(["arcsin(sin(90 degrees))"]).result, "$90^\\circ$");
		assert.equal(formatVoiceWork(["arccos(cos(180 degrees))"]).result, "$180^\\circ$");

		// Result chaining into and out of inverse trig
		const chainedIn = formatVoiceWork([
			"5 / 1.3397",
			"arctan of that",
		]);
		assertCleanMarkdownAndKatex(chainedIn);
		assert.equal(chainedIn.result, "$75.0005^\\circ$");

		const chainedOut = formatVoiceWork([
			"Arc 10 of 5÷1.3397.",
			"180 degrees minus that",
		]);
		assertCleanMarkdownAndKatex(chainedOut);
		assert.equal(chainedOut.result, "$104.9995^\\circ$");
	});

	it("enforces domain, units, and bounded-expression guards cleanly", () => {
		const domainWarnings = [
			"arcsin(1.5)",
			"arcsin(-1.01)",
			"arccos(2)",
			"arccos(-2)",
		];
		for (const expr of domainWarnings) {
			const res = formatVoiceWork([expr]);
			assertCleanMarkdownAndKatex(res);
			assert.equal(res.result, undefined, `Expected no result for out-of-domain: ${expr}`);
			assert.match(res.steps[0]?.warning ?? "", /between -1 and 1/i, `Missing domain warning for: ${expr}`);
		}

		const unitWarnings: [string, RegExp][] = [
			["arctan(5 meters)", /dimensionless ratio/i],
			["arcsin(0.5 seconds)", /dimensionless ratio/i],
			["arctan(5 m / 2 s)", /dimensionless ratio/i],
			["arctan(30 degrees)", /not an angle/i],
			["arcsin(0.5 rad)", /not an angle/i],
			["arctan(5 / 0)", /division by zero/i],
			["180 degrees + (arctan(1) in radians)", /degrees and radians/i],
		];
		for (const [expr, pattern] of unitWarnings) {
			const res = formatVoiceWork([expr]);
			assertCleanMarkdownAndKatex(res);
			assert.equal(res.result, undefined, `Expected no result for: ${expr}`);
			assert.match(res.steps[0]?.warning ?? "", pattern, `Missing warning for: ${expr}`);
		}

		// Deep nesting and oversized inputs stay safely bounded
		const deepParens = `${"atan(".repeat(40)}0.5${")".repeat(40)}`;
		const deepParensParsed = parseExpression(deepParens);
		assert.equal(deepParensParsed.ok, false);
		assert.equal(deepParensParsed.reason, "too_complex");

		const deepSpoken = `${"arctan of ".repeat(40)}0.5`;
		const deepSpokenParsed = parseExpression(deepSpoken);
		assert.equal(deepSpokenParsed.ok, false);
		assert.equal(deepSpokenParsed.reason, "too_complex");

		const oversized = `atan(${"1+".repeat(1200)}1)`;
		const oversizedRes = formatVoiceWork([oversized]);
		assert.equal(oversizedRes.result, undefined);
		assert.ok(oversizedRes.steps[0]?.warning);
	});

	it("preserves ordinary prose, spoken division outside inverse trig, and existing trig", () => {
		const proseLines = [
			"The arc of the projectile is a parabola.",
			"The arch is 10 meters tall.",
			"Arc 10.",
			"The arch sign points left.",
			"There is an inverse relationship between pressure and volume.",
			"The tangent line touches the curve at one point.",
		];
		const proseRes = formatVoiceWork(proseLines);
		assertCleanMarkdownAndKatex(proseRes);
		assert.equal(proseRes.result, undefined);
		for (let i = 0; i < proseLines.length; i++) {
			assert.equal(proseRes.steps[i]?.kind, "text", `Expected prose for: ${proseLines[i]}`);
			assert.equal(proseRes.steps[i]?.warning, undefined, `Unexpected warning for: ${proseLines[i]}`);
		}

		// Spoken division outside inverse trig still renders \div
		const plainDiv = formatVoiceWork(["5 divided by 2"]);
		assertCleanMarkdownAndKatex(plainDiv);
		assert.equal(plainDiv.steps[0]?.markdown, "$5 \\div 2 = 2.5$");

		// Existing trig behavior unchanged
		assert.equal(formatVoiceWork(["sin(30 degrees)"]).result, "$0.5$");
		assert.equal(formatVoiceWork(["cos(60 degrees)"]).result, "$0.5$");
		assert.equal(formatVoiceWork(["tan(45 degrees)"]).result, "$1$");
		assert.equal(formatVoiceWork(["sin 30 degrees squared"]).result, "$0.25$");
	});
});
