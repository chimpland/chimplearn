import type { ExprNode, FuncName, Quantity, UnitSpec, VarSymbol } from "./types.ts";
import { normalizeComponentNames } from "./component-names.ts";
import {
	FRACTION_DENOM_WORDS, GREEK_LOWER, GREEK_UPPER, ONES_WORDS, ORDINAL_VALUES,
	PHYSICS_PHRASES, SCALE_WORDS, TENS_WORDS, UNICODE_GREEK, getExpectedVarDims,
	makeDeltaSymbol, makeSubscriptSymbol, parseDirectSymbol,
} from "./lexicon.ts";
import {
	divideUnitSpecs, formatQuantityLatex, formatValueWithUnitLatex,
	isSingleLetterUnit, lookupAtomicUnit, multiplyUnitSpecs, powerUnitSpec,
	quantityToNumberUnit, sameDimension,
} from "./units.ts";

export const MAX_LINE_LENGTH = 2000;
export const MAX_TOKENS = 256;
export const MAX_AST_DEPTH = 32;

export interface ParseOptions {
	/** Variables currently defined in scope (helps disambiguate single-letter units vs variables). */
	readonly knownVars?: ReadonlySet<string>;
	/** Optional LHS target variable id when parsing the RHS of an assignment/equation. */
	readonly targetVarId?: string;
	/** Most recent evaluated calculation result for resolving "this", "that", "that result", "the previous result". */
	readonly lastResult?: Quantity;
	/** Function IDs currently defined (or assigned point values) in scope, e.g. "v", "f". */
	readonly knownFuncs?: ReadonlySet<string>;
}

export type ParseResult =
	| { readonly ok: true; readonly ast: ExprNode }
	| { readonly ok: false; readonly reason: "empty" | "incomplete" | "non_math" | "too_complex" | "no_prev_result"; readonly message: string };

interface RawToken {
	readonly kind: "num" | "word" | "sym";
	readonly text: string;
	/** True when no whitespace preceded this token (used to distinguish f(x) from 2 x (y + 1)). */
	readonly attached?: boolean;
}

type SemToken =
	| { readonly kind: "num"; readonly value: number; readonly unit?: UnitSpec }
	| { readonly kind: "result_ref"; readonly value?: number; readonly unit?: UnitSpec; readonly missing?: boolean }
	| { readonly kind: "frac"; readonly num: number; readonly den: number }
	| { readonly kind: "var"; readonly symbol: VarSymbol }
	| { readonly kind: "user_fn"; readonly symbol: VarSymbol }
	| { readonly kind: "op"; readonly op: "+" | "-" | "*" | "/" | "all_over" | "^"; readonly preferFraction?: boolean }
	| { readonly kind: "neg" }
	| { readonly kind: "pow_lit"; readonly exp: number }
	| { readonly kind: "func"; readonly fn: FuncName }
	| { readonly kind: "lparen"; readonly attached?: boolean }
	| { readonly kind: "rparen" }
	| { readonly kind: "qty_open" }
	| { readonly kind: "angle_unit"; readonly unit: "deg" | "rad" };

const SUPERSCRIPT_MAP: Readonly<Record<string, string>> = {
	"⁻¹": "^-1",
	"⁻²": "^-2",
	"⁻³": "^-3",
	"⁻⁴": "^-4",
	"⁰": "^0",
	"¹": "^1",
	"²": "^2",
	"³": "^3",
	"⁴": "^4",
	"⁵": "^5",
	"⁶": "^6",
	"⁷": "^7",
	"⁸": "^8",
	"⁹": "^9",
};

const TENS_SET = new Set(Object.keys(TENS_WORDS));
const ONES_1_9 = new Set(["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]);

/** The endpoint detector and parser must count exactly the same spoken delimiters. */
export function spokenBrackets(text: string): string {
	return text.replace(/\b(open|left|close[ds]?|right)\s+(?:parenthes[ie]s|parens?|brackets?)\b/gi,
		(_, side: string) => /^(?:open|left)$/i.test(side) ? " ( " : " ) ");
}

function spokenMagnitude(text: string): string {
	// A bounded, symmetric pair of components is enough to resolve two
	// common dictation ambiguities. Never repair an unfinished typed group,
	// a lone term, or an expression with an operator still outstanding.
	if (!/\bsquare root of\b/i.test(text) || !/\b(?:open|left)\b/i.test(text)) return text;
	const compact = spokenBrackets(text).replace(/,\s+/g, " ").replace(/\s+/g, " ").trim()
		// After a long silence Apple can drop the word “close” outright.
		// Recover it only between two matching squared trig components.
		.replace(/(\(\s*\([^()]*\b(?:sin|sine|cos|cosine)\b[^()]*degrees?) (squared (?:plus|\+) \([^()]*\b(?:sin|sine|cos|cosine)\b[^()]*degrees? squared \))/i, "$1 ) $2");
	const pair = /^((?:the )?square root of\s*\(\s*\([^()]+\)\s*(?:squared|\^2|²)\s*(?:plus|\+)\s*)\(([^()]+)\)\s*(squared|\^2|²)?\s*(\))?$/i.exec(compact);
	if (!pair) return text;
	let term = pair[2]!.trim();
	if (!pair[3]) {
		// "... (3 cos 30 degrees) squared plus (3 sin 30 degrees squared)"
		// refers to the whole second component, not a square degree.
		if (!/\b(?:sin|sine|cos|cosine)\b.*(?:degrees?|°) squared$/i.test(term)
			|| !/\b(?:sin|sine|cos|cosine)\b/i.test(pair[1]!)) return text;
		term = term.replace(/ squared$/i, "");
	}
	return pair[1] + "(" + term + ") squared)";
}

function preprocessText(input: string): string {
	let s = spokenMagnitude(normalizeComponentNames(input.trim()));
	// "Square root of x squared plus y squared" is a spoken magnitude.
	// Group only a complete sum of squares. Explicit brackets, typed sqrt
	// and ordinary expressions like "square root of 4 plus 5" keep scope.
	const magnitude = /^(?:the )?square root of (.+)$/i.exec(s);
	if (magnitude) {
		const terms = magnitude[1]!.split(/\s*(?:\bplus\b|\+)\s*/i);
		if (terms.length >= 2 && terms.length <= 3 &&
			terms.every(t => /^[\w.]+(?: [\w.]+){0,5}(?: squared|\^2|²)$/i.test(t))) {
			s = "sqrt(" + terms.join(" + ") + ")";
		}
	}
	// Strip commas inside formatted numbers (e.g. 1,000 -> 1000, 2,500.5 -> 2500.5)
	s = s.replace(/(\d),(?=\d{3}(?:\b|\D))/g, "$1");
	// Replace multi-char negative superscripts first, then single superscripts
	for (const [k, v] of Object.entries(SUPERSCRIPT_MAP)) {
		if (s.includes(k)) s = s.split(k).join(v);
	}
	// Normalize common Unicode math symbols
	s = s
		// Momentum is often typed with a space in the compound unit.
		.replace(/\bkg\s+m(?=\s*\/\s*s\b)/g, "kg*m")
		// Keep a spoken postfix power outside the trigonometric argument.
		.replace(/\b(sin|sine|cos|cosine|tan|tangent)\s+(?:of\s+)?(-?\d+(?:\.\d+)?\s*(?:degrees?|radians?|°))\s+(squared|cubed)\b/gi, "$1($2) $3")
		.replace(/[×·⋅]/g, "*")
		.replace(/÷/g, "/")
		.replace(/[−–—]/g, "-")
		.replace(/√/g, " sqrt ")
		.replace(/\*\*/g, "^")
		.replace(/°/g, " ° ");
	// Split compact numeric multiplication like "5x32" or "2.5x4" without touching variable names like "x1" or "2x"
	while (/(\d)[xX](?=\d)/.test(s)) {
		s = s.replace(/(\d)[xX](?=\d)/g, "$1 * ");
	}
	// Split hyphenated compound number words (e.g. "twenty-five" -> "twenty five")
	s = s.replace(/\b([A-Za-z]+)-([A-Za-z]+)\b/g, (whole, a: string, b: string) => {
		if (TENS_SET.has(a.toLowerCase()) && ONES_1_9.has(b.toLowerCase())) {
			return `${a} ${b}`;
		}
		return whole;
	});
	return s;
}

function scanRawTokens(input: string): RawToken[] | null {
	if (input.length > MAX_LINE_LENGTH) return null;
	const tokens: RawToken[] = [];
	let i = 0;
	while (i < input.length) {
		if (tokens.length >= MAX_TOKENS) return null;
		const ch = input[i]!;
		if (/\s/.test(ch)) {
			i++;
			continue;
		}
		// Number literal (digits, optional decimal, optional scientific notation e.g. 1.5e-3)
		if (/[0-9]/.test(ch) || (ch === "." && i + 1 < input.length && /[0-9]/.test(input[i + 1]!))) {
			let j = i;
			while (j < input.length && /[0-9]/.test(input[j]!)) j++;
			if (j < input.length && input[j] === "." && j + 1 < input.length && /[0-9]/.test(input[j + 1]!)) {
				j++;
				while (j < input.length && /[0-9]/.test(input[j]!)) j++;
			}
			// Scientific notation e/E followed by optional +/- and digits
			if (j < input.length && (input[j] === "e" || input[j] === "E")) {
				let k = j + 1;
				if (k < input.length && (input[k] === "+" || input[k] === "-")) k++;
				if (k < input.length && /[0-9]/.test(input[k]!)) {
					j = k;
					while (j < input.length && /[0-9]/.test(input[j]!)) j++;
				}
			}
			const attached = i > 0 && !/\s/.test(input[i - 1]!);
			tokens.push({ kind: "num", text: input.slice(i, j), ...(attached ? { attached: true } : {}) });
			i = j;
			continue;
		}
		// Special unicode unit/greek tokens (µm, µC, Δv, Ω, °, Greek)
		if (ch === "°" || ch === "Ω") {
			tokens.push({ kind: "word", text: ch });
			i++;
			continue;
		}
		if (ch === "µ" || ch === "μ") {
			if (i + 1 < input.length && /[A-Za-z]/.test(input[i + 1]!)) {
				let j = i + 1;
				while (j < input.length && /[A-Za-z]/.test(input[j]!)) j++;
				tokens.push({ kind: "word", text: input.slice(i, j) });
				i = j;
				continue;
			}
			tokens.push({ kind: "word", text: ch });
			i++;
			continue;
		}
		if (ch === "Δ") {
			if (i + 1 < input.length && /[A-Za-z]/.test(input[i + 1]!)) {
				let j = i + 1;
				while (j < input.length && /[A-Za-z0-9_]/.test(input[j]!)) j++;
				tokens.push({ kind: "word", text: input.slice(i, j) });
				i = j;
				continue;
			}
			tokens.push({ kind: "word", text: ch });
			i++;
			continue;
		}
		if (UNICODE_GREEK[ch]) {
			tokens.push({ kind: "word", text: ch });
			i++;
			continue;
		}
		// ASCII word / identifier (supports subscripts like v_i, F_net, x_0)
		if (/[A-Za-z]/.test(ch)) {
			let j = i + 1;
			while (j < input.length && /[A-Za-z0-9_]/.test(input[j]!)) j++;
			tokens.push({ kind: "word", text: input.slice(i, j) });
			i = j;
			continue;
		}
		// Single-char math symbols
		if ("+-*/^()[]%,".includes(ch)) {
			if (ch !== ",") {
				const attached = i > 0 && !/\s/.test(input[i - 1]!);
				tokens.push({ kind: "sym", text: ch, ...(attached ? { attached: true } : {}) });
			}
			i++;
			continue;
		}
		// Unknown punctuation or character -> fail math scan
		return null;
	}
	return tokens;
}

function wordAt(tokens: readonly RawToken[], i: number): string {
	const t = tokens[i];
	return t && t.kind === "word" ? t.text.toLowerCase() : "";
}

function exactWordAt(tokens: readonly RawToken[], i: number): string {
	const t = tokens[i];
	return t && t.kind === "word" ? t.text : "";
}

function matchWords(tokens: readonly RawToken[], i: number, words: readonly string[]): boolean {
	if (i + words.length > tokens.length) return false;
	for (let k = 0; k < words.length; k++) {
		const t = tokens[i + k];
		if (!t || t.kind !== "word" || t.text.toLowerCase() !== words[k]) return false;
	}
	return true;
}

/** Parse spoken integer words starting at index i (e.g. "two hundred thirty five" -> 235). */
function parseSpokenInteger(tokens: readonly RawToken[], start: number): { value: number; next: number } | null {
	let i = start;
	// Handle "a hundred", "a thousand", "a million", "a billion"
	if (wordAt(tokens, i) === "a" && SCALE_WORDS[wordAt(tokens, i + 1)] !== undefined) {
		const scale = SCALE_WORDS[wordAt(tokens, i + 1)]!;
		let total = scale;
		i += 2;
		if (wordAt(tokens, i) === "and") {
			const tail = parseSpokenInteger(tokens, i + 1);
			if (tail && tail.value < scale) {
				total += tail.value;
				i = tail.next;
			}
		} else {
			const tail = parseSpokenInteger(tokens, i);
			if (tail && tail.value < scale) {
				total += tail.value;
				i = tail.next;
			}
		}
		return { value: total, next: i };
	}

	let total = 0;
	let current = 0;
	let consumed = false;

	while (i < tokens.length) {
		const w = wordAt(tokens, i);
		if (!w) break;
		if (w === "and" && consumed && current > 0 && current % 100 === 0) {
			// Allow "two hundred and five"
			const nextW = wordAt(tokens, i + 1);
			if (ONES_WORDS[nextW] !== undefined || TENS_WORDS[nextW] !== undefined) {
				i++;
				continue;
			}
			break;
		}
		if (ONES_WORDS[w] !== undefined) {
			// Stop if we already have a ones digit without a scale (e.g. "five six" isn't 11)
			if (consumed && current % 10 !== 0) break;
			if (consumed && current >= 10 && current < 20) break;
			current += ONES_WORDS[w]!;
			consumed = true;
			i++;
			continue;
		}
		if (TENS_WORDS[w] !== undefined) {
			if (consumed && current % 100 !== 0) break;
			current += TENS_WORDS[w]!;
			consumed = true;
			i++;
			continue;
		}
		if (w === "hundred") {
			if (!consumed || current === 0 || current >= 100) break;
			current *= 100;
			i++;
			continue;
		}
		if (w === "thousand" || w === "million" || w === "billion") {
			if (!consumed || current === 0) break;
			const scale = SCALE_WORDS[w]!;
			total += current * scale;
			current = 0;
			i++;
			continue;
		}
		break;
	}

	if (!consumed) return null;
	return { value: total + current, next: i };
}

/** Parse spoken number including decimals ("three point one four", "point five", "zero point twenty five"). */
function parseSpokenNumber(tokens: readonly RawToken[], start: number): { value: number; next: number } | null {
	let i = start;
	let intVal = 0;
	let hasInt = false;

	const first = tokens[i];
	if (!first) return null;

	if (first.kind === "num") {
		intVal = Number(first.text);
		if (!Number.isFinite(intVal)) return null;
		hasInt = true;
		i++;
	} else if (first.kind === "word" && first.text.toLowerCase() === "point") {
		// "point five" -> 0.5
		intVal = 0;
		hasInt = false;
	} else {
		const sp = parseSpokenInteger(tokens, i);
		if (!sp) return null;
		intVal = sp.value;
		hasInt = true;
		i = sp.next;
	}

	// Handle mixed word+decimal dictation like "one.3397" or "zero.5" (attached decimal right after spoken integer)
	if (first.kind !== "num" && hasInt) {
		const nextTok = tokens[i];
		if (nextTok?.kind === "num" && nextTok.attached && /^\.\d+$/.test(nextTok.text)) {
			const val = Number(`${intVal}${nextTok.text}`);
			if (!Number.isFinite(val)) return null;
			return { value: val, next: i + 1 };
		}
	}

	// Optional "point <digits/words>"
	if (wordAt(tokens, i) === "point") {
		let j = i + 1;
		let fracDigits = "";
		while (j < tokens.length) {
			const t = tokens[j]!;
			if (t.kind === "num" && /^\d+$/.test(t.text)) {
				fracDigits += t.text;
				j++;
				continue;
			}
			if (t.kind === "word") {
				const w = t.text.toLowerCase();
				if (ONES_WORDS[w] !== undefined && ONES_WORDS[w]! <= 9) {
					fracDigits += String(ONES_WORDS[w]!);
					j++;
					continue;
				}
				// Allow "point twenty five" or "point fourteen" if no digits accumulated yet
				if (fracDigits.length === 0 && (TENS_WORDS[w] !== undefined || (ONES_WORDS[w] !== undefined && ONES_WORDS[w]! >= 10))) {
					const sp = parseSpokenInteger(tokens, j);
					if (sp) {
						fracDigits += String(sp.value);
						j = sp.next;
						break;
					}
				}
			}
			break;
		}
		if (fracDigits.length > 0) {
			const val = Number(`${intVal}.${fracDigits}`);
			if (!Number.isFinite(val)) return null;
			return { value: val, next: j };
		}
		if (!hasInt) return null;
	}

	if (!hasInt) return null;
	return { value: intVal, next: i };
}

/** Parse spoken fraction literal like "one half", "a half", "half", "three quarters", "two thirds". */
function parseSpokenFraction(
	tokens: readonly RawToken[],
	start: number,
): { num: number; den: number; next: number; hadOf: boolean } | null {
	const w0 = wordAt(tokens, start);
	if (w0 === "half") {
		// "half of X" or "half m v squared" -> 1/2
		const hadOf = wordAt(tokens, start + 1) === "of";
		return { num: 1, den: 2, next: hadOf ? start + 2 : start + 1, hadOf };
	}
	if (w0 === "a" || w0 === "an") {
		const w1 = wordAt(tokens, start + 1);
		const den = FRACTION_DENOM_WORDS[w1];
		if (den !== undefined) {
			const hadOf = wordAt(tokens, start + 2) === "of";
			return { num: 1, den, next: hadOf ? start + 3 : start + 2, hadOf };
		}
	}
	const sp = parseSpokenInteger(tokens, start);
	if (sp && sp.value >= 1 && sp.value <= 99) {
		const wDen = wordAt(tokens, sp.next);
		const den = FRACTION_DENOM_WORDS[wDen];
		// Avoid turning "five seconds" into a fraction (seconds is not in FRACTION_DENOM_WORDS; "second" is ordinal only)
		if (den !== undefined) {
			const hadOf = wordAt(tokens, sp.next + 1) === "of";
			return { num: sp.value, den, next: hadOf ? sp.next + 2 : sp.next + 1, hadOf };
		}
	}
	return null;
}

/** Decide whether a single-letter unit token (like "m", "s", "g", "N") after a number should be read as a unit vs variable. */
function shouldTreatSingleLetterAsUnit(
	tokens: readonly RawToken[],
	idx: number,
	unitSpec: UnitSpec,
	options: ParseOptions,
): boolean {
	const rawText = exactWordAt(tokens, idx);
	const next = tokens[idx + 1];

	// Followed by "/" or "per" + unit -> definitely a compound unit (e.g. 5 m/s, 10 m/s^2, 4 N/m)
	if (next && ((next.kind === "sym" && next.text === "/") || (next.kind === "word" && next.text.toLowerCase() === "per"))) {
		const afterSlash = exactWordAt(tokens, idx + 2);
		if (afterSlash && lookupAtomicUnit(afterSlash)) return true;
	}

	// Lowercase m, g, s, h followed directly by another non-unit word/variable (e.g. "2 m a", "2 g h", "1/2 m v^2") -> variable!
	if (rawText === "m" || rawText === "g" || rawText === "s" || rawText === "h") {
		if (next && next.kind === "word") {
			const nextLow = next.text.toLowerCase();
			// Allow "5 m squared", "5 m cubed", "5 m plus ...", "5 m minus ...", "5 m times ...", "5 m over ...", "5 m divided ..."
			const unitContinuators = new Set([
				"squared", "cubed", "per", "plus", "minus", "times", "multiplied",
				"over", "all", "divided", "to", "raised", "close", "closed", "right",
			]);
			if (!unitContinuators.has(nextLow)) {
				// Could be another unit in a product like "m s"? No, usually "2 m a" or "2 g h" is physics vars!
				return false;
			}
		}
	}

	// If LHS target variable explicitly expects this unit's dimension (e.g. d = 5 m, d_1 = 12 m, t = 4 s, F = 10 N), treat as unit
	if (options.targetVarId) {
		const expected = getExpectedVarDims(options.targetVarId);
		if (expected && expected.some(d => sameDimension(d, unitSpec.dim))) {
			return true;
		}
	}

	// If this exact letter is already an assigned variable in scope, prefer variable (e.g. m = 5 kg; calculate 2 m -> 10 kg)
	if (options.knownVars && options.knownVars.has(rawText)) {
		return false;
	}

	return true;
}

/** Try to parse an atomic unit (possibly preceded by "square"/"cubic" or followed by "^2"/"squared"/"cubed"). */
function tryConsumeAtomicUnit(
	tokens: readonly RawToken[],
	start: number,
	options: ParseOptions,
	allowSingleLetter: boolean,
): { spec: UnitSpec; next: number } | null {
	let i = start;
	let prefixExp = 1;
	const w0 = wordAt(tokens, i);
	if (w0 === "square") {
		prefixExp = 2;
		i++;
	} else if (w0 === "cubic") {
		prefixExp = 3;
		i++;
	}

	const rawText = exactWordAt(tokens, i);
	if (!rawText) return null;

	// Do not consume preposition "in" as inches before an angle unit ("in radians", "in degrees")
	if (rawText.toLowerCase() === "in" && ANGLE_UNIT_WORDS[wordAt(tokens, i + 1)] !== undefined) {
		return null;
	}

	// Special compact STT/typed forms like "s2" in "m/s2" (do not shadow a known subscripted variable like m_2)
	let baseText = rawText;
	let compactExp: number | null = null;
	const compactMatch = /^([A-Za-z]+)([23])$/.exec(rawText);
	if (
		compactMatch
		&& lookupAtomicUnit(compactMatch[1]!)
		&& !options.knownVars?.has(`${compactMatch[1]!}_${compactMatch[2]!}`)
	) {
		baseText = compactMatch[1]!;
		compactExp = Number(compactMatch[2]!);
	}

	const found = lookupAtomicUnit(baseText);
	if (!found) return null;

	if (found.isSingleLetter) {
		if (!allowSingleLetter) return null;
		if (prefixExp === 1 && compactExp === null && !shouldTreatSingleLetterAsUnit(tokens, i, found.spec, options)) {
			return null;
		}
	}

	let spec = found.spec;
	i++;

	if (spec.angle && prefixExp === 1 && compactExp === null) return { spec, next: i };
	if (prefixExp !== 1) {
		const powered = powerUnitSpec(spec, prefixExp);
		if (!powered) return null;
		spec = powered;
	} else if (compactExp !== null) {
		const powered = powerUnitSpec(spec, compactExp);
		if (!powered) return null;
		spec = powered;
	} else {
		// Check trailing exponent: "squared", "cubed", "^2", "^-2", "^ 2"
		const nextW = wordAt(tokens, i);
		if (nextW === "squared") {
			const p = powerUnitSpec(spec, 2);
			if (p) { spec = p; i++; }
		} else if (nextW === "cubed") {
			const p = powerUnitSpec(spec, 3);
			if (p) { spec = p; i++; }
		} else if (tokens[i]?.kind === "sym" && tokens[i]?.text === "^") {
			let sign = 1;
			let j = i + 1;
			if (tokens[j]?.kind === "sym" && tokens[j]?.text === "-") {
				sign = -1;
				j++;
			}
			if (tokens[j]?.kind === "num" && /^\d+$/.test(tokens[j]!.text)) {
				const exp = sign * Number(tokens[j]!.text);
				if (exp !== 0 && Math.abs(exp) <= 6) {
					const p = powerUnitSpec(spec, exp);
					if (p) { spec = p; i = j + 1; }
				}
			}
		}
	}

	return { spec, next: i };
}

/** Try to parse a full (possibly compound) unit directly after a number token. */
function tryConsumeCompoundUnit(
	tokens: readonly RawToken[],
	start: number,
	options: ParseOptions,
): { spec: UnitSpec; next: number } | null {
	const first = tryConsumeAtomicUnit(tokens, start, options, true);
	if (!first) return null;

	let spec = first.spec;
	let i = first.next;

	// Allow compound product numerator units like "kilogram meters per second", "newton seconds", "newton meters"
	// Only consume adjacent multi-letter/spoken units (or explicit "* <unit>") to avoid swallowing variables!
	for (let step = 0; step < 3; step++) {
		const cur = tokens[i];
		if (!cur) break;
		if (cur.kind === "sym" && cur.text === "*") {
			const nextTok = exactWordAt(tokens, i + 1);
			// Only treat "* <unit>" as compound unit if followed by "/" or another unit like "kg*m/s" or "N*s"
			const nextUnit = tryConsumeAtomicUnit(tokens, i + 1, options, true);
			if (nextUnit && nextTok && (wordAt(tokens, nextUnit.next) === "per" || tokens[nextUnit.next]?.text === "/" || nextTok === "s" || nextTok === "m")) {
				spec = multiplyUnitSpecs(spec, nextUnit.spec);
				i = nextUnit.next;
				continue;
			}
			break;
		}
		if (cur.kind === "word") {
			const low = cur.text.toLowerCase();
			if (low === "per") break;
			// Multi-letter unit directly after another unit (e.g. "kilogram meters", "newton seconds", "newton meters")
			if (!isSingleLetterUnit(cur.text)) {
				const nextUnit = tryConsumeAtomicUnit(tokens, i, options, false);
				if (nextUnit) {
					spec = multiplyUnitSpecs(spec, nextUnit.spec);
					i = nextUnit.next;
					continue;
				}
			}
		}
		break;
	}

	// Allow "/ <unit>" or "per <unit>" (repeatedly, e.g. "meters per second per second" -> m/s^2!)
	for (let step = 0; step < 3; step++) {
		const cur = tokens[i];
		if (!cur) break;
		const isDivUnit = (cur.kind === "sym" && cur.text === "/")
			|| (cur.kind === "word" && cur.text.toLowerCase() === "per");
		if (!isDivUnit) break;

		const den = tryConsumeAtomicUnit(tokens, i + 1, options, true);
		if (!den) break;

		// If dividing by the same simple unit twice ("meters per second per second"), combine into m/s^2 cleanly!
		if (step > 0 && spec.latex.endsWith("/s}") && den.spec.latex === "\\text{s}") {
			spec = {
				toSI: spec.toSI / den.spec.toSI,
				dim: divideUnitSpecs(spec, den.spec).dim,
				latex: spec.latex + "^2",
			};
		} else {
			spec = divideUnitSpecs(spec, den.spec);
		}
		i = den.next;
	}

	return { spec, next: i };
}

/** Resolve a symbol against currently known function IDs (exact match first, then unique single-letter case fallback). */
function resolveKnownFuncSymbol(symbol: VarSymbol, options?: ParseOptions): VarSymbol | null {
	const knownFuncs = options?.knownFuncs;
	if (!knownFuncs || knownFuncs.size === 0) return null;
	if (knownFuncs.has(symbol.id)) return symbol;
	if (/^[A-Za-z]$/.test(symbol.id) && !options?.knownVars?.has(symbol.id)) {
		const alt = symbol.id === symbol.id.toLowerCase() ? symbol.id.toUpperCase() : symbol.id.toLowerCase();
		if (knownFuncs.has(alt)) {
			return { id: alt, latex: alt };
		}
	}
	return null;
}

/** Try to match a physics phrase or variable symbol starting at index i. */
function tryMatchVariable(
	tokens: readonly RawToken[],
	start: number,
	options?: ParseOptions,
): { symbol: VarSymbol; next: number } | null {
	let i = start;
	// Allow optional leading "the" before a recognized physics phrase (e.g. "the final velocity")
	const hasLeadingThe = wordAt(tokens, i) === "the";
	if (hasLeadingThe) i++;

	// "change in <var>" / "delta <var>"
	if (matchWords(tokens, i, ["change", "in"])) {
		const inner = tryMatchVariable(tokens, i + 2, options);
		if (inner) return { symbol: makeDeltaSymbol(inner.symbol), next: inner.next };
	}
	if (wordAt(tokens, i) === "delta" && i + 1 < tokens.length) {
		const nextW = exactWordAt(tokens, i + 1);
		// Only combine "delta X" if X is a valid variable/physics phrase (not an operator like "plus" or "equals")
		if (nextW && !OPER_STOP_WORDS.has(nextW.toLowerCase())) {
			const inner = tryMatchVariable(tokens, i + 1, options);
			if (inner) return { symbol: makeDeltaSymbol(inner.symbol), next: inner.next };
		}
	}

	// "capital <greek>"
	if (wordAt(tokens, i) === "capital") {
		const g = GREEK_UPPER[wordAt(tokens, i + 1)];
		if (g) {
			return maybeConsumeSubscript(tokens, g, i + 2, options);
		}
	}

	// Longest physics phrase match
	for (const entry of PHYSICS_PHRASES) {
		if (matchWords(tokens, i, entry.words)) {
			return maybeConsumeSubscript(tokens, entry.symbol, i + entry.words.length, options);
		}
	}

	if (hasLeadingThe) return null;

	// Direct symbol (single letter, Greek word/unicode, v_i, F_net, Δv, etc.)
	const raw = exactWordAt(tokens, i);
	if (!raw) return null;
	if (NON_VAR_WORDS.has(raw.toLowerCase())) return null;

	const direct = parseDirectSymbol(raw);
	if (!direct) return null;
	return maybeConsumeSubscript(tokens, direct, i + 1, options);
}

/** Parse a non-negative integer subscript index (0..99) from digits or spoken words. */
function parseSubscriptNumber(tokens: readonly RawToken[], start: number): { value: string; next: number } | null {
	const tok = tokens[start];
	if (!tok) return null;

	let value: string | null = null;
	let next = start;

	if (tok.kind === "num" && /^\d{1,2}$/.test(tok.text)) {
		value = tok.text;
		next = start + 1;
	} else if (tok.kind === "word") {
		const low = tok.text.toLowerCase();
		if (low === "zero" || low === "naught" || low === "not") {
			value = "0";
			next = start + 1;
		} else {
			const sp = parseSpokenInteger(tokens, start);
			if (sp && sp.value >= 0 && sp.value <= 99) {
				value = String(sp.value);
				next = sp.next;
			}
		}
	}

	if (value === null) return null;

	// Do not steal the leading number of a decimal ("1 point 5", "one.3397"), percentage ("1 percent"), or spoken fraction ("one half")
	const afterW = wordAt(tokens, next);
	if (
		afterW === "point"
		|| afterW === "percent"
		|| (tokens[next]?.kind === "sym" && tokens[next]?.text === "%")
		|| (tokens[next]?.kind === "num" && tokens[next]?.attached && /^\.\d+$/.test(tokens[next]!.text))
		|| FRACTION_DENOM_WORDS[afterW] !== undefined
	) {
		return null;
	}

	return { value, next };
}

/** True when a candidate subscript index is immediately followed by a unit (e.g. "distance of 12 meters"). */
function isFollowedByUnitForSubscript(
	tokens: readonly RawToken[],
	nextIdx: number,
	strictSingleLetter: boolean,
): boolean {
	const tok = tokens[nextIdx];
	if (!tok || tok.kind !== "word") return false;
	const low = tok.text.toLowerCase();
	if (low === "square" || low === "cubic") {
		const after = exactWordAt(tokens, nextIdx + 1);
		if (after && lookupAtomicUnit(after)) return true;
	}
	const unit = lookupAtomicUnit(tok.text);
	if (!unit) return false;
	if (!unit.isSingleLetter) return true;
	if (strictSingleLetter) return true;
	const after = tokens[nextIdx + 1];
	if (after && ((after.kind === "sym" && after.text === "/") || (after.kind === "word" && after.text.toLowerCase() === "per"))) {
		const denom = exactWordAt(tokens, nextIdx + 2);
		if (denom && lookupAtomicUnit(denom)) return true;
	}
	return false;
}

function maybeConsumeSubscript(
	tokens: readonly RawToken[],
	base: VarSymbol,
	idx: number,
	options?: ParseOptions,
): { symbol: VarSymbol; next: number } {
	const w = wordAt(tokens, idx);
	if ((w === "sub" || w === "subscript") && idx + 1 < tokens.length) {
		const numSub = parseSubscriptNumber(tokens, idx + 1);
		if (numSub) {
			return { symbol: makeSubscriptSymbol(base, numSub.value), next: numSub.next };
		}
		const subTok = tokens[idx + 1]!;
		if (subTok.kind === "num" && /^\d+$/.test(subTok.text)) {
			return { symbol: makeSubscriptSymbol(base, subTok.text), next: idx + 2 };
		}
		if (subTok.kind === "word") {
			const low = subTok.text.toLowerCase();
			if (low === "initial") return { symbol: makeSubscriptSymbol(base, "i"), next: idx + 2 };
			if (low === "final") return { symbol: makeSubscriptSymbol(base, "f"), next: idx + 2 };
			if (/^[A-Za-z0-9]{1,8}$/.test(subTok.text) && !NON_VAR_WORDS.has(low)) {
				return { symbol: makeSubscriptSymbol(base, subTok.text), next: idx + 2 };
			}
		}
	}

	// Spoken numbered index with "of": e.g. "distance of 1", "time of two", "d of 1"
	// Skip when base is a defined function so "v of 1" / "velocity of 1" parses as a function call!
	if (w === "of" && idx + 1 < tokens.length && !resolveKnownFuncSymbol(base, options)) {
		const numSub = parseSubscriptNumber(tokens, idx + 1);
		if (numSub && !isFollowedByUnitForSubscript(tokens, numSub.next, true)) {
			return { symbol: makeSubscriptSymbol(base, numSub.value), next: numSub.next };
		}
	}

	// Direct spoken numbered index: e.g. "distance one", "distance 1", "time two", "d 1"
	const directNum = parseSubscriptNumber(tokens, idx);
	if (directNum && !isFollowedByUnitForSubscript(tokens, directNum.next, false)) {
		return { symbol: makeSubscriptSymbol(base, directNum.value), next: directNum.next };
	}

	return { symbol: base, next: idx };
}

const OPER_STOP_WORDS = new Set([
	"plus", "minus", "times", "multiplied", "divided", "over", "all", "squared", "cubed",
	"to", "raised", "power", "root", "square", "cube", "equals", "equal", "is", "of",
	"open", "close", "closed", "left", "right", "paren", "parenthesis", "parentheses",
	"bracket", "brackets", "quantity", "negative", "positive", "and", "percent",
]);

const NON_VAR_WORDS = new Set([
	...OPER_STOP_WORDS,
	"the", "an", "in", "by", "from", "with", "for", "at", "on", "per",
	"sin", "sine", "cos", "cosine", "cosign", "tan", "tangent",
	"asin", "arcsin", "arcsine", "acos", "arccos", "arccosine", "atan", "arctan", "arctangent",
	"arc", "arch", "ark", "inverse",
	"ln", "log", "abs", "sqrt", "cbrt",
	"natural", "absolute", "value", "base", "calculate", "compute", "evaluate", "find",
	"solve", "what", "let", "set", "given", "be", "capital", "sub", "subscript",
	"point", "half", "quarter", "quarters", "third", "thirds",
	"this", "that", "result", "previous", "last", "answer",
]);

const EXPLICIT_RESULT_PHRASES: readonly (readonly string[])[] = [
	["the", "previous", "result"],
	["the", "last", "result"],
	["the", "previous", "answer"],
	["the", "last", "answer"],
	["previous", "result"],
	["last", "result"],
	["previous", "answer"],
	["last", "answer"],
	["that", "result"],
	["this", "result"],
	["that", "answer"],
	["this", "answer"],
	["the", "result"],
	["the", "answer"],
];

function isValueSemToken(tok: SemToken | undefined): boolean {
	if (!tok) return false;
	return tok.kind === "num"
		|| tok.kind === "result_ref"
		|| tok.kind === "frac"
		|| tok.kind === "var"
		|| tok.kind === "rparen"
		|| tok.kind === "pow_lit";
}

function startsNumericOperand(tokens: readonly RawToken[], idx: number): boolean {
	const tok = tokens[idx];
	if (!tok) return false;
	if (tok.kind === "num") return true;
	if (parseSpokenFraction(tokens, idx) !== null) return true;
	if (parseSpokenNumber(tokens, idx) !== null) return true;
	if ((tok.kind === "sym" && tok.text === "-") || wordAt(tokens, idx) === "negative") {
		const next = tokens[idx + 1];
		if (!next) return false;
		return next.kind === "num"
			|| parseSpokenFraction(tokens, idx + 1) !== null
			|| parseSpokenNumber(tokens, idx + 1) !== null;
	}
	return false;
}

function startsResultRefPhrase(tokens: readonly RawToken[], idx: number): boolean {
	for (const phrase of EXPLICIT_RESULT_PHRASES) {
		if (matchWords(tokens, idx, phrase)) return true;
	}
	const w = wordAt(tokens, idx);
	return w === "this" || w === "that";
}

const ANGLE_UNIT_WORDS: Readonly<Record<string, "deg" | "rad">> = {
	deg: "deg",
	degs: "deg",
	degree: "deg",
	degrees: "deg",
	rad: "rad",
	rads: "rad",
	radian: "rad",
	radians: "rad",
};

const INVERSE_TRIG_FUNCS = new Set<FuncName>(["asin", "acos", "atan"]);

function isInverseTrigFunc(fn: FuncName): fn is "asin" | "acos" | "atan" {
	return INVERSE_TRIG_FUNCS.has(fn);
}

const SINGLE_INVERSE_TRIG: Readonly<Record<string, "asin" | "acos" | "atan">> = {
	asin: "asin",
	arcsin: "asin",
	arcsine: "asin",
	acos: "acos",
	arccos: "acos",
	arccosine: "acos",
	atan: "atan",
	arctan: "atan",
	arctangent: "atan",
};

const BASE_TRIG_TO_INVERSE: Readonly<Record<string, "asin" | "acos" | "atan">> = {
	sin: "asin",
	sine: "asin",
	cos: "acos",
	cosine: "acos",
	tan: "atan",
	tangent: "atan",
};

/** Match an immediate `-1` exponent after a base trig name (`tan^-1`, `tan^(-1)`, `tangent to the negative one`). */
function matchNegOneExponent(tokens: readonly RawToken[], start: number): number | null {
	const first = tokens[start];
	if (!first) return null;

	if (first.kind === "sym" && first.text === "^") {
		let j = start + 1;
		const wrapped = tokens[j]?.kind === "sym" && tokens[j]?.text === "(";
		if (wrapped) j++;
		const negTok = tokens[j];
		const negW = wordAt(tokens, j);
		if (!((negTok?.kind === "sym" && negTok.text === "-") || negW === "negative" || negW === "minus")) {
			return null;
		}
		j++;
		const oneTok = tokens[j];
		if (!((oneTok?.kind === "num" && oneTok.text === "1") || wordAt(tokens, j) === "one")) {
			return null;
		}
		j++;
		if (wrapped) {
			if (!(tokens[j]?.kind === "sym" && tokens[j]?.text === ")")) return null;
			j++;
		}
		return j;
	}

	let j: number | null = null;
	if (matchWords(tokens, start, ["raised", "to", "the", "power", "of"])) j = start + 5;
	else if (matchWords(tokens, start, ["to", "the", "power", "of"])) j = start + 4;
	else if (matchWords(tokens, start, ["to", "the", "power"])) j = start + 3;
	else if (matchWords(tokens, start, ["raised", "to", "the"])) j = start + 3;
	else if (matchWords(tokens, start, ["to", "the"])) j = start + 2;
	else if (matchWords(tokens, start, ["raised", "to"])) j = start + 2;
	if (j === null) return null;

	const negTok = tokens[j];
	const negW = wordAt(tokens, j);
	if (!((negTok?.kind === "sym" && negTok.text === "-") || negW === "negative" || negW === "minus")) {
		return null;
	}
	j++;
	const oneTok = tokens[j];
	if (!((oneTok?.kind === "num" && oneTok.text === "1") || wordAt(tokens, j) === "one")) {
		return null;
	}
	j++;
	if (wordAt(tokens, j) === "power") j++;
	return j;
}

/** Guard STT homophones like "Arc 10" / "arc sign" so ordinary prose stays untouched. */
function startsInverseTrigHomophoneArg(tokens: readonly RawToken[], idx: number, allowBareRatio: boolean): boolean {
	const tok = tokens[idx];
	if (!tok) return false;
	const w = wordAt(tokens, idx);
	if (w === "of") return true;
	if (tok.kind === "sym" && (tok.text === "(" || tok.text === "[")) return true;
	if (
		matchWords(tokens, idx, ["open", "paren"])
		|| matchWords(tokens, idx, ["open", "parenthesis"])
		|| matchWords(tokens, idx, ["open", "parentheses"])
		|| matchWords(tokens, idx, ["left", "paren"])
		|| matchWords(tokens, idx, ["left", "parenthesis"])
		|| matchWords(tokens, idx, ["open", "bracket"])
		|| matchWords(tokens, idx, ["the", "quantity"])
		|| w === "quantity"
	) {
		return true;
	}
	if (!allowBareRatio) return false;
	if (startsNumericOperand(tokens, idx)) {
		const probe = (tok.kind === "sym" && tok.text === "-") || w === "negative" ? idx + 1 : idx;
		const num = parseSpokenNumber(tokens, probe);
		const after = num ? num.next : probe + 1;
		const afterTok = tokens[after];
		const afterW = wordAt(tokens, after);
		if (
			(afterTok?.kind === "sym" && afterTok.text === "/")
			|| afterW === "over"
			|| matchWords(tokens, after, ["divided", "by"])
		) {
			return true;
		}
	}
	return false;
}

/** Match spoken or typed inverse trig heads (arctan, arc tangent, Arc 10, Arch tangent, inverse sine, tan^-1, etc.). */
function tryMatchInverseTrig(
	tokens: readonly RawToken[],
	start: number,
): { fn: "asin" | "acos" | "atan"; next: number } | null {
	let i = start;
	if (wordAt(tokens, i) === "the") i++;

	const w0 = wordAt(tokens, i);
	if (!w0) return null;

	// Single-word forms: asin, arcsin, arcsine, acos, arccos, arccosine, atan, arctan, arctangent
	const single = SINGLE_INVERSE_TRIG[w0];
	if (single) {
		return { fn: single, next: wordAt(tokens, i + 1) === "of" ? i + 2 : i + 1 };
	}

	// Prefix forms: "arc/arch/ark/inverse <trig>", including hyphenated "arc-tan" and guarded STT homophones ("Arc 10", "arc sign")
	if (w0 === "arc" || w0 === "arch" || w0 === "ark" || w0 === "inverse") {
		let j = i + 1;
		let hyphenated = false;
		if (w0 !== "inverse" && tokens[j]?.kind === "sym" && tokens[j]?.text === "-" && tokens[j]?.attached) {
			hyphenated = true;
			j++;
		}
		const w1 = wordAt(tokens, j);
		const baseInv = BASE_TRIG_TO_INVERSE[w1];
		if (baseInv) {
			const k = j + 1;
			return { fn: baseInv, next: wordAt(tokens, k) === "of" ? k + 1 : k };
		}
		if (w1 === "cosign") {
			const k = j + 1;
			return { fn: "acos", next: wordAt(tokens, k) === "of" ? k + 1 : k };
		}
		if (!hyphenated && (matchWords(tokens, j, ["co", "sine"]) || matchWords(tokens, j, ["co", "sign"]))) {
			const k = j + 2;
			return { fn: "acos", next: wordAt(tokens, k) === "of" ? k + 1 : k };
		}
		if (!hyphenated && w0 !== "inverse" && ((tokens[j]?.kind === "num" && tokens[j]?.text === "10") || w1 === "ten")) {
			const k = j + 1;
			if (startsInverseTrigHomophoneArg(tokens, k, true)) {
				return { fn: "atan", next: wordAt(tokens, k) === "of" ? k + 1 : k };
			}
		}
		if (!hyphenated && w1 === "sign") {
			const k = j + 1;
			if (startsInverseTrigHomophoneArg(tokens, k, false)) {
				return { fn: "asin", next: wordAt(tokens, k) === "of" ? k + 1 : k };
			}
		}
	}

	// Postfix inverse or -1 exponent: "tan inverse", "tan^-1", "tan^(-1)", "tan⁻¹", "tangent to the negative one"
	const baseInv = BASE_TRIG_TO_INVERSE[w0];
	if (baseInv) {
		if (wordAt(tokens, i + 1) === "inverse") {
			const k = i + 2;
			return { fn: baseInv, next: wordAt(tokens, k) === "of" ? k + 1 : k };
		}
		const expEnd = matchNegOneExponent(tokens, i + 1);
		if (expEnd !== null) {
			return { fn: baseInv, next: wordAt(tokens, expEnd) === "of" ? expEnd + 1 : expEnd };
		}
	}

	return null;
}

function shouldTreatXAsMultiply(
	rawTokens: readonly RawToken[],
	idx: number,
	prev: SemToken | undefined,
	options: ParseOptions,
): boolean {
	if (!isValueSemToken(prev)) return false;
	if (startsNumericOperand(rawTokens, idx + 1)) return true;
	if (options.lastResult && startsResultRefPhrase(rawTokens, idx + 1)) return true;

	// Allow "5 x (3 + 4)" or "5 x sqrt 16" when x is not a known variable and the trailing subexpression is purely numeric
	if (
		(prev?.kind === "num" || prev?.kind === "rparen" || prev?.kind === "result_ref")
		&& !options.knownVars?.has("x")
	) {
		const next = rawTokens[idx + 1];
		const nextStartsGroupOrFunc = (next?.kind === "sym" && (next.text === "(" || next.text === "["))
			|| matchWords(rawTokens, idx + 1, ["open", "paren"])
			|| matchWords(rawTokens, idx + 1, ["open", "parenthesis"])
			|| matchWords(rawTokens, idx + 1, ["the", "quantity"])
			|| matchWords(rawTokens, idx + 1, ["square", "root"])
			|| wordAt(rawTokens, idx + 1) === "sqrt"
			|| wordAt(rawTokens, idx + 1) === "cbrt"
			|| tryMatchInverseTrig(rawTokens, idx + 1) !== null;
		if (nextStartsGroupOrFunc) {
			for (let j = idx + 1; j < rawTokens.length; j++) {
				const rt = rawTokens[j]!;
				if (rt.kind !== "word") continue;
				const low = rt.text.toLowerCase();
				if (NON_VAR_WORDS.has(low) || ONES_WORDS[low] !== undefined || TENS_WORDS[low] !== undefined || SCALE_WORDS[low] !== undefined || ORDINAL_VALUES[low] !== undefined || FRACTION_DENOM_WORDS[low] !== undefined) {
					continue;
				}
				if (lookupAtomicUnit(rt.text)) continue;
				return false;
			}
			return true;
		}
	}
	return false;
}

function toSemanticTokens(rawTokens: readonly RawToken[], options: ParseOptions): SemToken[] | null {
	const out: SemToken[] = [];
	let i = 0;

	while (i < rawTokens.length) {
		if (out.length >= MAX_TOKENS) return null;
		const t = rawTokens[i]!;

		// Symbols
		if (t.kind === "sym") {
			if (t.text === "(" || t.text === "[") { out.push({ kind: "lparen", ...(t.attached ? { attached: true } : {}) }); i++; continue; }
			if (t.text === ")" || t.text === "]") { out.push({ kind: "rparen" }); i++; continue; }
			if (t.text === "+") { out.push({ kind: "op", op: "+" }); i++; continue; }
			if (t.text === "-") { out.push({ kind: "op", op: "-" }); i++; continue; }
			if (t.text === "*") { out.push({ kind: "op", op: "*" }); i++; continue; }
			if (t.text === "/") { out.push({ kind: "op", op: "/", preferFraction: true }); i++; continue; }
			if (t.text === "^") { out.push({ kind: "op", op: "^" }); i++; continue; }
			if (t.text === "%") {
				// Attach % to previous number token
				const prev = out[out.length - 1];
				if (prev && prev.kind === "num" && !prev.unit) {
					out[out.length - 1] = { kind: "num", value: prev.value / 100 };
					i++;
					continue;
				}
				return null;
			}
			return null;
		}

		// Grouping phrases
		if (
			matchWords(rawTokens, i, ["open", "parenthesis"]) ||
			matchWords(rawTokens, i, ["open", "parentheses"]) ||
			matchWords(rawTokens, i, ["open", "paren"]) ||
			matchWords(rawTokens, i, ["left", "parenthesis"]) ||
			matchWords(rawTokens, i, ["left", "paren"]) ||
			matchWords(rawTokens, i, ["open", "bracket"])
		) {
			out.push({ kind: "lparen" });
			i += 2;
			continue;
		}
		if (
			matchWords(rawTokens, i, ["close", "parenthesis"]) ||
			matchWords(rawTokens, i, ["close", "parentheses"]) ||
			matchWords(rawTokens, i, ["close", "paren"]) ||
			matchWords(rawTokens, i, ["closed", "paren"]) ||
			matchWords(rawTokens, i, ["closed", "parenthesis"]) ||
			matchWords(rawTokens, i, ["right", "parenthesis"]) ||
			matchWords(rawTokens, i, ["right", "paren"]) ||
			matchWords(rawTokens, i, ["close", "bracket"])
		) {
			out.push({ kind: "rparen" });
			i += 2;
			continue;
		}
		if (matchWords(rawTokens, i, ["the", "quantity"])) {
			out.push({ kind: "qty_open" });
			i += 2;
			continue;
		}
		if (wordAt(rawTokens, i) === "quantity") {
			out.push({ kind: "qty_open" });
			i += 1;
			continue;
		}

		// Multi-word operators
		if (matchWords(rawTokens, i, ["all", "divided", "by"])) {
			out.push({ kind: "op", op: "all_over", preferFraction: true });
			i += 3;
			continue;
		}
		if (matchWords(rawTokens, i, ["all", "over"])) {
			out.push({ kind: "op", op: "all_over", preferFraction: true });
			i += 2;
			continue;
		}
		if (matchWords(rawTokens, i, ["divided", "by"])) {
			out.push({ kind: "op", op: "/", preferFraction: false });
			i += 2;
			continue;
		}
		if (matchWords(rawTokens, i, ["multiplied", "by"])) {
			out.push({ kind: "op", op: "*" });
			i += 2;
			continue;
		}
		if (matchWords(rawTokens, i, ["added", "to"])) {
			out.push({ kind: "op", op: "+" });
			i += 2;
			continue;
		}
		if (matchWords(rawTokens, i, ["take", "away"])) {
			out.push({ kind: "op", op: "-" });
			i += 2;
			continue;
		}
		if (
			matchWords(rawTokens, i, ["raised", "to", "the", "power", "of"]) ||
			matchWords(rawTokens, i, ["to", "the", "power", "of"])
		) {
			const len = wordAt(rawTokens, i) === "raised" ? 5 : 4;
			out.push({ kind: "op", op: "^" });
			i += len;
			continue;
		}
		if (matchWords(rawTokens, i, ["to", "the", "power"])) {
			out.push({ kind: "op", op: "^" });
			i += 3;
			continue;
		}
		if (matchWords(rawTokens, i, ["raised", "to", "the"])) {
			// Check ordinal like "raised to the fourth power"
			const ord = ORDINAL_VALUES[wordAt(rawTokens, i + 3)];
			if (ord !== undefined && wordAt(rawTokens, i + 4) === "power") {
				out.push({ kind: "pow_lit", exp: ord });
				i += 5;
				continue;
			}
			out.push({ kind: "op", op: "^" });
			i += 3;
			continue;
		}
		if (matchWords(rawTokens, i, ["raised", "to"])) {
			out.push({ kind: "op", op: "^" });
			i += 2;
			continue;
		}
		if (matchWords(rawTokens, i, ["to", "the"])) {
			const ord = ORDINAL_VALUES[wordAt(rawTokens, i + 2)];
			if (ord !== undefined && wordAt(rawTokens, i + 3) === "power") {
				out.push({ kind: "pow_lit", exp: ord });
				i += 4;
				continue;
			}
			if (ord !== undefined) {
				out.push({ kind: "pow_lit", exp: ord });
				i += 3;
				continue;
			}
			out.push({ kind: "op", op: "^" });
			i += 2;
			continue;
		}

		// Roots & functions
		if (matchWords(rawTokens, i, ["the", "square", "root", "of"])) { out.push({ kind: "func", fn: "sqrt" }); i += 4; continue; }
		if (matchWords(rawTokens, i, ["square", "root", "of"])) { out.push({ kind: "func", fn: "sqrt" }); i += 3; continue; }
		if (matchWords(rawTokens, i, ["square", "root"])) { out.push({ kind: "func", fn: "sqrt" }); i += 2; continue; }
		if (matchWords(rawTokens, i, ["the", "cube", "root", "of"])) { out.push({ kind: "func", fn: "cbrt" }); i += 4; continue; }
		if (matchWords(rawTokens, i, ["cube", "root", "of"]) || matchWords(rawTokens, i, ["cubed", "root", "of"])) {
			out.push({ kind: "func", fn: "cbrt" }); i += 3; continue;
		}
		if (matchWords(rawTokens, i, ["cube", "root"])) { out.push({ kind: "func", fn: "cbrt" }); i += 2; continue; }
		if (matchWords(rawTokens, i, ["root", "of"])) { out.push({ kind: "func", fn: "sqrt" }); i += 2; continue; }
		if (wordAt(rawTokens, i) === "sqrt" || wordAt(rawTokens, i) === "root") {
			out.push({ kind: "func", fn: "sqrt" }); i += 1; continue;
		}
		if (wordAt(rawTokens, i) === "cbrt") { out.push({ kind: "func", fn: "cbrt" }); i += 1; continue; }
		if (matchWords(rawTokens, i, ["natural", "log", "of"])) { out.push({ kind: "func", fn: "ln" }); i += 3; continue; }
		if (matchWords(rawTokens, i, ["natural", "log"])) { out.push({ kind: "func", fn: "ln" }); i += 2; continue; }
		if (matchWords(rawTokens, i, ["log", "base", "10", "of"]) || matchWords(rawTokens, i, ["log", "base", "ten", "of"])) {
			out.push({ kind: "func", fn: "log" }); i += 4; continue;
		}
		if (matchWords(rawTokens, i, ["absolute", "value", "of"])) { out.push({ kind: "func", fn: "abs" }); i += 3; continue; }

		const invTrig = tryMatchInverseTrig(rawTokens, i);
		if (invTrig) {
			out.push({ kind: "func", fn: invTrig.fn });
			i = invTrig.next;
			continue;
		}

		// Explicit output angle unit modifier for inverse trig ("in radians", "in rad", "in degrees")
		if (wordAt(rawTokens, i) === "in") {
			const angleUnit = ANGLE_UNIT_WORDS[wordAt(rawTokens, i + 1)];
			if (angleUnit) {
				out.push({ kind: "angle_unit", unit: angleUnit });
				i += 2;
				continue;
			}
		}

		const fnMap: Record<string, FuncName> = {
			sin: "sin", sine: "sin",
			cos: "cos", cosine: "cos",
			tan: "tan", tangent: "tan",
			ln: "ln", log: "log", abs: "abs",
		};
		const wLow = wordAt(rawTokens, i);
		if (fnMap[wLow]) {
			out.push({ kind: "func", fn: fnMap[wLow]! });
			i += wordAt(rawTokens, i + 1) === "of" ? 2 : 1;
			continue;
		}

		// Single-word spoken operators
		if (wLow === "plus") { out.push({ kind: "op", op: "+" }); i++; continue; }
		if (wLow === "minus" || wLow === "subtract") { out.push({ kind: "op", op: "-" }); i++; continue; }
		if (wLow === "negative") { out.push({ kind: "neg" }); i++; continue; }
		if (wLow === "times") { out.push({ kind: "op", op: "*" }); i++; continue; }
		if (wLow === "over") { out.push({ kind: "op", op: "/", preferFraction: true }); i++; continue; }
		if (wLow === "squared") { out.push({ kind: "pow_lit", exp: 2 }); i++; continue; }
		if (wLow === "cubed") { out.push({ kind: "pow_lit", exp: 3 }); i++; continue; }

		// Standalone "x" / "X" as multiplication in numeric/multiplicative context (e.g. "5 x 32", "that x 2")
		if (t.kind === "word" && (t.text === "x" || t.text === "X")) {
			if (shouldTreatXAsMultiply(rawTokens, i, out[out.length - 1], options)) {
				out.push({ kind: "op", op: "*" });
				i++;
				continue;
			}
		}

		// Explicit last-result phrases ("the previous result", "that result", "this result", etc.)
		let matchedResultPhrase = false;
		for (const phrase of EXPLICIT_RESULT_PHRASES) {
			if (matchWords(rawTokens, i, phrase)) {
				if (options.lastResult) {
					const { value, unit } = quantityToNumberUnit(options.lastResult);
					out.push({ kind: "result_ref", value, unit });
				} else {
					out.push({ kind: "result_ref", missing: true });
				}
				i += phrase.length;
				matchedResultPhrase = true;
				break;
			}
		}
		if (matchedResultPhrase) continue;

		// Bare demonstrative result reference ("this", "that") only when a prior result exists
		if (wLow === "this" || wLow === "that") {
			if (!options.lastResult) return null;
			const { value, unit } = quantityToNumberUnit(options.lastResult);
			out.push({ kind: "result_ref", value, unit });
			i++;
			continue;
		}

		// Spoken fraction literals like "one half", "a half", "three quarters", "half of"
		const frac = parseSpokenFraction(rawTokens, i);
		if (frac) {
			out.push({ kind: "frac", num: frac.num, den: frac.den });
			if (frac.hadOf) {
				out.push({ kind: "op", op: "*" });
			}
			i = frac.next;
			continue;
		}

		// Numbers (digits or spoken words) + optional percent / unit
		const num = parseSpokenNumber(rawTokens, i);
		if (num) {
			let value = num.value;
			let next = num.next;
			// Handle "25 percent of 80" or "25 percent" or "25%"
			if (wordAt(rawTokens, next) === "percent" || (rawTokens[next]?.kind === "sym" && rawTokens[next]?.text === "%")) {
				value = value / 100;
				next++;
				out.push({ kind: "num", value });
				if (wordAt(rawTokens, next) === "of") {
					out.push({ kind: "op", op: "*" });
					next++;
				}
				i = next;
				continue;
			}
			// Optional compound unit right after the number
			const unit = tryConsumeCompoundUnit(rawTokens, next, options);
			if (unit) {
				out.push({ kind: "num", value, unit: unit.spec });
				i = unit.next;
			} else {
				out.push({ kind: "num", value });
				i = next;
			}
			continue;
		}

		// Variables, physics phrases, deltas, Greek letters, subscripts, and spoken user function calls
		const variable = tryMatchVariable(rawTokens, i, options);
		if (variable) {
			let symbol = variable.symbol;
			// The Mac capitalizes the first word in a sentence, including
			// compact references such as “D1 divided by four”. An explicitly
			// defined uppercase symbol always takes priority.
			if (i === 0 && /^[A-Z]_\d+$/.test(symbol.id) && options.knownVars &&
				!options.knownVars.has(symbol.id) && options.knownVars.has(symbol.id.toLowerCase())) {
				symbol = { id: symbol.id.toLowerCase(), latex: symbol.latex.toLowerCase() };
			}
			const nextW = wordAt(rawTokens, variable.next);
			const matchedFunc = resolveKnownFuncSymbol(symbol, options);
			if (matchedFunc && (nextW === "of" || nextW === "at") && variable.next + 1 < rawTokens.length) {
				out.push({ kind: "user_fn", symbol: matchedFunc });
				i = variable.next + 1;
				continue;
			}
			// Symbolic spoken function call inside expressions even before definition: e.g. "v of t + 1", "f of x - 2"
			if (nextW === "of" && symbol.id !== "a" && symbol.id !== "I" && variable.next + 1 < rawTokens.length) {
				const argWord = exactWordAt(rawTokens, variable.next + 1);
				if (argWord && (/^[txyusnrTXY]$/.test(argWord) || /^(?:time|theta|position)$/i.test(argWord))) {
					out.push({ kind: "user_fn", symbol });
					i = variable.next + 1;
					continue;
				}
			}
			out.push({ kind: "var", symbol });
			i = variable.next;
			continue;
		}

		// Any unrecognized word -> not a valid math expression
		return null;
	}

	return out;
}

class ExprParser {
	private pos = 0;
	private depth = 0;
	private missingPrevResult = false;
	private readonly tokens: readonly SemToken[];
	private readonly options: ParseOptions;

	constructor(tokens: readonly SemToken[], options: ParseOptions = {}) {
		this.tokens = tokens;
		this.options = options;
	}

	private peek(): SemToken | undefined {
		return this.tokens[this.pos];
	}

	private consume(): SemToken {
		return this.tokens[this.pos++]!;
	}

	private enter(): void {
		this.depth++;
		if (this.depth > MAX_AST_DEPTH) {
			throw new ParseError("too_complex", "Expression is nested too deeply");
		}
	}

	private leave(): void {
		this.depth--;
	}

	parseRoot(): ExprNode {
		if (this.tokens.length === 0) {
			throw new ParseError("empty", "Empty expression");
		}
		const expr = this.parseAllOver();
		if (this.pos < this.tokens.length) {
			throw new ParseError("incomplete", "Unexpected trailing token");
		}
		if (this.missingPrevResult) {
			throw new ParseError("no_prev_result", "No previous result to reference");
		}
		return expr;
	}

	private parseAllOver(): ExprNode {
		this.enter();
		try {
			let left = this.parseAdditive();
			while (this.peek()?.kind === "op" && (this.peek() as { kind: "op"; op: string }).op === "all_over") {
				this.consume();
				const right = this.parseMultiplicative();
				left = { kind: "binary", op: "/", left, right, fraction: true };
			}
			return left;
		} finally {
			this.leave();
		}
	}

	private parseAdditive(): ExprNode {
		this.enter();
		try {
			let left = this.parseMultiplicative();
			while (true) {
				const t = this.peek();
				if (t?.kind === "op" && (t.op === "+" || t.op === "-")) {
					this.consume();
					const right = this.parseMultiplicative();
					left = { kind: "binary", op: t.op, left, right };
					continue;
				}
				break;
			}
			return left;
		} finally {
			this.leave();
		}
	}

	private canStartImplicitFactor(tok: SemToken | undefined): boolean {
		if (!tok) return false;
		return tok.kind === "var" || tok.kind === "user_fn" || tok.kind === "lparen" || tok.kind === "qty_open" || tok.kind === "func";
	}

	private parseMultiplicative(): ExprNode {
		this.enter();
		try {
			let left = this.parseUnary();
			while (true) {
				const t = this.peek();
				if (t?.kind === "op" && t.op === "*") {
					this.consume();
					const right = this.parseUnary();
					left = { kind: "binary", op: "*", left, right, implicit: false };
					continue;
				}
				if (t?.kind === "op" && t.op === "/") {
					this.consume();
					const right = this.parseUnary();
					left = { kind: "binary", op: "/", left, right, fraction: Boolean(t.preferFraction) };
					continue;
				}
				if (this.canStartImplicitFactor(t) && !isBareResultRef(left)) {
					const right = this.parseUnary();
					left = { kind: "binary", op: "*", left, right, implicit: true };
					continue;
				}
				break;
			}
			return left;
		} finally {
			this.leave();
		}
	}

	/** Parse an implicit-product factor for `the quantity ...` terms so explicit `*`/`/` and trailing outer powers close the quantity. */
	private parseQuantityTerm(allowTrailingPower: boolean): ExprNode {
		this.enter();
		try {
			let left = this.parseQuantityFactor(allowTrailingPower);
			while (this.canStartImplicitFactor(this.peek()) && !isBareResultRef(left)) {
				const right = this.parseQuantityFactor(allowTrailingPower);
				left = { kind: "binary", op: "*", left, right, implicit: true };
			}
			return left;
		} finally {
			this.leave();
		}
	}

	private parseQuantityFactor(allowTrailingPower: boolean): ExprNode {
		const t = this.peek();
		if (t && (t.kind === "neg" || (t.kind === "op" && t.op === "-"))) {
			this.consume();
			return { kind: "unary", op: "-", operand: this.parseQuantityFactor(allowTrailingPower) };
		}
		const base = this.parsePrimary();
		const next = this.peek();
		if (next && (next.kind === "pow_lit" || (next.kind === "op" && next.op === "^"))) {
			// If another +/- follows after this power (e.g. "the quantity a squared plus b squared"), keep the power inside.
			const lookAhead = next.kind === "pow_lit" ? this.tokens[this.pos + 1] : this.tokens[this.pos + 2];
			const continuesSum = lookAhead?.kind === "op" && (lookAhead.op === "+" || lookAhead.op === "-");
			if (continuesSum || allowTrailingPower) {
				return this.parsePostfixPowers(base);
			}
		}
		return base;
	}

	private parseQuantityInner(inRoot: boolean): ExprNode {
		this.enter();
		try {
			const first = this.parseQuantityTerm(inRoot);
			let left = first;
			let sawPowerInEarlierTerm = first.kind === "binary" && first.op === "^";
			while (true) {
				const t = this.peek();
				if (t?.kind === "op" && (t.op === "+" || t.op === "-")) {
					this.consume();
					const right = this.parseQuantityTerm(inRoot || sawPowerInEarlierTerm);
					if (right.kind === "binary" && right.op === "^") sawPowerInEarlierTerm = true;
					left = { kind: "binary", op: t.op, left, right };
					continue;
				}
				break;
			}
			return left;
		} finally {
			this.leave();
		}
	}

	/** Parse a compact implicit-product factor for root arguments like `sqrt 2 g h` or `sqrt 16`. */
	private parseRootArg(): ExprNode {
		this.enter();
		try {
			const next = this.peek();
			if (!next) throw new ParseError("incomplete", "Missing argument for root");
			if (next.kind === "lparen") {
				return this.parsePrimary();
			}
			if (next.kind === "qty_open") {
				this.consume();
				return { kind: "group", inner: this.parseQuantityInner(true) };
			}
			let left = this.parseUnary();
			while (this.canStartImplicitFactor(this.peek()) && !isBareResultRef(left)) {
				const right = this.parsePower();
				left = { kind: "binary", op: "*", left, right, implicit: true };
			}
			return left;
		} finally {
			this.leave();
		}
	}

	/** Parse the argument of an inverse trig call: explicit parens stay scoped; unparenthesized calls bind a full ratio/product term. */
	private parseInverseTrigArg(): ExprNode {
		const next = this.peek();
		if (!next) throw new ParseError("incomplete", "Missing argument for inverse trig function");
		if (next.kind === "lparen") {
			return this.parsePrimary();
		}
		return this.parseMultiplicative();
	}

	private parseUserFnArg(): ExprNode {
		const next = this.peek();
		if (!next) throw new ParseError("incomplete", "Missing function argument");
		if (next.kind === "lparen" || next.kind === "qty_open") {
			return this.parsePrimary();
		}
		if (next.kind === "neg" || (next.kind === "op" && next.op === "-")) {
			this.consume();
			return { kind: "unary", op: "-", operand: this.parsePrimary() };
		}
		return this.parsePrimary();
	}

	private parseUnary(): ExprNode {
		this.enter();
		try {
			const t = this.peek();
			if (!t) throw new ParseError("incomplete", "Incomplete expression");
			if (t.kind === "neg" || (t.kind === "op" && t.op === "-")) {
				this.consume();
				const operand = this.parseUnary();
				return { kind: "unary", op: "-", operand };
			}
			if (t.kind === "op" && t.op === "+") {
				this.consume();
				return this.parseUnary();
			}
			if (t.kind === "func") {
				this.consume();
				const arg = t.fn === "sqrt" || t.fn === "cbrt"
					? this.parseRootArg()
					: isInverseTrigFunc(t.fn)
						? this.parseInverseTrigArg()
						: (this.peek()?.kind === "lparen" || this.peek()?.kind === "qty_open"
							? this.parsePrimary()
							: this.parsePower());
				let angleUnit: "deg" | "rad" | undefined;
				if (isInverseTrigFunc(t.fn) && this.peek()?.kind === "angle_unit") {
					angleUnit = (this.consume() as { kind: "angle_unit"; unit: "deg" | "rad" }).unit;
				}
				let node: ExprNode = {
					kind: "call",
					fn: t.fn,
					arg,
					...(angleUnit ? { angleUnit } : {}),
				};
				// Allow postfix powers like "sin(x) squared" or "sqrt(x) squared"
				node = this.parsePostfixPowers(node);
				return node;
			}
			if (t.kind === "user_fn") {
				this.consume();
				const arg = this.parseUserFnArg();
				let node: ExprNode = { kind: "fn_call", fn: t.symbol, arg };
				node = this.parsePostfixPowers(node);
				return node;
			}
			return this.parsePower();
		} finally {
			this.leave();
		}
	}

	private parsePower(): ExprNode {
		this.enter();
		try {
			const base = this.parsePrimary();
			return this.parsePostfixPowers(base);
		} finally {
			this.leave();
		}
	}

	private parsePostfixPowers(base: ExprNode): ExprNode {
		let node = base;
		while (true) {
			const t = this.peek();
			if (t?.kind === "pow_lit") {
				this.consume();
				node = {
					kind: "binary",
					op: "^",
					left: node,
					right: { kind: "number", value: t.exp },
				};
				continue;
			}
			if (t?.kind === "op" && t.op === "^") {
				this.consume();
				const exp = this.parseUnary();
				node = { kind: "binary", op: "^", left: node, right: exp };
				continue;
			}
			break;
		}
		return node;
	}

	private parsePrimary(): ExprNode {
		this.enter();
		try {
			const t = this.peek();
			if (!t) throw new ParseError("incomplete", "Incomplete expression");

			if (t.kind === "num") {
				this.consume();
				return { kind: "number", value: t.value, unit: t.unit };
			}
			if (t.kind === "result_ref") {
				this.consume();
				if (t.missing) {
					this.missingPrevResult = true;
					return { kind: "number", value: 0, fromResultRef: true };
				}
				return { kind: "number", value: t.value!, unit: t.unit, fromResultRef: true };
			}
			if (t.kind === "frac") {
				this.consume();
				return {
					kind: "binary",
					op: "/",
					left: { kind: "number", value: t.num },
					right: { kind: "number", value: t.den },
					fraction: true,
				};
			}
			if (t.kind === "var") {
				this.consume();
				const next = this.peek();
				if (next && next.kind === "lparen") {
					const matchedFunc = resolveKnownFuncSymbol(t.symbol, this.options);
					if (matchedFunc && (next.attached || !this.options.knownVars?.has(t.symbol.id))) {
						this.consume();
						const inner = this.parseAllOver();
						if (this.peek()?.kind !== "rparen") {
							throw new ParseError("incomplete", "Unclosed parenthesis");
						}
						this.consume();
						return { kind: "fn_call", fn: matchedFunc, arg: inner };
					}
				}
				return { kind: "var", symbol: t.symbol };
			}
			if (t.kind === "lparen") {
				this.consume();
				const inner = this.parseAllOver();
				if (this.peek()?.kind !== "rparen") {
					throw new ParseError("incomplete", "Unclosed parenthesis");
				}
				this.consume();
				return { kind: "group", inner };
			}
			if (t.kind === "qty_open") {
				this.consume();
				const inner = this.parseQuantityInner(false);
				return { kind: "group", inner };
			}
			throw new ParseError("incomplete", "Unexpected token in expression");
		} finally {
			this.leave();
		}
	}
}

class ParseError extends Error {
	readonly reason: "empty" | "incomplete" | "non_math" | "too_complex" | "no_prev_result";
	constructor(reason: "empty" | "incomplete" | "non_math" | "too_complex" | "no_prev_result", message: string) {
		super(message);
		this.reason = reason;
	}
}

/** True when an AST is a bare result-reference atom ("this", "that", "the previous result") with no operators. */
export function isBareResultRef(node: ExprNode): boolean {
	if (node.kind === "group") return isBareResultRef(node.inner);
	return node.kind === "number" && Boolean(node.fromResultRef);
}

// Keep storage independent of display. The body and axis belong together
// in v_{Ax,i}, even if the learner later calls it v_i_A_x or v sub i A x.
function componentLabel(symbol: VarSymbol, input: string): VarSymbol {
	const parts = /^([vp])(?:_([if]))?_([A-D1-9])(?:_([xyz]))?$/.exec(symbol.id);
	if (!parts) return symbol;
	const [, base, state, body, axis] = parts;
	if (!state && !axis) return symbol;
	const bodyFirst = /\b[vp](?:\s+(?:sub(?:\s*script)?\s+)?|_\{?)[a-d1-9](?:[xyz])?(?:\b|_)|(?:\b[a-d]['’]s\s+)|\bm_[A-D]v_/i.test(input);
	if (!bodyFirst && !(base === "v" && axis) && !(base === "p" && !axis)) return symbol;
	return { id: symbol.id, latex: base + "_{" + body + (axis ?? "") + (state ? "," + state : "") + "}" };
}

/** Parse a spoken or symbolic math expression into a bounded AST. */
export function parseExpression(input: string, options: ParseOptions = {}): ParseResult {
	const trimmed = input.trim();
	if (!trimmed) return { ok: false, reason: "empty", message: "Empty expression" };
	if (trimmed.length > MAX_LINE_LENGTH) {
		return { ok: false, reason: "too_complex", message: "Expression exceeds maximum length" };
	}
	const pre = preprocessText(trimmed);
	const rawTokens = scanRawTokens(pre);
	if (!rawTokens) {
		return { ok: false, reason: "non_math", message: "Contains non-math characters or exceeds token limit" };
	}
	if (rawTokens.length === 0) {
		return { ok: false, reason: "empty", message: "Empty expression" };
	}
	const semTokens = toSemanticTokens(rawTokens, options);
	if (!semTokens) {
		return { ok: false, reason: "non_math", message: "Contains unrecognized words" };
	}
	if (semTokens.length === 0) {
		return { ok: false, reason: "empty", message: "Empty expression" };
	}
	for (const [i, token] of semTokens.entries()) {
		if (token.kind === "var") semTokens[i] = { ...token, symbol: componentLabel(token.symbol, trimmed) };
	}
	try {
		const parser = new ExprParser(semTokens, options);
		const ast = parser.parseRoot();
		return { ok: true, ast };
	} catch (err) {
		if (err instanceof ParseError) {
			return { ok: false, reason: err.reason, message: err.message };
		}
		return { ok: false, reason: "incomplete", message: "Incomplete expression" };
	}
}

/** Try to parse a variable/LHS target (e.g. "acceleration", "initial velocity", "v sub i", "delta v", "F_net", "x"). */
export function parseVariableTarget(input: string): VarSymbol | null {
	const trimmed = input.trim();
	if (!trimmed || trimmed.length > 120) return null;
	const pre = preprocessText(trimmed);
	const rawTokens = scanRawTokens(pre);
	if (!rawTokens || rawTokens.length === 0) return null;
	const matched = tryMatchVariable(rawTokens, 0);
	if (!matched || matched.next !== rawTokens.length) return null;
	return componentLabel(matched.symbol, trimmed);
}

/** Collect all variable IDs referenced in an AST (in left-to-right order, deduplicated). */
export function collectVarIds(node: ExprNode): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	const visit = (n: ExprNode): void => {
		switch (n.kind) {
			case "number": return;
			case "var":
				if (!seen.has(n.symbol.id)) {
					seen.add(n.symbol.id);
					out.push(n.symbol.id);
				}
				return;
			case "unary": visit(n.operand); return;
			case "binary": visit(n.left); visit(n.right); return;
			case "call": visit(n.arg); return;
			case "fn_call": visit(n.arg); return;
			case "group": visit(n.inner); return;
		}
	};
	visit(node);
	return out;
}

/** True if the AST contains at least one operator or function call (not just a bare single literal/var). */
export function hasComputationStructure(node: ExprNode): boolean {
	switch (node.kind) {
		case "number":
		case "var":
			return false;
		case "group":
			return hasComputationStructure(node.inner);
		case "unary":
			return node.operand.kind !== "number";
		case "binary":
		case "call":
		case "fn_call":
			return true;
	}
}

function unwrapGroup(node: ExprNode): ExprNode {
	return node.kind === "group" ? unwrapGroup(node.inner) : node;
}

function isTallLatex(latex: string): boolean {
	return latex.includes("\\frac{") || latex.includes("\\sqrt");
}

function wrapParens(latex: string): string {
	return isTallLatex(latex) ? `\\left(${latex}\\right)` : `(${latex})`;
}

function isSimpleNumericFraction(node: ExprNode): boolean {
	return node.kind === "binary" && node.op === "/" && node.fraction === true
		&& node.left.kind === "number" && !node.left.unit
		&& node.right.kind === "number" && !node.right.unit;
}

function nodeHasUnitOrIsSubstituted(
	node: ExprNode,
	subst?: ReadonlyMap<string, Quantity>,
	fnSubst?: ReadonlyMap<ExprNode, Quantity>,
): boolean {
	if (node.kind === "number") return Boolean(node.unit);
	if (node.kind === "var") return Boolean(subst && subst.has(node.symbol.id));
	if (node.kind === "fn_call") return Boolean(fnSubst && fnSubst.has(node));
	return false;
}

/** Render an AST as KaTeX LaTeX. When `subst` / `fnSubst` are provided, variables / function calls are replaced with their formatted values. */
export function formatExprLatex(
	node: ExprNode,
	subst?: ReadonlyMap<string, Quantity>,
	fnSubst?: ReadonlyMap<ExprNode, Quantity>,
): string {
	switch (node.kind) {
		case "number":
			return formatValueWithUnitLatex(node.value, node.unit);
		case "var": {
			if (subst) {
				const q = subst.get(node.symbol.id);
				if (q) return formatQuantityLatex(q, node.symbol.id);
			}
			return node.symbol.latex;
		}
		case "group": {
			const inner = formatExprLatex(node.inner, subst, fnSubst);
			return wrapParens(inner);
		}
		case "unary": {
			const inner = formatExprLatex(node.operand, subst, fnSubst);
			const needsParens = node.operand.kind === "binary" && (node.operand.op === "+" || node.operand.op === "-")
				|| inner.startsWith("-");
			return needsParens ? `-${wrapParens(inner)}` : `-${inner}`;
		}
		case "call": {
			const innerNode = unwrapGroup(node.arg);
			const argLatex = isInverseTrigFunc(node.fn) && innerNode.kind === "binary" && innerNode.op === "/"
				? `\\frac{${formatExprLatex(unwrapGroup(innerNode.left), subst, fnSubst)}}{${formatExprLatex(unwrapGroup(innerNode.right), subst, fnSubst)}}`
				: formatExprLatex(innerNode, subst, fnSubst);
			if (node.fn === "sqrt") return `\\sqrt{${argLatex}}`;
			if (node.fn === "cbrt") return `\\sqrt[3]{${argLatex}}`;
			if (node.fn === "abs") return `\\left|${argLatex}\\right|`;
			const fnLatex = node.fn === "asin" ? "arcsin"
				: node.fn === "acos" ? "arccos"
				: node.fn === "atan" ? "arctan"
				: node.fn;
			return `\\${fnLatex}${wrapParens(argLatex)}`;
		}
		case "fn_call": {
			if (fnSubst) {
				const q = fnSubst.get(node);
				if (q) return formatQuantityLatex(q, node.fn.id);
			}
			const innerNode = unwrapGroup(node.arg);
			const argLatex = formatExprLatex(innerNode, subst, fnSubst);
			return `${node.fn.latex}${wrapParens(argLatex)}`;
		}
		case "binary": {
			if (node.op === "/") {
				if (node.fraction) {
					const num = formatExprLatex(unwrapGroup(node.left), subst, fnSubst);
					const den = formatExprLatex(unwrapGroup(node.right), subst, fnSubst);
					return `\\frac{${num}}{${den}}`;
				}
				const l = formatChildForMulDiv(node.left, subst, fnSubst, false);
				const r = formatChildForMulDiv(node.right, subst, fnSubst, true);
				return `${l} \\div ${r}`;
			}
			if (node.op === "+") {
				const l = formatExprLatex(node.left, subst, fnSubst);
				const r = formatExprLatex(node.right, subst, fnSubst);
				return `${l} + ${r}`;
			}
			if (node.op === "-") {
				const l = formatExprLatex(node.left, subst, fnSubst);
				const rNode = node.right;
				const rRaw = formatExprLatex(rNode, subst, fnSubst);
				const needsParens = (rNode.kind === "binary" && (rNode.op === "+" || rNode.op === "-"))
					|| (rNode.kind !== "group" && rRaw.startsWith("-"));
				return `${l} - ${needsParens ? wrapParens(rRaw) : rRaw}`;
			}
			if (node.op === "*") {
				const l = formatChildForMulDiv(node.left, subst, fnSubst, false);
				const r = formatChildForMulDiv(node.right, subst, fnSubst, false);
				const rightStartsNumber = /^[0-9-]/.test(r);
				// Keep a puck's mass and velocity together as one term, as in
				// m_A v_{Ax,i}. Numerical substitutions retain the product dot.
				const momentumTerm = node.left.kind === "var" && node.right.kind === "var"
					&& /^m_[A-D]$/.test(node.left.symbol.id)
					&& /^v_(?:[if]_)?([A-D])(?:_[xyz])?$/.exec(node.right.symbol.id)?.[1] === node.left.symbol.id.slice(2);
				const useImplicit = (node.implicit || momentumTerm)
					&& !rightStartsNumber
					&& !nodeHasUnitOrIsSubstituted(node.left, subst, fnSubst)
					&& !nodeHasUnitOrIsSubstituted(node.right, subst, fnSubst)
					&& (node.left.kind === "number" || node.left.kind === "var" || isSimpleNumericFraction(node.left) || node.left.kind === "group" || node.left.kind === "binary");
				if (useImplicit && !subst && !fnSubst) {
					return `${l} ${r}`;
				}
				return `${l} \\cdot ${r}`;
			}
			// node.op === "^"
			const baseRaw = formatExprLatex(node.left, subst, fnSubst);
			const expRaw = formatExprLatex(unwrapGroup(node.right), subst, fnSubst);
			const needsBaseParens = node.left.kind !== "group" && (
				node.left.kind === "binary"
				|| node.left.kind === "unary"
				|| baseRaw.startsWith("-")
				|| baseRaw.includes("\\text{")
				|| baseRaw.includes("^")
			);
			const base = needsBaseParens ? wrapParens(baseRaw) : baseRaw;
			const exp = expRaw.length === 1 && /[0-9a-zA-Z]/.test(expRaw) ? expRaw : `{${expRaw}}`;
			return `${base}^${exp}`;
		}
	}
}

function formatChildForMulDiv(
	node: ExprNode,
	subst: ReadonlyMap<string, Quantity> | undefined,
	fnSubst: ReadonlyMap<ExprNode, Quantity> | undefined,
	isDivisor: boolean,
): string {
	const raw = formatExprLatex(node, subst, fnSubst);
	if (node.kind === "group") return raw;
	if (node.kind === "binary" && (node.op === "+" || node.op === "-")) {
		return wrapParens(raw);
	}
	if (isDivisor && node.kind === "binary" && (node.op === "*" || node.op === "/")) {
		return wrapParens(raw);
	}
	return raw;
}
