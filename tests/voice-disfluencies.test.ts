import { strict as assert } from "node:assert";
import { test } from "node:test";
import { cleanSpokenFinal as clean, joinMathRestart, spokenAngles } from "../components/voice-disfluencies.ts";
import { formatVoiceWork, joinVoiceMath } from "../src/core/voice-math.ts";
import { choiceFinal, parseVoiceAction } from "../components/voice-commands.ts";

test("Apple finals with fillers, repeated syllables and short restarts still calculate", () => {
	const cases = [
		["Duh, the initial velocity is, is negative one.", "$v_i = -1$"],
		["Time, um, time is, ah, 4 seconds.", "$t = 4\\,\\text{s}$"],
		["F-f-final vel- velocity equals five.", "$v_f = 5$"],
		["Calculate, calculate the, the square root of, of open bracket 3 squared plus, plus 4 squared close bracket.", "$\\sqrt{3^2 + 4^2} = 5$"],
		["Square, square root of um, 3 squared plus 4 squared.", "$\\sqrt{3^2 + 4^2} = 5$"],
		["S-s-square root of nine.", "$\\sqrt{9} = 3$"],
		["Five times times 32.", "$5 \\cdot 32 = 160$"],
		["Two times two.", "$2 \\cdot 2 = 4$"],
		["The initial velocity is the initial velocity is -one.", "$v_i = -1$"],
	] as const;
	for (const [transcript, expected] of cases) {
		const result = formatVoiceWork([clean(transcript)]);
		assert.deepEqual(result.steps.map(s => s.markdown), [expected], transcript);
	}
});

test("reasoning, corrections and FRQ headings keep their content and punctuation", () => {
	assert.equal(clean("Um, I, I think, I think the, the velocity stays negative."), "I think the velocity stays negative.");
	assert.equal(clean("Part part B, the net, the net force is zero."), "Part B, the net force is zero.");
	assert.equal(clean("Change, change time to, to 5 seconds."), "Change time to 5 seconds.");
	assert.equal(clean("The mass mass mass is, uh, 2.5 kilograms."), "The mass is 2.5 kilograms.");
	assert.equal(clean("Uh, um, uh."), "");
	assert.equal(clean("The answer, the answer is zero."), "The answer is zero.");
});

test("intentional repetitions, decimal digits, units, negatives, brackets, quotes and literal speech survive", () => {
	for (const text of [
		"Three point two two.", "2 2 2", "5 um", "3.33 plus 3.33", "E equals m c squared.",
		"X x", "v = x x", "x - x", "mass – mass", "Five times five times five.",
		"Velocity times velocity times two.", "Open bracket open bracket x close bracket close bracket.",
		"Square root of square root of 16.", "Calculate the square root of the square root of 16.",
		"Negative -3.", "Negative negative three.", "Five minus minus two.", "I had had enough.",
		"I know that that matters.", "It is very very small.", "Yes. Yes.",
		"Literal the the force is um zero.", "He said “I I think”.", "$x x$",
	]) assert.equal(clean(text), text);
	assert.equal(formatVoiceWork([clean("Square root of square root of 16.")]).result, "$2$");
});

test("only explicit unambiguous answers can become submissions", () => {
	const action = (s: string) => {
		const text = clean(s);
		return choiceFinal(text, parseVoiceAction(text, true)).action;
	};
	for (const utterance of [
		"I, I choose answer C, submit, submit answer C.", "Submit answer, um, C.", "Submit answer submit answer C.",
		"Sub- submit answer C.", "Submit answer Charlie, um, Charlie.", "Submit answer C, uh, C.",
	]) {
		assert.deepEqual(action(utterance), { type: "submitChoice", indices: [2] }, utterance);
	}
	for (const utterance of ["Submit answer, uh.", "Submit answer C, um, B.", "Submit answer Alpha, um, Bravo.",
		"I choose C. Submit, submit answer B.", "Don't, don't submit answer C.", "Should I, I submit answer C?",
		"Literal submit submit answer C.", "I think, I think I should submit answer C."]) {
		assert.doesNotMatch(action(utterance).type, /submit/i, utterance);
	}
});

test("a repeated operator can continue an unfinished line without discarding a separate step", () => {
	assert.equal(joinMathRestart("Five times.", "Times 32."), "Five times 32.");
	assert.equal(joinMathRestart("Calculate square root of.", "Square root of nine."), "Calculate square root of nine.");
	assert.equal(joinMathRestart("Initial velocity is.", "Initial velocity is 1."), "Initial velocity is 1.");
	for (const text of ["Two times two.", "Submit answer.", "I think.", "Part A.", "Distance is 3 meters."]) {
		assert.equal(joinMathRestart(text, text), undefined);
	}
});

test("Mac function dictation preserves ordinary acronyms and joins a pause before equals", () => {
	for (const phrase of ["Velocity is a function of time is t squared minus 4.", "Define v of TST squared minus 4.", "VFT equals T squared -4."]) {
		const steps = formatVoiceWork([clean(phrase), clean("What is V of 3?")]).steps;
		assert.deepEqual(steps.map(s => s.markdown), ["$v(t) = t^2 - 4$", "$v(3) = 3^2 - 4 = 5$"], phrase);
	}
	assert.equal(clean("TST squared minus 4."), "TST squared minus 4.");
	const apple = clean("Velocity at 12nd equals 1 squared -4 meters per second.");
	assert.equal(formatVoiceWork([apple]).result, "$-3\\,\\text{m/s}$");
	assert.equal(clean("VFT equals T squared -4."), "v of t equals T squared -4.");
	for (const line of ["VFT is useful.", "VFT equals 3.", "Literal VFT equals T squared -4."]) assert.equal(clean(line), line);
	assert.equal(joinMathRestart("Velocity at one.", "Equals one squared -4."), "Velocity at one Equals one squared -4.");
	assert.equal(joinMathRestart("F of x.", "Equals x squared."), "F of x Equals x squared.");
	assert.equal(joinMathRestart("Velocity at one.", "The acceleration is positive."), undefined);
	assert.equal(joinMathRestart("I looked at one.", "Equals three."), undefined);
});

test("a visible matching angle can supply degrees without overriding explicit radians or different numbers", () => {
	for (const stem of ["at $37^\\circ$", "at $37.0^{\\circ}$", "at 37 degrees", "at 37°"]) {
		assert.equal(spokenAngles("Y equals 25 times sine of 37.", stem), "Y equals 25 times sine of 37 degrees.");
		for (const input of ["sine of 37 degrees", "sine of 37 radians", "sine 37 °", "cosine of 37.1", "tangent of 370", "37 times 5"]) {
			assert.equal(spokenAngles(input, stem), input);
		}
	}
	assert.equal(spokenAngles("sine of 37", "The initial height is 37 meters."), "sine of 37");
	assert.equal(spokenAngles("sine of 37", "Convert 37° to radians."), "sine of 37");
});

test("a single speech boundary anywhere in the equation gives the same line", () => {
	for (const example of [
		"Y equals 20 plus 25 times sine of 37 times time plus one half times 9.8 times time squared",
		"Y equals 20 plus 25 times sine of 37 times time minus one half times 9.8 times time squared",
		"V of t equals t squared minus four",
		"Calculate the square root of open bracket three squared plus four squared close bracket",
	]) {
		const expected = formatVoiceWork([clean(example)]);
		const words = example.split(" ");
		for (let n = 1; n < words.length; n++) {
			const a = clean(words.slice(0, n).join(" ") + ".");
			const b = clean(words.slice(n).join(" ") + ".");
			const joined = joinMathRestart(a, b) ?? joinVoiceMath(a, b);
			assert.ok(joined, a + " | " + b);
			assert.deepEqual(formatVoiceWork([joined]), expected, a + " | " + b);
		}
	}
	for (const phrase of ["Plus I have to account for gravity.", "Times are different.", "The speed is 2.", "Part C.", "Submit answer."]) {
		assert.equal(joinVoiceMath("Y equals 20.", phrase), undefined, phrase);
	}
});
