/**
 * Bounded, deterministic normalizer for spoken and typed physics component variable names
 * (velocity, momentum, and object masses with initial/final state, object A–D / 1–9, and x/y/z axis)
 * plus Apple dictation word-decimal numbers (e.g. "one.3397" -> "1.3397").
 *
 * Emits canonical underscore-separated symbols (e.g. `p_f_B_x`, `v_f_B`, `v_i_A_y`, `m_A`)
 * recognized directly by `parseDirectSymbol` in `lexicon.ts`.
 */

const MAX_NORMALIZE_LENGTH = 2000;

type BaseSymbol = "v" | "p" | "m";
type StateCode = "i" | "f";
type AxisCode = "x" | "y" | "z";

interface ComponentParts {
	state?: StateCode;
	object?: string;
	axis?: AxisCode;
}

const TENS_WORD_VALUES: Readonly<Record<string, number>> = {
	twenty: 20,
	thirty: 30,
	forty: 40,
	fifty: 50,
	sixty: 60,
	seventy: 70,
	eighty: 80,
	ninety: 90,
};

const SIMPLE_WORD_VALUES: Readonly<Record<string, number>> = {
	zero: 0,
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10,
	eleven: 11,
	twelve: 12,
	thirteen: 13,
	fourteen: 14,
	fifteen: 15,
	sixteen: 16,
	seventeen: 17,
	eighteen: 18,
	nineteen: 19,
	...TENS_WORD_VALUES,
};

const OBJECT_WORD_DIGITS: Readonly<Record<string, string>> = {
	one: "1",
	two: "2",
	three: "3",
	four: "4",
};

/** Words that legitimately follow a variable/object symbol in math or dictation clauses. */
const MATH_CONTINUATOR_WORDS = new Set([
	"x", "y", "z", "in", "along", "sub", "subscript",
	"equals", "equal", "is", "plus", "minus", "times", "multiplied", "divided", "over", "all",
	"squared", "cubed", "to", "raised", "per", "direction", "axis", "component",
	"sin", "sine", "cos", "cosine", "tan", "tangent", "sqrt", "cbrt", "square", "cube", "root",
	"close", "closed", "right", "i", "eye", "j", "jay", "hat", "have", "had", "hap",
	"and", "or", "because", "since", "so", "where", "which", "then", "at", "when", "with", "for",
]);

const COMPOUND_WORD_DECIMAL_RE =
	/(?<![A-Za-z0-9_.])(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:-| )(one|two|three|four|five|six|seven|eight|nine)\.(\d+)/gi;

const SINGLE_WORD_DECIMAL_RE =
	/(?<![A-Za-z0-9_.])(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\.(\d+)/gi;

const BRACED_COMPONENT_RE = /(?<![A-Za-z0-9_])([vVpP])_\{([A-Za-z0-9,\s_]{1,20})\}/g;

const UNDERSCORE_COMPONENT_RE = /(?<![A-Za-z0-9_])([vVpP])_([A-Za-z0-9_]{2,12})(?![A-Za-z0-9_])/g;

const COMPACT_NO_UNDERSCORE_RE =
	/(?<![A-Za-z0-9_])(?:([vVpP])([if])([A-D])([xyzXYZ])?|([vVpP])f([ab])([xyz])?|([vV])i([ab])([xyz])|([pP])f([xyz])|([vV])([if])([xyz]))(?![A-Za-z0-9_])/g;

const POSSESSIVE_COMPONENT_RE =
	/\b(?:the\s+)?(?:puck|cart|ball|block|object|particle|body|glider)\s+([A-Da-d]|[1-9]|one|two|three|four)(?:['’]s)?\s+(?:(?:([xyz])\s*[- ]?component\s+of\s+(?:the\s+)?(?:(initial|starting|final|ending)\s+)?(velocity|momentum))|(?:(initial|starting|final|ending)\s+)?(?:([xyz])(?:\s*-\s*|\s+))?(velocity|momentum)(?:(\s*,\s*(?:sub(?:\s*script)?\s+)?|\s+(?:in|along)(?:\s+the)?\s+|\s+sub(?:\s*script)?\s+|\s+)([xyz])(\s*[- ]?(?:direction|axis|component))?)?|(mass))\b/gi;

const AXIS_BEFORE_QTY_RE =
	/\b(?:the\s+)?(?:(initial|starting|final|ending)\s+([xyz])(?:\s*-\s*|\s+)|([xyz])\s+(initial|starting|final|ending)\s+|(?<![0-9]\s)(?:([xyz])\s*-\s*|([xyz])\s+))(velocity|momentum)(?:\s+(?:of|for)\s+(?:the\s+)?(?:(sub(?:\s*script)?)\s+)?(?:(puck|cart|ball|block|object|particle|body|glider)\s+)?([A-Da-d]|[1-9]|one|two|three|four)\b|\s+sub(?:\s*script)?\s+([A-Da-d])\b)?/gi;

const SPOKEN_PHRASE_COMPONENT_RE =
	/\b(?:the\s+)?(?:(initial|starting|final|ending)\s+)?(velocity|momentum)(?:\s+(?:in|along)(?:\s+the)?\s+([xyz])(?:\s*[- ]?(?:direction|axis|component))?)?(?:\s+(?:of|for)\s+(?:the\s+)?(?:(sub(?:\s*script)?)\s+)?(?:(puck|cart|ball|block|object|particle|body|glider)\s+)?([A-Da-d]|[1-9]|one|two|three|four)\b|\s*,?\s*(sub(?:\s*script)?)\s+(?:(?:(initial|starting|final|ending|[if])\s*,?\s*(?:sub(?:\s*script)?\s+)?)?(?:(puck|cart|ball|block|object|particle|body|glider)\s+)?([A-Da-d])\b|([xyz])\b)|\s*\(([A-Da-d])\)|\s*(?:,\s*|\s+)([abAB])\b)?(?:(\s*,\s*(?:sub(?:\s*script)?\s+)?|\s+(?:in|along)(?:\s+the)?\s+|\s+sub(?:\s*script)?\s+|\s+)([xyz])(\s*[- ]?(?:direction|axis|component))?\b)?/gi;

const SPOKEN_MASS_RE =
	/\b(?:the\s+)?mass\s+(?:of|for)\s+(?:the\s+)?(?:(?:(sub(?:\s*script)?)\s+)?(?:(puck|cart|ball|block|object|particle|body|glider)\s+)([A-Da-d]|[1-9]|one|two|three|four)|(sub(?:\s*script)?)\s+([A-Da-d]))\b/gi;

const SUBSCRIPT_ATOM =
	"(?:initial|final|[if][A-Da-d1-9][xyz]|[A-Da-d][if][xyz]|[A-Da-d][xyz][if]|[if][A-Da-d1-9]|[A-Da-d][if]|[if][xyz]|[xyz][if]|[A-Da-d][xyz]|[if]|[A-Da-d1-9]|[xyz])";

const SYMBOL_SUBSCRIPT_CHAIN_RE = new RegExp(
	`(?<![A-Za-z0-9_])([vVpP])(?:\\s*,\\s*|\\s+)sub(?:\\s*script)?\\s+(${SUBSCRIPT_ATOM}(?:\\s*(?:,\\s*|\\s+)(?:sub(?:\\s*script)?\\s+)?${SUBSCRIPT_ATOM}){0,2})(?![A-Za-z0-9_])`,
	"gi",
);

const SYMBOL_STATE_COMPONENT_RE =
	/(?<![A-Za-z0-9_])(?:([vVpP])_([if])|([vV])([if])|([pP])(f)|([vVpP])\s+(initial|final|[if]))(?:\s+(?:of|for)\s+(?:the\s+)?(?:(sub(?:\s*script)?)\s+)?(?:(puck|cart|ball|block|object|particle|body|glider)\s+)?([A-Da-d]|[1-9]|one|two|three|four)\b|\s*,?\s*(sub(?:\s*script)?)\s+(?:(puck|cart|ball|block|object|particle|body|glider)\s+)?([A-Da-d]|[xyz])\b|\s*\(([A-Da-d])\)|\s*(?:,\s*|\s+)([A-Da-d])\b)?(?:(\s*,\s*(?:sub(?:\s*script)?\s+)?|\s+(?:in|along)(?:\s+the)?\s+|\s+sub(?:\s*script)?\s+|\s+)([xyz])(\s*[- ]?(?:direction|axis|component))?\b)?(?![A-Za-z0-9_])/gi;

const SYMBOL_REVERSED_4_RE =
	/(?<![A-Za-z0-9_])([vVpP])\s+([A-Da-d])\s+([if])\s+([xyz])(?![A-Za-z0-9_])/gi;

const CANONICAL_TRAILING_AXIS_RE =
	/(?<![A-Za-z0-9_])([vp]_(?:[if]_[A-D1-9]|[if]|[A-D1-9]))(\s*,\s*(?:sub(?:\s*script)?\s+)?|\s+(?:in|along)(?:\s+the)?\s+|\s+sub(?:\s*script)?\s+|\s+)([xyz])(\s*[- ]?(?:direction|axis|component))?(?![A-Za-z0-9_])/gi;

const AXIS_COMPONENT_OF_RE =
	/\b(?:the\s+)?([xyz])\s*[- ]?component\s+of\s+(?:the\s+)?(?:([vp](?:_[if])?(?:_[A-D1-9])?)|(?:(initial|starting|final|ending)\s+)?(velocity|momentum))(?!\s+of\b)(?![A-Za-z0-9_])/gi;

const BARE_STATE_PAIR_RE =
	/(?<![A-Za-z0-9_])([vVpP])\s+([ifIF])(?![A-Za-z0-9_])/g;

function buildCanonicalSymbol(
	base: BaseSymbol,
	state?: StateCode,
	object?: string,
	axis?: AxisCode,
): string {
	const parts: string[] = [base];
	if (state) parts.push(state);
	if (object) parts.push(object.toUpperCase());
	if (axis) parts.push(axis.toLowerCase());
	return parts.join("_");
}

function toStateCode(raw?: string): StateCode | undefined {
	if (!raw) return undefined;
	const low = raw.toLowerCase();
	if (low === "i" || low === "initial" || low === "starting") return "i";
	if (low === "f" || low === "final" || low === "ending") return "f";
	return undefined;
}

function toBaseSymbol(raw: string): "v" | "p" {
	const low = raw.toLowerCase();
	return low === "v" || low === "velocity" ? "v" : "p";
}

function toObjectCode(raw?: string): string | undefined {
	if (!raw) return undefined;
	const low = raw.toLowerCase();
	if (OBJECT_WORD_DIGITS[low]) return OBJECT_WORD_DIGITS[low];
	if (/^[1-9]$/.test(raw)) return raw;
	if (/^[A-Da-d]$/.test(raw)) return raw.toUpperCase();
	return undefined;
}

function toAxisCode(raw?: string): AxisCode | undefined {
	if (!raw) return undefined;
	const low = raw.toLowerCase();
	if (low === "x" || low === "y" || low === "z") return low;
	return undefined;
}

/** True when a trailing word after a bare lowercase `a` looks like an ordinary English word (e.g. "of a car"). */
function isEnglishArticleA(rawObj: string, hasExplicitMarker: boolean, after: string): boolean {
	if (hasExplicitMarker || rawObj !== "a") return false;
	const nextWord = /^\s+([A-Za-z]+)/.exec(after);
	if (!nextWord) return false;
	return !MATH_CONTINUATOR_WORDS.has(nextWord[1]!.toLowerCase());
}

/** True when a bare space-separated `x` is actually a multiplication operator (e.g. "v_f_B x 2", "v_f_B x (3 + 4)"). */
function isBareMultiplyX(sep: string, rawAxis: string, trail: string | undefined, after: string): boolean {
	if (rawAxis.toLowerCase() !== "x") return false;
	if (trail && trail.trim().length > 0) return false;
	if (!/^\s+$/.test(sep)) return false;
	return /^\s*(?:\d|\.\d|\(|\[|(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|negative)\b)/i.test(after);
}

/** True when uppercase `I` looks like the English pronoun ("I think") or basis vector ("i hat"). */
function isNonStateI(rawState: string, after: string): boolean {
	if (/^\s*[- ]?(?:hat|have|had|hap)\b/i.test(after)) return true;
	if (rawState === "I") {
		const nextWord = /^\s+([A-Za-z]+)/.exec(after);
		if (nextWord && !MATH_CONTINUATOR_WORDS.has(nextWord[1]!.toLowerCase())) {
			return true;
		}
	}
	return false;
}

function parseCompactSubscriptToken(tok: string, allowSingle: boolean): ComponentParts | null {
	if (tok === "idx") return null;

	// 3-char packed: fBx, iAy, Bfx, f1x
	const objectFirst = /^([A-D])?([xyz])([if])$/i.exec(tok);
	if (objectFirst) return {
		object: toObjectCode(objectFirst[1]), axis: toAxisCode(objectFirst[2]), state: toStateCode(objectFirst[3]),
	};
	let m = /^([if])([A-Da-d1-9])([xyz])$/i.exec(tok);
	if (m) {
		return {
			state: toStateCode(m[1]),
			object: toObjectCode(m[2]),
			axis: toAxisCode(m[3]),
		};
	}
	m = /^([A-Da-d])([if])([xyz])$/i.exec(tok);
	if (m) {
		return {
			state: toStateCode(m[2]),
			object: toObjectCode(m[1]),
			axis: toAxisCode(m[3]),
		};
	}

	// 2-char packed: fB, Bf, fx, Bx, f1
	m = /^([if])([A-Da-d])$/i.exec(tok);
	if (m) return { state: toStateCode(m[1]), object: toObjectCode(m[2]) };

	m = /^([A-Da-d])([if])$/i.exec(tok);
	if (m) return { state: toStateCode(m[2]), object: toObjectCode(m[1]) };

	m = /^([if])([xyz])$/i.exec(tok);
	if (m) return { state: toStateCode(m[1]), axis: toAxisCode(m[2]) };

	m = /^([A-Da-d])([xyz])$/i.exec(tok);
	if (m) return { object: toObjectCode(m[1]), axis: toAxisCode(m[2]) };

	m = /^([if])([1-9])$/i.exec(tok);
	if (m) return { state: toStateCode(m[1]), object: m[2] };

	if (allowSingle) {
		if (/^[if]$/i.test(tok)) return { state: toStateCode(tok) };
		if (/^[xyz]$/i.test(tok)) return { axis: toAxisCode(tok) };
		if (/^[A-D]$/.test(tok)) return { object: tok };
	}

	return null;
}

function parseComponentSubscriptSpec(raw: string, allowSingle: boolean): ComponentParts | null {
	const rawParts = raw.split(/[\s,_]+/).filter(Boolean);
	if (rawParts.length === 0 || rawParts.length > 3) return null;

	if (rawParts.length === 1) {
		return parseCompactSubscriptToken(rawParts[0]!, allowSingle);
	}

	const result: ComponentParts = {};
	for (const part of rawParts) {
		const low = part.toLowerCase();
		if (low === "i" || low === "initial" || low === "f" || low === "final") {
			if (result.state) return null;
			result.state = toStateCode(low);
			continue;
		}
		if (low === "x" || low === "y" || low === "z") {
			if (result.axis) return null;
			result.axis = low;
			continue;
		}
		if (/^[A-Da-d]$/.test(part) || /^[1-9]$/.test(part)) {
			if (result.object) return null;
			result.object = part.toUpperCase();
			continue;
		}
		// Allow one 2-char packed segment inside a multi-part spec (e.g. f_Bx, fB_x)
		const packed = parseCompactSubscriptToken(part, false);
		if (!packed) return null;
		if (packed.state) {
			if (result.state) return null;
			result.state = packed.state;
		}
		if (packed.object) {
			if (result.object) return null;
			result.object = packed.object;
		}
		if (packed.axis) {
			if (result.axis) return null;
			result.axis = packed.axis;
		}
	}

	const slotCount = Number(Boolean(result.state)) + Number(Boolean(result.object)) + Number(Boolean(result.axis));
	if (slotCount < (allowSingle ? 1 : 2)) return null;
	if (!result.state && !result.axis && result.object && /^[1-9]$/.test(result.object)) return null;
	return result;
}

function countSlots(parts: ComponentParts): number {
	return Number(Boolean(parts.state)) + Number(Boolean(parts.object)) + Number(Boolean(parts.axis));
}

function normalizeWordDecimals(text: string): string {
	let s = text.replace(COMPOUND_WORD_DECIMAL_RE, (_, tens: string, ones: string, frac: string) => {
		const val = TENS_WORD_VALUES[tens.toLowerCase()]! + SIMPLE_WORD_VALUES[ones.toLowerCase()]!;
		return `${val}.${frac}`;
	});
	s = s.replace(SINGLE_WORD_DECIMAL_RE, (_, word: string, frac: string) => {
		const val = SIMPLE_WORD_VALUES[word.toLowerCase()]!;
		return `${val}.${frac}`;
	});
	return s;
}

// Read the tutor's notation from left to right. Use the same IDs as
// "initial x velocity of puck A", including when the label is edited later.
function componentShorthand(input: string): string {
	return input
		.replace(/\bm_\{([A-D])\}/g, "m_$1")
		.replace(/\b(m_[A-D])(?=v_)/g, "$1 ")
		.replace(/\b([mvpk])\s*,?\s+sub(?:\s*script)?\s*,?\s+/gi, "$1 sub ")
		.replace(/\b([vp] sub [a-d](?:[ ,]*[xyz])?)\s+comma\s+(?=(?:[if]|initial|final)\b)/gi, "$1, ")
		.replace(/\b(?:m|mass) sub ([a-d])\b/gi, (_, obj: string) => "m_" + obj.toUpperCase())
		.replace(/\b(?:the )?mass (?:of |for )?([a-d])(?=\s*(?:$|[=+×*/÷,.)\]-]|(?:close[ds]?|right) (?:parenthes[ie]s|parens?|brackets?)\b|times\b|plus\b|minus\b|divided by\b|over\b|is\b|equals?\b|v\b))/gi,
			(whole, obj: string) => obj === "a" && !/\b(?:of|for)\b/i.test(whole) ? whole : "m_" + obj.toUpperCase())
		.replace(/\b[mM] ([A-D]) (?=(?:times )?[vV] (?:sub )?[A-D])/g, "m_$1 ")
		// "A's mass", "B’s final x velocity". Preserve an existing noun.
		.replace(/\b([A-D])['’]s (?=(?:(?:initial|final) )?(?:[xyz][- ])?(?:velocity|momentum|mass)\b)/gi,
			(whole, obj: string, pos: number, all: string) =>
				/\b(?:puck|cart|ball|block|object|particle|body|glider)\s+$/i.test(all.slice(0, pos)) ? whole : "object " + obj + "'s ")
		.replace(/\b([vp] sub [a-d](?:[ ,]*[xyz])?)[ ,]+(initial|final)ly\b/gi, "$1 $2")
		.replace(/\b([vVpP]) ([A-D])\s*([xyzXYZ])\b(?!\s*(?:\d|[.(]))/g, "$1 sub $2 $3")
		.replace(/\b(?:k|kinetic energy) (?:sub )?(initial|final)\b|\bk sub ([if])\b/gi,
			(_, state: string, letter: string) => "K_" + (state || letter)[0]!.toLowerCase());
}

/**
 * Normalize spoken and typed physics component variable names and Apple word-decimal numbers
 * into canonical symbols supported by `parseDirectSymbol` (e.g. `p_f_B_x`, `v_f_B`, `1.3397`).
 */
export function normalizeComponentNames(text: string): string {
	if (!text || text.length > MAX_NORMALIZE_LENGTH) return text;

	// 1. Apple dictation mixed word-decimal numbers ("one.3397" -> "1.3397")
	let s = componentShorthand(normalizeWordDecimals(text));

	// 2. Typed LaTeX braced component subscripts (e.g. "p_{f,B,x}" -> "p_f_B_x", "v_{f,B}" -> "v_f_B")
	s = s.replace(BRACED_COMPONENT_RE, (whole, baseRaw: string, inner: string) => {
		const isUpperBase = baseRaw === "V" || baseRaw === "P";
		const parts = parseComponentSubscriptSpec(inner, !isUpperBase);
		if (!parts) return whole;
		if (isUpperBase && countSlots(parts) < 2 && !parts.state) return whole;
		return buildCanonicalSymbol(toBaseSymbol(baseRaw), parts.state, parts.object, parts.axis);
	});

	// 3. Underscore-packed component subscripts (e.g. "v_fBx" -> "v_f_B_x", "p_f_B_x" -> "p_f_B_x")
	s = s.replace(UNDERSCORE_COMPONENT_RE, (whole, baseRaw: string, subRaw: string) => {
		const isUpperBase = baseRaw === "V" || baseRaw === "P";
		const parts = parseComponentSubscriptSpec(subRaw, false);
		if (!parts) return whole;
		if (isUpperBase && countSlots(parts) < 2) return whole;
		return buildCanonicalSymbol(toBaseSymbol(baseRaw), parts.state, parts.object, parts.axis);
	});

	// 4. Compact no-underscore forms (e.g. "vfBx", "pfBx", "vfB", "viA", "vfx", "pfx")
	//    Never touches "pi", "via", "vid", "pic", "pix".
	s = s.replace(COMPACT_NO_UNDERSCORE_RE, (
		_whole,
		b1?: string, st1?: string, obj1?: string, ax1?: string,
		b2?: string, obj2?: string, ax2?: string,
		b3?: string, obj3?: string, ax3?: string,
		b4?: string, ax4?: string,
		b5?: string, st5?: string, ax5?: string,
	) => {
		if (b1) return buildCanonicalSymbol(toBaseSymbol(b1), toStateCode(st1), toObjectCode(obj1), toAxisCode(ax1));
		if (b2) return buildCanonicalSymbol(toBaseSymbol(b2), "f", toObjectCode(obj2), toAxisCode(ax2));
		if (b3) return buildCanonicalSymbol(toBaseSymbol(b3), "i", toObjectCode(obj3), toAxisCode(ax3));
		if (b4) return buildCanonicalSymbol(toBaseSymbol(b4), "f", undefined, toAxisCode(ax4));
		return buildCanonicalSymbol(toBaseSymbol(b5!), toStateCode(st5), undefined, toAxisCode(ax5));
	});

	// 5. Object-first / possessive forms ("puck B's final momentum in the x direction", "puck A final velocity")
	s = s.replace(POSSESSIVE_COMPONENT_RE, (
		whole,
		rawObj: string,
		compAxis?: string, compState?: string, compQty?: string,
		state?: string, preAxis?: string, qty?: string, postAxisSep?: string, postAxis?: string, postAxisTrail?: string,
		massWord?: string,
		offset?: number,
		full?: string,
	) => {
		const obj = toObjectCode(rawObj);
		if (!obj) return whole;
		if (massWord) return buildCanonicalSymbol("m", undefined, obj);
		if (compQty) {
			return buildCanonicalSymbol(toBaseSymbol(compQty), toStateCode(compState), obj, toAxisCode(compAxis));
		}
		if (qty) {
			const after = full ? full.slice((offset ?? 0) + whole.length) : "";
			let axis = toAxisCode(preAxis);
			let axisSuffixKept = "";
			if (!axis && postAxis && postAxisSep) {
				if (isBareMultiplyX(postAxisSep, postAxis, postAxisTrail, after)) {
					axisSuffixKept = `${postAxisSep}${postAxis}${postAxisTrail ?? ""}`;
				} else {
					axis = toAxisCode(postAxis);
				}
			}
			return buildCanonicalSymbol(toBaseSymbol(qty), toStateCode(state), obj, axis) + axisSuffixKept;
		}
		return whole;
	});

	// 6. Axis-before-quantity forms ("final x momentum of puck B", "initial y velocity of A", "x-velocity")
	s = s.replace(AXIS_BEFORE_QTY_RE, (
		whole,
		stBefore?: string, axAfterSt?: string,
		axBeforeSt?: string, stAfterAx?: string,
		axHyphen?: string, axBare?: string,
		qty?: string,
		ofSub?: string, ofNoun?: string, ofObj?: string,
		directSubObj?: string,
		offset?: number,
		full?: string,
	) => {
		if (!qty) return whole;
		const state = toStateCode(stBefore ?? stAfterAx);
		const axis = toAxisCode(axAfterSt ?? axBeforeSt ?? axHyphen ?? axBare);
		if (!axis) return whole;

		const rawObj = ofObj ?? directSubObj;
		const hasExplicitObjMarker = Boolean(ofSub || ofNoun || directSubObj);
		const after = full ? full.slice((offset ?? 0) + whole.length) : "";
		let obj: string | undefined;
		if (rawObj) {
			if (!ofNoun && !/^[A-Da-d]$/.test(rawObj)) return whole;
			if (isEnglishArticleA(rawObj, hasExplicitObjMarker, after)) return whole;
			obj = toObjectCode(rawObj);
		}
		// For bare "x velocity" without state, hyphen, or object, avoid colliding with algebraic products
		if (axBare && !state && !obj) {
			const before = full ? full.slice(0, offset ?? 0) : "";
			if (/[A-Za-z0-9)\]]\s+$/.test(before) && !/\b(?:the|equals?|is|find|calculate|compute|evaluate|what(?:'s|\s+is)|plus|minus|times|over|by|of)\s+$/i.test(before)) {
				return whole;
			}
		}
		return buildCanonicalSymbol(toBaseSymbol(qty), state, obj, axis);
	});

	// 7. Spoken physics phrases ("Final momentum of subscript B, X", "final velocity of B",
	//    "initial velocity of puck A in the y direction", "final momentum of puck B")
	s = s.replace(SPOKEN_PHRASE_COMPONENT_RE, (
		whole,
		rawState?: string,
		rawQty?: string,
		preAxis?: string,
		ofSub?: string,
		ofNoun?: string,
		ofObj?: string,
		directSub?: string,
		directSubState?: string,
		directSubNoun?: string,
		directSubObj?: string,
		directSubAxis?: string,
		parenObj?: string,
		bareObj?: string,
		postAxisSep?: string,
		postAxis?: string,
		postAxisTrail?: string,
		offset?: number,
		full?: string,
	) => {
		if (!rawQty) return whole;
		const base = toBaseSymbol(rawQty);
		const state = toStateCode(rawState ?? directSubState);
		const after = full ? full.slice((offset ?? 0) + whole.length) : "";

		let rawObj: string | undefined;
		let hasExplicitObjMarker = false;
		let usedOfBare = false;

		if (ofObj !== undefined) {
			if (!ofNoun && !/^[A-Da-d]$/.test(ofObj)) return whole;
			rawObj = ofObj;
			hasExplicitObjMarker = Boolean(ofSub || ofNoun);
			usedOfBare = !hasExplicitObjMarker;
		} else if (directSubObj !== undefined) {
			rawObj = directSubObj;
			hasExplicitObjMarker = true;
		} else if (parenObj !== undefined) {
			if (!state) return whole; // Preserve user functions like velocity(A) / v(t)
			rawObj = parenObj;
			hasExplicitObjMarker = true;
		} else if (bareObj !== undefined) {
			if (!state) return whole; // Only state-qualified velocity/momentum takes bare adjacent A/B
			rawObj = bareObj;
		}

		let axis = toAxisCode(preAxis ?? directSubAxis);
		let axisSuffixKept = "";
		if (!axis && postAxis && postAxisSep) {
			if (isBareMultiplyX(postAxisSep, postAxis, postAxisTrail, after)) {
				axisSuffixKept = `${postAxisSep}${postAxis}${postAxisTrail ?? ""}`;
			} else {
				axis = toAxisCode(postAxis);
			}
		}

		if (rawObj && isEnglishArticleA(rawObj, hasExplicitObjMarker, axis ? "" : after)) {
			return whole;
		}

		const obj = toObjectCode(rawObj);

		// Bare "velocity of B" (no state, no object noun, no subscript, no axis) -> leave untouched
		// so user function calls or prose stay intact.
		if (usedOfBare && !state && !axis) {
			return whole;
		}

		// Bare "velocity" / "momentum" / "final velocity" / "initial momentum" with no object and no axis
		// -> leave untouched so lexicon PHYSICS_PHRASES handles them (including "final speed" etc.).
		if (!obj && !axis) {
			return whole;
		}

		// Require an explicit axis qualifier ("in the x direction", ", x", "sub x") when there is no state and no object,
		// so bare "velocity x" isn't confused with implicit multiplication v * x.
		if (!state && !obj && axis && !preAxis && !directSub && postAxisSep && /^\s+$/.test(postAxisSep) && !postAxisTrail) {
			return whole;
		}

		return buildCanonicalSymbol(base, state, obj, axis) + axisSuffixKept;
	});

	// 8. Spoken object mass ("mass of puck A", "mass of subscript B")
	s = s.replace(SPOKEN_MASS_RE, (
		whole,
		_ofSub?: string,
		ofNoun?: string,
		ofObj?: string,
		_directSub?: string,
		directObj?: string,
	) => {
		const rawObj = ofObj ?? directObj;
		if (!rawObj) return whole;
		if (!ofNoun && !/^[A-Da-d]$/.test(rawObj)) return whole;
		const obj = toObjectCode(rawObj);
		return obj ? buildCanonicalSymbol("m", undefined, obj) : whole;
	});

	// 9. Explicit spoken subscript chains ("p sub f B x", "v subscript f, B, x", "p sub f sub B sub x", "v sub B, x")
	s = s.replace(SYMBOL_SUBSCRIPT_CHAIN_RE, (whole, baseRaw: string, chainRaw: string, offset: number, full: string) => {
		const after = full.slice(offset + whole.length);
		// If the trailing atom is a bare space-separated "x" before a numeric operand (e.g. "p sub f B x 2"),
		// keep " x" as multiplication instead of swallowing it as the x-axis.
		const trailingBareX = /^(.+?)(\s+)([xX])$/.exec(chainRaw);
		if (trailingBareX && isBareMultiplyX(trailingBareX[2]!, trailingBareX[3]!, undefined, after)) {
			const trimmedChain = trailingBareX[1]!.replace(/\bsub(?:\s*script)?\b/gi, " ");
			const parts = parseComponentSubscriptSpec(trimmedChain, false);
			if (parts) {
				return buildCanonicalSymbol(toBaseSymbol(baseRaw), parts.state, parts.object, parts.axis) + trailingBareX[2]! + trailingBareX[3]!;
			}
		}
		const cleaned = chainRaw.replace(/\bsub(?:\s*script)?\b/gi, " ");
		if (/^[a-d]$/i.test(cleaned)) return buildCanonicalSymbol(toBaseSymbol(baseRaw), undefined, toObjectCode(cleaned));
		if (toStateCode(cleaned)) return buildCanonicalSymbol(toBaseSymbol(baseRaw), toStateCode(cleaned));
		const parts = parseComponentSubscriptSpec(cleaned, true);
		if (!parts) return whole;
		return buildCanonicalSymbol(toBaseSymbol(baseRaw), parts.state, parts.object, parts.axis);
	});

	// 10. State-qualified symbolic forms ("v f B x", "p f B x", "v_f of puck B, x", "v_f(B)", "v_f B", "p f x")
	s = s.replace(SYMBOL_STATE_COMPONENT_RE, (
		whole,
		bUnder?: string, stUnder?: string,
		bGlueV?: string, stGlueV?: string,
		bGlueP?: string, stGlueP?: string,
		bSpace?: string, stSpace?: string,
		ofSub?: string, ofNoun?: string, ofObj?: string,
		directSub?: string, directSubNoun?: string, directSubVal?: string,
		parenObj?: string,
		bareObj?: string,
		postAxisSep?: string, postAxis?: string, postAxisTrail?: string,
		offset?: number,
		full?: string,
	) => {
		const baseRaw = bUnder ?? bGlueV ?? bGlueP ?? bSpace;
		const stateRaw = stUnder ?? stGlueV ?? stGlueP ?? stSpace;
		if (!baseRaw || !stateRaw) return whole;

		const base = toBaseSymbol(baseRaw);
		const state = toStateCode(stateRaw);
		if (!state) return whole;

		const after = full ? full.slice((offset ?? 0) + whole.length) : "";
		if (bSpace && state === "i" && isNonStateI(stateRaw, after) && !ofObj && !directSubVal && !parenObj && !bareObj && !postAxis) {
			return whole;
		}

		let rawObj: string | undefined;
		let hasExplicitObjMarker = false;
		let directAxis: AxisCode | undefined;

		if (ofObj !== undefined) {
			if (!ofNoun && !/^[A-Da-d]$/.test(ofObj)) return whole;
			rawObj = ofObj;
			hasExplicitObjMarker = Boolean(ofSub || ofNoun);
		} else if (directSubVal !== undefined) {
			if (/^[xyz]$/i.test(directSubVal)) {
				directAxis = toAxisCode(directSubVal);
			} else {
				rawObj = directSubVal;
				hasExplicitObjMarker = true;
			}
		} else if (parenObj !== undefined) {
			rawObj = parenObj;
			hasExplicitObjMarker = true;
		} else if (bareObj !== undefined) {
			// Bare C/D after v_f/p_f without "of"/"sub"/paren requires an axis (avoids "v_f d" = v_f * d)
			if (/^[cd]$/i.test(bareObj) && !postAxis) {
				return whole;
			}
			rawObj = bareObj;
		}

		let axis = directAxis;
		let axisSuffixKept = "";
		if (!axis && postAxis && postAxisSep) {
			if (isBareMultiplyX(postAxisSep, postAxis, postAxisTrail, after)) {
				axisSuffixKept = `${postAxisSep}${postAxis}${postAxisTrail ?? ""}`;
			} else {
				axis = toAxisCode(postAxis);
			}
		}

		if (rawObj && isEnglishArticleA(rawObj, hasExplicitObjMarker, axis ? "" : after)) {
			return whole;
		}

		const obj = toObjectCode(rawObj);
		if (!obj && !axis) return whole;

		// Preserve "v i hat" when bare spaced "v i" had no object/axis
		if (bSpace && state === "i" && !obj && !axis) return whole;

		// If bareObj was lowercase c/d and postAxis got rejected as multiply-x, do not eat c/d
		if (bareObj && /^[cd]$/i.test(bareObj) && !axis) return whole;

		return buildCanonicalSymbol(base, state, obj, axis) + axisSuffixKept;
	});

	// 11. Reversed 4-letter symbolic spoken forms ("p B f x", "v A i y")
	s = s.replace(SYMBOL_REVERSED_4_RE, (_, baseRaw: string, objRaw: string, stateRaw: string, axisRaw: string) =>
		buildCanonicalSymbol(toBaseSymbol(baseRaw), toStateCode(stateRaw), toObjectCode(objRaw), toAxisCode(axisRaw)));

	// 12. Attach trailing spoken axis to an already-normalized 1- or 2-part symbol ("v_f_B, x", "p_f_B in the x direction")
	s = s.replace(CANONICAL_TRAILING_AXIS_RE, (
		whole,
		sym: string,
		sep: string,
		axisRaw: string,
		trail?: string,
		offset?: number,
		full?: string,
	) => {
		const after = full ? full.slice((offset ?? 0) + whole.length) : "";
		if (isBareMultiplyX(sep, axisRaw, trail, after)) return whole;
		// For 1-part symbol like v_A or v_f with bare space + x/y/z and no trail, only attach on explicit state (v_f/v_i/p_f/p_i)
		if (/^\s+$/.test(sep) && !trail && !/^[vp]_(?:[if]|[if]_[A-D1-9])$/.test(sym)) {
			return whole;
		}
		return `${sym}_${axisRaw.toLowerCase()}`;
	});

	// 13. Leading "<axis>[- ]component of ..." wrapper (composes with already-normalized symbols!)
	s = s.replace(AXIS_COMPONENT_OF_RE, (
		whole,
		axisRaw: string,
		sym?: string,
		rawState?: string,
		rawQty?: string,
	) => {
		const axis = toAxisCode(axisRaw);
		if (!axis) return whole;
		if (sym) {
			return `${sym}_${axis}`;
		}
		if (rawQty) {
			return buildCanonicalSymbol(toBaseSymbol(rawQty), toStateCode(rawState), undefined, axis);
		}
		return whole;
	});

	// 14. Bare spoken state pairs ("p f", "p i", "v f", "v i") while protecting "v i hat", "v f(x)", and pronoun "I"
	s = s.replace(BARE_STATE_PAIR_RE, (whole, baseRaw: string, stateRaw: string, offset: number, full: string) => {
		const after = full.slice(offset + whole.length);
		const state = toStateCode(stateRaw)!;
		if (state === "i" && isNonStateI(stateRaw, after)) return whole;
		if (state === "f" && /^\s*(?:\(|of\b)/i.test(after)) return whole;
		return buildCanonicalSymbol(toBaseSymbol(baseRaw), state);
	});

	return s;
}
