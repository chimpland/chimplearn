import { evaluateExpr } from "./evaluator.ts";
import { MAX_LINE_LENGTH, parseExpression } from "./parser.ts";
import { DIM_ACCEL, DIM_NONE, DIM_TIME, DIM_VELOCITY, sameDimension } from "./units.ts";
import type { Dimension, ExprNode, Quantity } from "./types.ts";

const kinematicDimensions = new Map<string, Dimension>([
	["v_i", DIM_VELOCITY], ["v_0", DIM_VELOCITY], ["v_f", DIM_VELOCITY],
	["Delta_v", DIM_VELOCITY], ["a", DIM_ACCEL], ["t", DIM_TIME], ["Delta_t", DIM_TIME],
]);

/** Only fill in a missing unit on a spoken scalar, never on a ratio, an
 * angle, a calculated result, or a value with its own (even wrong) unit. */
export function omittedMotionUnit(id: string, expr: ExprNode, quantity: Quantity) {
	const literal = expr.kind === "unary" ? expr.operand : expr;
	if (literal.kind !== "number" || literal.unit || literal.fromResultRef ||
		quantity.displayUnit || !sameDimension(quantity.dim, DIM_NONE)) return;
	return kinematicDimensions.get(id);
}

export function isMotionAnchor(id: string, rhs: string) {
	const dim = kinematicDimensions.get(id);
	if (!dim) return false;
	const value = constant(rhs);
	return !!value && sameDimension(dim, value.dim);
}

/** Restrict speech-specific substitutions to common, unambiguous math contexts. */
export function normalizeSpokenEquation(text: string, motion = false): string {
	let normalized = text
		// Apple Speech also returns “our tangent”, “R 10” and “in verse”.
		// Require a numerical ratio so prose about a tangent stays intact.
		.replace(/\b(?:our tangent|r 10|in verse tangent)(?= of (?:negative |[-−])?(?:\d|one\b|two\b|three\b|four\b|five\b)[^.?!]{0,65}(?:[÷/]|divided by|over)\s*[-\w.])/gi, "arc tangent")
		.replace(/\bsubscript\s+([a-d])([xyz])\b/gi, "subscript $1, $2")
		.replace(/\bhalf (?:a|of a) (?:second|2nd)\b/gi, "0.5 seconds")
		.replace(/\b((?:kilo|centi|milli)?met(?:er|re)s?|m) per 2nd\b/gi, "$1 per second")
		.replace(/\b((?:(?:kilo|centi|milli)?met(?:er|re)s?|m)\s*(?:per\s+|\/\s*)(?:seconds?|s))\s+square\b(?!\s+root)/gi, "$1 squared")
		.replace(/^(?:f|force)\s*(?:equals?|=|is)\s*m\s*a([.?!]?)$/i, "F equals m a$1")
		.replace(/^(net force\s*(?:equals?|=|is))\s*m\s*a([.?!]?)$/i, "$1 m a$2");
	// Speech capitalizes the letter independently in each final, even
	// inside a formula. Respect explicit temperature and typed ΔT.
	if ((motion || /\b(?:seconds?|milliseconds?)\b/i.test(normalized)) &&
		!/\b(?:temperature|kelvins?|celsius|fahrenheit|K)\b/i.test(normalized)) {
		normalized = normalized.replace(/\bdelta\s+T\b/gi, "delta t");
	}
	// Keep these homophones local to mechanics sentences. For instance,
	// "I have" or "why" on their own are ordinary learner speech.
	if (/\b(?:force|velocity|speed|acceleration|puck|x[- ]direction)\b/i.test(normalized)) {
		normalized = normalized
			.replace(/\b(?:why|wide)(?=[ -]direction\b)/gi, "y")
			.replace(/\bfictionless\b/gi, "frictionless");
	}
	if (!/(?:\bequals?\b|=|\b(?:minus|plus|over)\b)/i.test(normalized)) return normalized;
	// With an existing time factor, the recognizer sometimes fuses
	// "times time squared" into the otherwise invalid "times squared".
	// Don't guess a variable in a standalone expression like "5 times squared".
	if (/\b(?:time|t)\b/i.test(normalized) && !/\b(?:temperature|kelvins?)\b/i.test(normalized)) {
		normalized = normalized.replace(/(\d)\s+times (squared|cubed)\b/gi, "$1 times time $2");
		// "Times T" often opens a new segment mid-equation. In a spoken
		// time-dependent position formula both spellings refer to time.
		if (/^(?:[xy]|height|position|distance|displacement|velocity) (?:equals?|is|of t)\b/i.test(normalized)
			&& /\b(?:time|times|sine|cosine)\b/i.test(normalized)) {
			normalized = normalized.replace(/\bT\b/g, "t");
		}
	}
	const equation = normalized.replace(/\bv\s+([if])\b/gi, (_, sub: string) => "v_" + sub.toLowerCase());
	// In speech, sentence-initial "a" is capitalized by the recognizer.
	if (/\b(?:v_[if]|[vV] (?:initial|final)|(?:initial|final) velocity)\b/i.test(equation)) {
		return equation.replace(/^A(?=\s*(?:equals?|=|is)\b)/, "a").replace(/(?<!delta )\bT(?=[.?!]?$)/i, "t");
	}
	return equation;
}

function constant(value: string) {
	const parsed = parseExpression(value);
	if (!parsed.ok) return;
	const evaluated = evaluateExpr(parsed.ast, new Map());
	return evaluated.ok ? evaluated.quantity : undefined;
}

// Recognize exactly one scalar, including spoken multiword decimals. A
// calculation is not a literal whose last factor's unit can be reused.
export function spokenScalar(text: string): number | undefined {
	const parsed = parseExpression(text);
	if (!parsed.ok) return;
	const node = parsed.ast;
	const literal = node.kind === "unary" ? node.operand : node;
	if (literal.kind !== "number" || literal.unit || literal.fromResultRef) return;
	const value = evaluateExpr(node, new Map());
	if (value.ok) return value.quantity.siValue;
}

export function originalUnit(text: string): string | undefined {
	const parsed = parseExpression(text);
	if (!parsed.ok) return;
	const node = parsed.ast.kind === "unary" ? parsed.ast.operand : parsed.ast;
	if (node.kind !== "number" || !node.unit) return;
	// Keep the exact unit the speaker used (e.g. km/h), even though
	// notebook quantities are stored in SI.
	for (const match of [...text.slice(0, 120).matchAll(/\s+|(?<=\d)(?=[a-z°])/gi)].reverse()) {
		const prefix = text.slice(0, match.index);
		if (spokenScalar(prefix) === undefined) continue;
		const suffix = text.slice(match.index);
		const trial = parseExpression("1 " + suffix.trim());
		if (trial.ok && trial.ast.kind === "number" && trial.ast.value === 1 && trial.ast.unit?.latex === node.unit.latex) {
			return " " + suffix.trim();
		}
	}
}

// Format a spoken pair without treating the basis vectors as scalar
// variables. Only repair "I have" / "I had" between a number and a
// signed J-hat component, where there is a second, explicit axis.
export function formatSpokenVector(text: string): string | undefined {
	const pair = /(?<![\w.])([+-]?(?:\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten))\s*,?\s+(?:i|eye)[ -](hat|have|had)\s*([+-]|plus\b|minus\b)\s*(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:j|jay)[ -]hat\b/i.exec(text);
	if (!pair) return;
	const x = constant(pair[1]!);
	const y = constant(pair[4]!);
	if (!x || !y) return;
	const sign = /^(?:-|minus)$/i.test(pair[3]!) ? "-" : "+";
	const vector = "$" + x.siValue + "\\,\\hat{\\imath} " + sign + " " + y.siValue + "\\,\\hat{\\jmath}$";
	return text.slice(0, pair.index) + vector + text.slice(pair.index + pair[0].length);
}

// Retain the spoken sentence and the exact spans of each given so an edit
// like "change time to 2 seconds" updates both prose and working together.
export function readMotion(sentence: string) {
	if (sentence.length > MAX_LINE_LENGTH) return;
	const match = /^(.*?\bfrom\s+)(.{1,80}?)(\s+(?:to|(?:and\s+)?(?:reaches|hits|gets to))\s+)(.{1,80}?)(\s+(?:over|in|after)\s+)(.{1,64}?)([.?!]?)$/i.exec(sentence);
	if (!match || /\b(?:not|never|if|doesn't|wouldn't|couldn't)\b/i.test(match[1]!)) return;
	const first = match[2]!, last = match[4]!, duration = match[6]!;
	const speed = constant(last);
	const time = constant(duration);
	if (!speed || !sameDimension(speed.dim, DIM_VELOCITY) || !time || !sameDimension(time.dim, DIM_TIME)) return;
	const unit = last.match(/\s*((?:(?:kilo|centi|milli)?met(?:er|re)s?\s+per\s+(?:second|hour)|(?:km|m|cm)\/(?:s|h)|mps|kmh|mph))$/i)?.[1];
	let initial = /^rest$/i.test(first) ? constant("0 m/s") : constant(first);
	if (initial && sameDimension(initial.dim, DIM_NONE) && unit) initial = constant(first + " " + unit);
	if (!initial || !sameDimension(initial.dim, DIM_VELOCITY)) return;
	return { match, initial, speed, time };
}

export function reviseMotion(sentence: string, name: string, replacement: string): string | undefined {
	const index = /^(?:t|time|duration|elapsed time|delta[ _]t|Δt)$/i.test(name) ? 6
		: /^(?:initial (?:velocity|speed)|v_i)$/i.test(name) ? 2
		: /^(?:final (?:velocity|speed)|v_f)$/i.test(name) ? 4 : 0;
	if (!index) return;
	const data = readMotion(normalizeSpokenEquation(sentence));
	if (!data) return;
	const parts = data.match.slice(1);
	const old = parts[index - 1]!;
	replacement = normalizeSpokenEquation(replacement);
	if (spokenScalar(replacement) !== undefined) {
		const unit = originalUnit(old);
		if (unit) replacement += unit;
	}
	parts[index - 1] = replacement;
	const next = parts.join("");
	if (readMotion(next)) return next;
}
