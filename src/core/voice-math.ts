import type {
	ExprNode, FunctionContext, FunctionDef, Quantity, VarSymbol, VoiceWorkResult, VoiceWorkStep, VoiceWorkVariable,
} from "./voice-math/types.ts";
import {
	buildFnSubstitutionMap, buildSubstitutionMap, evaluateExpr, evaluateFuncCallWithTrace,
	findUndefinedVars, variableName,
} from "./voice-math/evaluator.ts";
import {
	formatFuncCallLatex, formatFuncPointVarId, funcPointKey, functionWording, lookupFuncDef, normalizeBodyParamCase,
	parseFunctionTarget, splitFunctionAtEq, type ParsedFunctionTarget,
} from "./voice-math/functions.ts";
import {
	collectVarIds, formatExprLatex, hasComputationStructure, isBareResultRef, MAX_LINE_LENGTH,
	parseExpression, parseVariableTarget, spokenBrackets, type ParseOptions,
} from "./voice-math/parser.ts";
import { vectorExpression, vectorTarget } from "./voice-math/vectors.ts";
import {
	checkAssignment, inferUniquePhysicsTarget, matchesQuantityName, solveBalance, solveEquationForUnknown, solveRequestedPhysicsTarget, withQuantityName,
} from "./voice-math/physics.ts";
import { sampleCurves } from "./voice-math/curves.ts";
import { motionGraph } from "./voice-math/graph.ts";
import { getExpectedVarDims } from "./voice-math/lexicon.ts";
import { DIM_VELOCITY, formatDimensionPlain, formatQuantityLatex, sameDimension } from "./voice-math/units.ts";
import { formatSpokenVector, isMotionAnchor, normalizeSpokenEquation, omittedMotionUnit, readMotion } from "./voice-math/speech.ts";

export { reviseMotion, originalUnit, spokenScalar } from "./voice-math/speech.ts";

export type {
	VoiceWorkResult, VoiceWorkStep, VoiceWorkStepKind, VoiceWorkVariable,
} from "./voice-math/types.ts";

const MAX_LINES = 500;
const MAX_SOLVER_PASSES = 16;

interface SymbolicEquation {
	readonly lhs: VarSymbol;
	readonly rhs: ExprNode;
	readonly line: number;
	resolved: boolean;
}

interface DeferredTargetQuery {
	readonly kind: "target";
	readonly stepIndex: number;
	readonly line: number;
	readonly prefix: string;
	readonly suffix: string;
	readonly target: VarSymbol;
	readonly rawLabel: string;
	resolved: boolean;
}

interface DeferredExprQuery {
	readonly kind: "expr";
	readonly stepIndex: number;
	readonly line: number;
	readonly prefix: string;
	readonly suffix: string;
	readonly expr: ExprNode;
	resolved: boolean;
}

interface DeferredFuncQuery {
	readonly kind: "func";
	readonly stepIndex: number;
	readonly line: number;
	readonly prefix: string;
	readonly suffix: string;
	readonly target: ParsedFunctionTarget;
	readonly isExplicitVerb: boolean;
	resolved: boolean;
}

type DeferredQuery = DeferredTargetQuery | DeferredExprQuery | DeferredFuncQuery;

/** Check whether a line already contains TeX math delimiters ($...$, $$...$$, \(...\), \[...\]). */
function containsFormattedMath(line: string): boolean {
	return /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/.test(line);
}

/** Check whether the entire trimmed line is a single formatted math span. */
function extractWholeFormattedMath(line: string): string | null {
	const t = line.trim();
	const dd = /^\$\$([\s\S]+)\$\$$/.exec(t);
	if (dd && !dd[1]!.includes("$$")) return dd[1]!.trim();
	const d = /^\$([^$\n]+)\$$/.exec(t);
	if (d) return d[1]!.trim();
	const lp = /^\\\(([\s\S]+)\\\)$/.exec(t);
	if (lp) return lp[1]!.trim();
	const lb = /^\\\[([\s\S]+)\\\]$/.exec(t);
	if (lb) return lb[1]!.trim();
	return null;
}

/**
 * Best-effort bounded translator from simple inline KaTeX (e.g. `v_i = 5\,\text{m/s}` or `a = \frac{v_f - v_i}{t}`)
 * into plain syntax for our equation/assignment parser so already-formatted math can participate in calculations.
 * Returns null for complex TeX (matrices, integrals, sums, etc.).
 */
function simplifySimpleTex(tex: string): string | null {
	if (tex.length > MAX_LINE_LENGTH) return null;
	if (/\\(begin|end|int|sum|prod|lim|matrix|pmatrix|bmatrix|align|cases)\b/.test(tex)) return null;

	let s = tex;
	// Replace simple non-nested \frac{a}{b} iteratively (bounded)
	for (let iter = 0; iter < 8; iter++) {
		const next = s.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "(($1)/($2))");
		if (next === s) break;
		s = next;
	}
	if (s.includes("\\frac")) return null;

	// Replace \sqrt{x}
	for (let iter = 0; iter < 8; iter++) {
		const next = s.replace(/\\sqrt\{([^{}]+)\}/g, "sqrt($1)");
		if (next === s) break;
		s = next;
	}
	if (s.includes("\\sqrt")) return null;

	// Strip \left, \right, spacing commands, \text{...}, \mathrm{...}
	s = s
		.replace(/\\left\b|\\right\b/g, "")
		.replace(/\\[,;:! ]/g, " ")
		.replace(/\\(?:text|mathrm)\{([^{}]+)\}/g, " $1 ")
		.replace(/\\cdot\b|\\times\b/g, " * ")
		.replace(/\\div\b/g, " / ")
		.replace(/\\Delta\b/g, " delta ")
		.replace(/\\(alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|chi|psi|omega|Gamma|Theta|Lambda|Pi|Sigma|Phi|Psi|Omega)\b/g, " $1 ")
		.replace(/\\(sin|cos|tan|ln|log)\b/g, " $1 ")
		.replace(/\^\\circ/g, " deg ")
		.replace(/\^\{(-?\d+)\}/g, "^$1")
		.replace(/_\{([A-Za-z0-9]+)\}/g, "_$1");

	// Any remaining backslash commands -> skip soft parsing
	if (s.includes("\\")) return null;
	return s.replace(/\s+/g, " ").trim();
}

/** Split a raw utterance into sentences without breaking decimals like 3.5 or abbreviations like m/s. */
function splitSentences(line: string): string[] {
	const out: string[] = [];
	let start = 0;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i]!;
		if (ch === ";" || ch === "!" || ch === "?") {
			const part = line.slice(start, i + 1).trim();
			if (part) out.push(part);
			start = i + 1;
			continue;
		}
		if (ch === ".") {
			const prev = i > 0 ? line[i - 1]! : "";
			const next = i + 1 < line.length ? line[i + 1]! : "";
			// Do not split decimal numbers like 3.5 or .5
			if (/[0-9]/.test(next) && (prev === "" || /[0-9\s(+\-*/×÷^=[\]]/.test(prev))) continue;
			if (next === "" || /\s/.test(next)) {
				const part = line.slice(start, i + 1).trim();
				if (part) out.push(part);
				start = i + 1;
			}
		}
	}
	const tail = line.slice(start).trim();
	if (tail) out.push(tail);
	return out;
}

/**
 * Split compound multi-assignment sentences like
 * "initial velocity is 5 m/s, final velocity is 25 m/s, and time is 4 s"
 * ONLY when every resulting piece looks like an independent assignment/equation/query.
 */
function splitCompoundClauses(sentence: string): string[] {
	// Avoid splitting if there's no comma or " and "
	if (!sentence.includes(",") && !/\band\b/i.test(sentence)) return [sentence];

	// Preserve a short leading discourse intro (e.g. "First, mass is 10 kg and acceleration is 2 m/s^2")
	const introMatch = /^((?:first|second|third|next|then|so|now|okay|ok|also|wait),\s+)/i.exec(sentence);
	const intro = introMatch ? introMatch[1]! : "";
	const body = intro ? sentence.slice(intro.length) : sentence;
	if (!body.includes(",") && !/\band\b/i.test(body)) return [sentence];

	const parts = body
		.split(/(?:,\s*and\s+|,\s+|\s+and\s+)/i)
		.map(p => p.trim())
		.filter(Boolean);

	if (parts.length <= 1) return [sentence];

	// Only accept the split if EVERY part looks like a self-contained assignment, equation, or query
	const allStructured = parts.every(p => looksLikeStandaloneAssignmentOrQuery(stripTrailingPunct(p).core));
	if (!allStructured) return [sentence];
	if (intro && parts.length > 0) {
		parts[0] = `${intro}${parts[0]!}`;
	}
	return parts;
}

function stripTrailingPunct(text: string): { core: string; punct: string } {
	const m = /^(.*?)([.?!]+)$/.exec(text.trim());
	if (!m) return { core: text.trim(), punct: "" };
	return { core: m[1]!.trim(), punct: m[2]! };
}

/** Fast structural check used solely to validate compound clause splitting. */
function looksLikeStandaloneAssignmentOrQuery(clause: string): boolean {
	if (/^(?:calculate|compute|evaluate|find|solve\s+for|what\s+is|what's)\b/i.test(clause)) {
		return true;
	}
	const atEq = splitFunctionAtEq(clause);
	if (atEq && !("incomplete" in atEq)) return true;
	const eq = splitTopLevelEquality(clause);
	if (!eq) return false;
	const lhsClean = eq.lhs.replace(/^(?:let|set|given|and|then|so)\s+/i, "").trim();
	return (parseVariableTarget(lhsClean) !== null || parseFunctionTarget(lhsClean, {}, { onLhs: true }) !== null)
		&& eq.rhs.trim().length > 0;
}

const LEAD_IN_PATTERNS: readonly RegExp[] = [
	/^((?:and then|so then|and now|so now)[, ]+\s*)/i,
	/^((?:so[ ,]+|and then[ ,]+)?i (?:need to |want to |can )?(?:take|calculate|compute|get|have)\s+)/i,
	/^((?:because|since|when|if|where|while|after|before|assuming|suppose|supposing)\s+[^,]+,\s*(?:which is )?)/i,
	/^((?:first|second|third|next|then|so|therefore|thus|hence|now|also|finally|wait|okay|ok|actually|remember|recall|note),\s*)/i,
	/^((?:we\s+know\s+that|we\s+know|we\s+have|we\s+get|we\s+can\s+use|using|recall\s+that|remember\s+that|note\s+that|given\s+that|given|since|so|then|therefore|thus|now|also|actually|and)\s+)/i,
];

const TRAILING_REASONING_RE = /^(.*?)((?:,\s*(?:because|since|so|where|which)\b|\s+(?:because|since)\b)[\s\S]*)$/i;

/** Try stripping leading/trailing prose reasoning wrappers around a math core. */
function extractReasoningWrappers(clause: string): { prefix: string; core: string; suffix: string }[] {
	const candidates: { prefix: string; core: string; suffix: string }[] = [
		{ prefix: "", core: clause, suffix: "" },
	];

	// Strip trailing reasoning clause
	const trail = TRAILING_REASONING_RE.exec(clause);
	if (trail && trail[1]!.trim()) {
		candidates.push({ prefix: "", core: trail[1]!.trim(), suffix: trail[2]! });
	}

	// Strip leading reasoning clause (possibly combined with trailing)
	const bases = [...candidates];
	for (const base of bases) {
		for (const re of LEAD_IN_PATTERNS) {
			const m = re.exec(base.core);
			if (m) {
				const rest = base.core.slice(m[1]!.length).trim();
				if (rest) {
					candidates.push({
						prefix: base.prefix + m[1]!,
						core: rest,
						suffix: base.suffix,
					});
				}
			}
		}
	}

	return candidates;
}

interface EqualitySplit {
	readonly lhs: string;
	readonly rhs: string;
	readonly verb: "eq" | "is" | "let_be" | "set_to";
}

function splitTopLevelEquality(text: string): EqualitySplit | null {
	// "let X be Y" / "let X equal Y"
	const letMatch = /^let\s+(.+?)\s+(?:be\b|equals?(?:\s+to)?\b|=)\s*(.*)$/i.exec(text);
	if (letMatch) {
		return { lhs: letMatch[1]!.trim(), rhs: letMatch[2]!.trim(), verb: "let_be" };
	}
	// "set X to Y" / "set X equal to Y"
	const setMatch = /^set\s+(.+?)\s+(?:equal\s+to|to|=)\s*(.*)$/i.exec(text);
	if (setMatch) {
		return { lhs: setMatch[1]!.trim(), rhs: setMatch[2]!.trim(), verb: "set_to" };
	}

	// Explicit "=" symbol outside parentheses
	let depth = 0;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i]!;
		if (ch === "(" || ch === "[") depth++;
		else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
		else if (ch === "=" && depth === 0) {
			return { lhs: text.slice(0, i).trim(), rhs: text.slice(i + 1).trim(), verb: "eq" };
		}
	}

	// Spoken equality phrases (allow empty RHS so incomplete "acceleration equals" is detected!)
	const eqWord = /^(.+?)\s+(?:is\s+equal\s+to|equals\s+to|equals|equal\s+to)(?:\s+(.*)|$)/i.exec(text);
	if (eqWord) {
		return { lhs: eqWord[1]!.trim(), rhs: (eqWord[2] ?? "").trim(), verb: "eq" };
	}

	// Spoken "X is Y" (or incomplete "initial velocity is")
	const isWord = /^(.+?)\s+is(?:\s+(.*)|$)/i.exec(text);
	if (isWord) {
		return { lhs: isWord[1]!.trim(), rhs: (isWord[2] ?? "").trim(), verb: "is" };
	}

	return null;
}

interface QuerySplit {
	readonly verb: string;
	readonly body: string;
}

function splitQueryPrefix(text: string): QuerySplit | null {
	const m = /^(calculate|compute|evaluate|find|solve\s+for|what\s+is|what's)(?:\s+(.*)|$)/i.exec(text);
	if (!m) return null;
	return { verb: m[1]!.toLowerCase(), body: (m[2] ?? "").trim() };
}

// Look ahead for the unit context, never for values. A formula or a bare
// number can be spoken before the first dimensioned measurement.
function uncertainStatement(sentence: string) {
	if (splitQueryPrefix(sentence)) return false;
	return /\?\s*$/.test(sentence) ||
		/^(?:did|does|could|would|should|can|if|suppose|maybe|perhaps|possibly|i (?:think|guess|wonder))\b/i.test(sentence) ||
		/\b(?:never|not|isn['’]t|hasn['’]t|hadn['’]t|didn['’]t|doesn['’]t|wouldn['’]t|couldn['’]t|don['’]t|might)\b/i.test(sentence);
}

function motionContext(lines: readonly { text: string }[]) {
	const valid = lines.filter(({text}) => text.length <= MAX_LINE_LENGTH && !containsFormattedMath(text) && !uncertainStatement(text));
	const motion = valid.some(({text}) => /\b(?:velocity|acceleration|initial speed|final speed|v[_ ]?[if0]|delta v)\b/i.test(text));
	if (!motion) return { motion, assumeSI: false };
	// Ordinary algebra stays dimensionless. Require a velocity problem
	// and an explicit measurement before inferring any omitted SI units.
	if (!valid.some(({text}) => /\b(?:(?:initial|final|starting|ending) (?:velocity|speed)|v[_ ]?[if0]|delta v|change in velocity)\b/i.test(text))) {
		return { motion, assumeSI: false };
	}
	for (const {text} of valid) {
		for (const sentence of splitSentences(text)) {
			for (const clause of splitCompoundClauses(normalizeSpokenEquation(sentence, true))) {
				for (const {core} of extractReasoningWrappers(stripTrailingPunct(clause).core)) {
					const eq = splitTopLevelEquality(core);
					if (!eq) continue;
					const lhs = parseVariableTarget(eq.lhs);
					if (!lhs) continue;
					if (isMotionAnchor(lhs.id, eq.rhs)) return { motion, assumeSI: true };
					break;
				}
			}
		}
	}
	return { motion, assumeSI: false };
}

// A check on fully numeric equalities, never a replacement or a grade.
// Avoid flagging a rounded value or an expression still being dictated.
function numericBalanceWarning(lhs: ExprNode, rhs: ExprNode): string | undefined {
	if (collectVarIds(lhs).length || collectVarIds(rhs).length) return;
	const empty = new Map<string, Quantity>();
	const left = evaluateExpr(lhs, empty);
	const right = evaluateExpr(rhs, empty);
	if (!left.ok) return left.undefinedVars ? undefined : left.warning;
	if (!right.ok) return right.undefinedVars ? undefined : right.warning;
	const a = left.quantity, b = right.quantity;
	if (!sameDimension(a.dim,b.dim)) return "The units on the two sides are incompatible.";
	if (a.displayUnit?.angle !== b.displayUnit?.angle) return;
	const scale = Math.max(Math.abs(a.siValue),Math.abs(b.siValue));
	if (Math.abs(a.siValue - b.siValue) > Math.max(1e-12, 0.005 * scale)) {
		return "The two sides differ. Check the arithmetic or rounding.";
	}
}

function wrapInlineMath(latex: string): string {
	return `$${latex}$`;
}

function joinWrapped(prefix: string, mathOrText: string, suffix: string): string {
	return `${prefix}${mathOrText}${suffix}`;
}

/** Check if a failed standalone parse looks like an intentionally started incomplete math phrase. */
function looksLikeIncompleteMathAttempt(text: string): boolean {
	if (/\b(?:plus|minus|times|divided\s+by|all\s+over|over|squared|cubed|to\s+the|raised\s+to|square\s+root|cube\s+root|open\s+paren|open\s+parenthesis|left\s+paren)\b/i.test(text)) {
		return true;
	}
	if (/[+\-*/^()[\]√]/.test(text)) return true;
	return false;
}

function formatCalculationLatex(
	lhsLatex: string | null,
	symbolicExpr: ExprNode,
	env: ReadonlyMap<string, Quantity>,
	resultQty: Quantity,
	targetVarId?: string,
	includeSymbolic = false,
	fnCtx?: FunctionContext,
): string {
	const substMap = buildSubstitutionMap(symbolicExpr, env);
	const fnSubstMap = buildFnSubstitutionMap(symbolicExpr, env, fnCtx);
	const exprLatex = formatExprLatex(symbolicExpr);
	const substLatex = substMap.size || fnSubstMap.size ? formatExprLatex(symbolicExpr, substMap, fnSubstMap) : exprLatex;
	const valLatex = formatQuantityLatex(resultQty, targetVarId);

	const parts: string[] = [];
	if (lhsLatex) parts.push(lhsLatex);
	if (includeSymbolic || !lhsLatex) parts.push(exprLatex);
	if (substLatex !== exprLatex && substLatex !== valLatex) {
		parts.push(substLatex);
	} else if (lhsLatex && !includeSymbolic && substLatex !== valLatex) {
		parts.push(substLatex);
	}
	if (parts[parts.length - 1] !== valLatex) {
		parts.push(valLatex);
	}
	return parts.join(" = ");
}

// In spoken substitutions the last unit can name the whole result, as in
// "velocity at one equals one squared minus four meters per second".
// Only group a numeric sum/difference with a single, matching output unit.
// Keep typed math, mixed measurements and unknown dimensions strict.
function spokenResultUnit(target: ParsedFunctionTarget, expr: ExprNode) {
	if (target.style === "paren" || expr.kind !== "binary" || (expr.op !== "+" && expr.op !== "-") ||
		expr.right.kind !== "number" || !expr.right.unit || expr.right.fromResultRef) return;
	const unit = expr.right.unit;
	if (!getExpectedVarDims(target.fn.id)?.some(dim => sameDimension(dim, unit.dim))) return;
	const numeric = (node: ExprNode): boolean => {
		switch (node.kind) {
			case "number": return !node.unit && !node.fromResultRef;
			case "unary": return numeric(node.operand);
			case "group": return numeric(node.inner);
			case "binary": return numeric(node.left) && numeric(node.right);
			default: return false;
		}
	};
	if (!numeric(expr.left)) return;
	const scalar = { ...expr, right: { ...expr.right, unit: undefined } };
	const result = evaluateExpr(scalar, new Map());
	if (!result.ok) return;
	const siValue = result.quantity.siValue * unit.toSI;
	if (!Number.isFinite(siValue)) return;
	return {
		quantity: { siValue, dim: unit.dim, displayUnit: unit },
		latex: "(" + formatExprLatex(scalar) + ")\\," + unit.latex,
	};
}

// An acoustic endpoint isn't a line break. Require both a boundary that
// sounds like a continuation and a parseable mathematical expression.
const trailingMath = /(?:[=+*/^×÷−-]|\b(?:equals?|is|equal to|plus|minus|times|multiplied by|divided by|all over|over|per|to the power of|square root of|cube root of|open (?:brackets?|parenthes[ie]s|parens?)|(?:sin|sine|cos|cosine|tan|tangent|arch? 10|a(?:rc)?(?:tan|sin|cos))(?: of)?))$/i;
const leadingMath = /^(?:[+*/^×÷−)]|-\s|(?:times|multiplied by|divided by|plus|minus|over|all over|per|squared|cubed|to the power of|close (?:brackets?|parenthes[ie]s|parens?)|degrees?|radians?|(?:t|time) (?:squared|cubed))\b)/i;

export function joinVoiceMath(previous: string, next: string): string | undefined {
	if (!previous || !next || previous.length + next.length >= MAX_LINE_LENGTH || /[$\\\n]/.test(previous + next)) return;
	const before = mathSentences(splitSentences(previous));
	const after = splitSentences(next);
	const joined = joinMathFragment(before.pop() ?? "", after.shift() ?? "");
	if (joined) return [...before, ...mathSentences([joined, ...after])].join(" ");
}

// A single recognition event can span several punctuated fragments.
function mathSentences(parts: string[]): string[] {
	const sentences: string[] = [];
	for (const sentence of parts) {
		const last = sentences.at(-1);
		const joined = last && joinMathFragment(last, sentence);
		if (joined) sentences[sentences.length - 1] = joined;
		else sentences.push(sentence);
	}
	return sentences;
}

// "V sub A" can be complete on its own, but "x initial" may arrive
// minutes later. Allow boundaries inside a component name, then check
// the actual combined expression below before joining the two lines.
function componentContinuation(left: string, right: string) {
	return (/\b[mvpk]$/i.test(left) && /^sub(?:\s*script)?\b/i.test(right))
		|| (/\b(?:sub(?:\s*script)?|puck|cart|ball|object|mass(?: of)?)$/i.test(left)
			&& /^(?:of|[a-d][xyz]?|[ifxyz]|initial|final|puck|cart|ball|object)\b/i.test(right))
		|| (/\b(?:v|p)\s+sub(?:\s*script)?\s+[a-d](?:[ ,]*[xyz])?$/i.test(left)
			&& /^(?:[xyzif]|sub(?:script)?|comma|initial|final)\b/i.test(right))
		|| (/\b[vp] sub(?:script)? [a-d](?:[ ,]*[xyz])? comma$/i.test(left) && /^(?:[if]|initial|final)\b/i.test(right))
		|| (/\b(?:mass|momentum|velocity) of$/i.test(left) && /^(?:puck|cart|ball|object|[a-d])\b/i.test(right))
		|| (/\bm sub(?:script)? [a-d]$/i.test(left) && /^v(?: sub(?:script)?\b|[.!]?$)/i.test(right))
		|| (/\b(?:the|[a-d]['’]s|initial|final|(?:initial |final )?[xyz]|kinetic)$/i.test(left)
			&& /^(?:initial|final|mass|velocity|momentum|kinetic|energy|[xyz])\b/i.test(right));
}

function joinMathFragment(previous: string, next: string): string | undefined {
	const left = previous.trim().replace(/[.,…]+$/, "").trim();
	const right = next.trim().replace(/^(?:and|then)[, ]+(?=(?:times|plus|minus|divided by)\b)/i, "");
	if (!left || !right || splitQueryPrefix(right)) return;
	// A pause can fall inside the name of a function, a radical, a bracket
	// or a spoken fraction. Still validate the complete expression below.
	const signature = /^(?:[a-z]|velocity|speed|acceleration|position)(?: of)?$/i.test(left)
		&& (/^of [a-z]\b/i.test(right) || (/\bof$/i.test(left) && /^[a-z]\b/i.test(right)));
	const nextEq = splitTopLevelEquality(right);
	if (nextEq && splitTopLevelEquality(left)) return;
	const phrase = signature || componentContinuation(left, right)
		|| (/\b(?:\d+(?:\.\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|kilograms?|kg)$/i.test(left)
			&& /^(?:point|(?:kilo|milli|centi)?met(?:er|re)s?|seconds?|(?:kilo)?grams?|joules?|newtons?|watts?|volts?|amps?|degrees?|kg|km|[msJN](?=[/.!?,]|$))\b/i.test(right))
		|| (/\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)$/i.test(left)
			&& /^(?:one|two|three|four|five|six|seven|eight|nine)\b/i.test(right))
		|| (/\bpoint(?: (?:\d+|zero|one|two|three|four|five|six|seven|eight|nine)){0,12}$/i.test(left) && /^(?:\d+|zero|one|two|three|four|five|six|seven|eight|nine)\b/i.test(right))
		|| /^(?:equals?\b|is\b|=)/i.test(right)
		|| (/\b(?:initial|final)$/i.test(left) && /^(?:velocity|speed|momentum)\b/i.test(right))
		|| (/\b(?:velocity|speed|momentum|v[_ ]?[if])$/i.test(left) && /^(?:of|sub(?:script)?)\b/i.test(right))
		|| (/\b(?:velocity|momentum|v[_ ]?[if]) (?:of )?(?:of|puck|cart|ball|object|sub(?:script)?)$/i.test(left) && /^(?:[a-d]|sub(?:script)?)\b/i.test(right))
		|| (/\b(?:momentum|velocity|subscript|sub|puck|cart)\b.*\b[a-d]$/i.test(left) && /^[xyz]\b/i.test(right))
		|| (/\b(?:divided|multiplied)$/i.test(left) && /^by\b/i.test(right))
		|| (/\b(?:arc|arch|inverse)$/i.test(left) && /^(?:10|sin|sine|cos|cosine|tan|tangent)\b/i.test(right))
		|| (/\b(?:sin|sine|cos|cosine|tan|tangent|arch? 10|a(?:rc)?(?:tan|sin|cos))$/i.test(left) && /^of\b/i.test(right))
		|| (/\b(?:i|eye|j|jay)$/i.test(left) && /^(?:hat|have|had|hap)\b/i.test(right))
		|| (/\d$/.test(left) && /^(?:sin|sine|cos|cosine|tan|tangent|meters?|seconds?|kilograms?)\b/i.test(right))
		|| /^(?:calculate|compute|evaluate|what is)(?: the)?$/i.test(left)
		|| (/\b(?:one|1)$/i.test(left) && /^(?:half|third|quarter|fourth)\b/i.test(right))
		|| (/\b(?:square|cube)$/i.test(left) && /^root\b/i.test(right))
		|| (/\b(?:square|cube) root$/i.test(left) && /^of\b/i.test(right))
		|| (/\b(?:open|close)$/i.test(left) && /^(?:brackets?|parenthes[ie]s|parens?)\b/i.test(right));
	const brackets = spokenBrackets(left);
	const open = (brackets.match(/[(\[]/g)?.length ?? 0) > (brackets.match(/[)\]]/g)?.length ?? 0);
	const axis = /^(?:i|eye|j|jay)[ -](?:hat|have|had|hap)\b/i.test(right) || /\b(?:i|eye)[ -](?:hat|have|had|hap)(?: plus| minus| [+-])?$/i.test(left);
	if (!phrase && !axis && !trailingMath.test(left) && !leadingMath.test(right) && !open) return;
	const joined = (signature ? left.replace(/^[VA]\b/, ch => ch.toLowerCase()) : left) + " " + right;
	const core = normalizeSpokenEquation(stripTrailingPunct(joined).core);
	const eq = splitTopLevelEquality(core);
	const vector = eq && vectorTarget(eq.lhs);
	if (eq && !vector && !parseVariableTarget(eq.lhs) && !parseFunctionTarget(eq.lhs, {}, { onLhs: true })) {
		if (eq.verb !== "eq" || !parseExpression(eq.lhs).ok) return;
	}
	const query = splitQueryPrefix(core);
	const body = query ? query.body.replace(/^the\s+/i, "") : eq?.rhs ?? core;
	if (eq && !body && (eq.verb === "eq" || eq.verb === "is")) return joined;
	if (/\b[vp] sub(?:script)? [a-d](?:[ ,]*[xyz])? comma$/i.test(body) && parseExpression(body.slice(0, -6)).ok) return joined;
	if (/\b(?:meters?|kilograms?|m|kg) per$/i.test(body) && parseExpression(body.slice(0, -4)).ok) return joined;
	if (/\bpoint$/i.test(body) && parseExpression(body.slice(0, -5)).ok) return joined;
	const pending = /^(.*?)(?:\s+|^)(?:[mvpk] sub(?:script)?|(?:the )?(?:(?:puck |object )?[a-d]['’]s )?(?:initial|final)(?: [xyz]| kinetic)?|(?:the )?(?:(?:initial |final )?(?:[xyz] )?(?:velocity|momentum|v[_ ]?[if])|mass) of(?: puck| cart| ball| object)?|[a-d]['’]s|the|divided|multiplied)$/i.exec(body);
	if (pending && ((!pending[1] && (eq || phrase)) || trailingMath.test(pending[1]!) || parseExpression(pending[1]!).ok)) return joined;
	if ((!eq || vector) && vectorExpression(body)) return joined;
	// Keep the first axis with its label while waiting for the second.
	const firstAxis = /^(.+?),?\s+(?:i|eye)[ -](?:hat|have|had|hap)(?:\s*(?:plus|minus|[+-])\s*(.*))?$/i.exec(body);
	if (firstAxis && parseExpression(firstAxis[1]!).ok && (!firstAxis[2] || parseExpression(firstAxis[2]).ok)) return joined;
	const parsed = parseExpression(body);
	if (parsed.ok || (parsed.reason === "incomplete" && (open || trailingMath.test(body)
		|| spokenBrackets(body).includes("(")))) {
		return joined;
	}
}

/** Show the real prefix without completing it with a guessed operand.
 * The original words stay in the source buffer and remain editable. */
function unfinishedPreview(raw: string): string | undefined {
	const core = stripTrailingPunct(raw).core;
	const eq = splitTopLevelEquality(core);
	const left = eq && parseExpression(eq.lhs);
	if (eq && !left?.ok) return;
	const before = left?.ok ? formatExprLatex(left.ast) + " = " : "";
	const body = eq?.rhs ?? core;
	if (!body && before) return wrapInlineMath(before);
	const op = /^(.*?)(?:\s+|(?=[+*/^×÷−-]))(times|multiplied by|divided by|plus|minus|over|[+*/×÷−-])$/i.exec(body);
	if (!op) return;
	const parsed = parseExpression(op[1]!);
	if (!parsed.ok) return;
	const token = op[2]!.toLowerCase();
	const symbol = /^(?:times|multiplied by|[×*])$/.test(token) ? "\\cdot"
		: /^(?:over|divided by|[÷/])$/.test(token) ? "\\div" : token === "+" || token === "plus" ? "+" : "-";
	return wrapInlineMath(before + formatExprLatex(parsed.ast) + " " + symbol);
}

/** Pure spoken math formatter. A live editor owns its explicit line breaks
 * and can briefly defer calculations while the last equation is growing. */
export function formatVoiceWork(lines: readonly string[], options: { joinAcrossLines?: boolean; composing?: boolean; notes?: ReadonlySet<number> } = {}): VoiceWorkResult {
	const steps: VoiceWorkStep[] = [];
	const env = new Map<string, Quantity>();
	const funcs = new Map<string, FunctionDef>();
	const funcValues = new Map<string, Quantity>();
	const funcValueKeys = new Map<string, Set<string>>();
	const varMeta = new Map<string, VoiceWorkVariable>();
	const graphInputs = new Map<string, Quantity>();
	const derivedDeps = new Map<string, Set<string>>();
	const equations: SymbolicEquation[] = [];
	const balances: { left: ExprNode; right: ExprNode; line: number; resolved: boolean }[] = [];
	const deferredQueries: DeferredQuery[] = [];
	let lastResult: Quantity | undefined;
	let finalResult: string | undefined;
	let hasExplicitFormulaOrCalc = false;
	let hasAnyWarning = false;

	const boundedLines: Array<{ text: string; line: number }> = [];
	const limit = Math.min(lines.length, MAX_LINES);
	for (let lineIndex = 0; lineIndex < limit; lineIndex++) {
		const line = lines[lineIndex]!;
		const prior = boundedLines.at(-1);
		const joined = prior && options.joinAcrossLines !== false && joinVoiceMath(prior.text, line);
		if (prior && joined) {
			prior.text = joined;
			continue;
		}
		boundedLines.push({ text: line, line: lineIndex });
	}

	const context = motionContext(options.notes ? boundedLines.filter(row => !options.notes!.has(row.line)) : boundedLines);
	const getKnownVars = (): ReadonlySet<string> => new Set(env.keys());
	const getKnownFuncs = (): ReadonlySet<string> => {
		const set = new Set<string>(funcs.keys());
		for (const k of funcValueKeys.keys()) set.add(k);
		return set;
	};
	// Limit total expansion as well as depth. A short formula can call the
	// previous function many times and the notebook recalculates on every edit.
	let remainingCalls = 10_000;
	const getFnContext = (): FunctionContext => ({
		defs: funcs, values: funcValues, spendCall: () => remainingCalls-- > 0,
	});

	const getParseOptions = (targetVarId?: string): ParseOptions => ({
		knownVars: getKnownVars(),
		knownFuncs: getKnownFuncs(),
		targetVarId,
		lastResult,
	});

	const defineFunction = (fn: VarSymbol, param: VarSymbol, body: ExprNode, line: number): void => {
		// Function lookups also accept the alternate speech capitalization.
		// Clear every cached point and its visible row under the same rule.
		for (const id of new Set([fn.id, ...(/^[a-z]$/i.test(fn.id) ? [fn.id.toLowerCase(),fn.id.toUpperCase()] : [])])) {
			funcs.delete(id);
			for (const k of funcValueKeys.get(id) ?? []) funcValues.delete(k);
			funcValueKeys.delete(id);
			for (const k of varMeta.keys()) if (k.startsWith(id+"(")) varMeta.delete(k);
		}
		funcs.set(fn.id, {fn,param,body,line});
		const sigId = `${fn.id}(${param.id})`;
		varMeta.set(sigId, {
			id: sigId,
			label: `${fn.latex}(${param.latex})`,
			value: formatExprLatex(body),
			line,
		});
	};

	const setFuncPointValue = (
		fn: VarSymbol,
		argQty: Quantity,
		resultQty: Quantity,
		callLatex: string,
		line: number,
	): void => {
		const key = funcPointKey(fn.id, argQty);
		funcValues.set(key, resultQty);
		let keys = funcValueKeys.get(fn.id);
		if (!keys) {
			keys = new Set<string>();
			funcValueKeys.set(fn.id, keys);
		}
		keys.add(key);
		const varId = formatFuncPointVarId(fn, argQty);
		varMeta.set(varId, {
			id: varId,
			label: callLatex,
			value: formatQuantityLatex(resultQty, fn.id),
			line,
		});
	};

	const aliases = new Map([["v_i","v_0"],["v_0","v_i"],["x_i","x_0"],["x_0","x_i"]]);
	const invalidateDerivedDependents = (changedId: string): void => {
		// Walk the whole dependency chain. An old value of force can
		// otherwise survive as acceleration, then as final velocity.
		const changed = new Set([changedId]);
		for (const id of changed) {
			const alias = aliases.get(id) ?? (id === "Delta_t" ? "t" : id === "t" ? "Delta_t" : id);
			for (const [derivedId,deps] of derivedDeps) {
				if (!changed.has(derivedId) && (deps.has(id) || deps.has(alias))) {
					changed.add(derivedId);
					env.delete(derivedId);
					derivedDeps.delete(derivedId);
				}
			}
		}
	};

	const forgetValue = (id:string) => {
		for (const name of [id, aliases.get(id)]) {
			if (!name) continue;
			env.delete(name);
			graphInputs.delete(name);
			derivedDeps.delete(name);
			varMeta.delete(name);
		}
		invalidateDerivedDependents(id);
	};

	const setExplicitVar = (symbol: VarSymbol, quantity: Quantity, line: number): void => {
		const alias = aliases.get(symbol.id);
		if (alias && env.has(alias)) forgetValue(alias);
		env.set(symbol.id, quantity);
		derivedDeps.delete(symbol.id);
		invalidateDerivedDependents(symbol.id);
		graphInputs.set(symbol.id === "v_0" ? "v_i" : symbol.id, quantity);
		varMeta.set(symbol.id, {
			id: symbol.id,
			label: symbol.latex,
			value: formatQuantityLatex(quantity, symbol.id),
			line,
		});
	};

	const setDerivedVar = (id: string, quantity: Quantity, deps?: Iterable<string>): void => {
		env.set(id, quantity);
		invalidateDerivedDependents(id);
		if (deps) {
			derivedDeps.set(id, new Set(deps));
		} else {
			derivedDeps.delete(id);
		}
	};

	const recordCalcResult = (quantity: Quantity, targetVarId?: string): void => {
		lastResult = quantity;
		finalResult = wrapInlineMath(formatQuantityLatex(quantity, targetVarId));
	};

	// Speed is a magnitude. Keep the signed velocity in the environment so
	// another formula still receives the original direction.
	const targetResult = (target: VarSymbol, label: string, quantity: Quantity, ...work: string[]) => {
		const speed = /^(?:(?:initial|final|average) )?speed$/i.test(label);
		const result = speed ? { ...quantity, siValue: Math.abs(quantity.siValue) } : quantity;
		recordCalcResult(result, target.id);
		const parts = [target.latex, ...work];
		if (speed) {
			if (!work.length) parts.push(formatQuantityLatex(quantity, target.id));
			return wrapInlineMath([...parts.map(part => "\\left|" + part + "\\right|"), formatQuantityLatex(result, target.id)].join(" = "));
		}
		return wrapInlineMath([...parts, formatQuantityLatex(result, target.id)].join(" = "));
	};

	/** Render a resolved function evaluation trace into a step (used for both immediate and deferred queries). */
	const buildFuncTraceStep = (
		target: ParsedFunctionTarget,
		prefix: string,
		suffix: string,
		sourceLine: number,
	): { resolved: true; step: VoiceWorkStep } | { resolved: false; callLatex: string; missingWarning: string } => {
		const fnCtx = getFnContext();
		const trace = evaluateFuncCallWithTrace(target.fn, target.arg, env, fnCtx);
		const displayFn = trace.def ? trace.def.fn : target.fn;
		const argSubst = buildSubstitutionMap(target.arg, env);
		const argFnSubst = buildFnSubstitutionMap(target.arg, env, fnCtx);
		const callLatex = formatFuncCallLatex(displayFn, target.arg, argSubst, argFnSubst);
		const isSpeed = /^speed$/i.test(target.rawHead);

		if (trace.ok) {
			hasExplicitFormulaOrCalc = true;
			const resQty = isSpeed ? { ...trace.quantity, siValue: Math.abs(trace.quantity.siValue) } : trace.quantity;
			const valLatex = formatQuantityLatex(resQty, displayFn.id);
			let latex: string;
			if (trace.def && trace.localEnv) {
				const substMap = buildSubstitutionMap(trace.def.body, trace.localEnv);
				const fnSubstMap = buildFnSubstitutionMap(trace.def.body, trace.localEnv, fnCtx);
				const substLatex = formatExprLatex(trace.def.body, substMap, fnSubstMap);
				if (isSpeed) {
					const rawValLatex = formatQuantityLatex(trace.quantity, displayFn.id);
					const parts = [`\\left|${callLatex}\\right|`];
					if (substLatex !== rawValLatex) parts.push(`\\left|${substLatex}\\right|`);
					parts.push(valLatex);
					latex = parts.join(" = ");
				} else {
					const parts = [callLatex];
					if (substLatex !== valLatex) parts.push(substLatex);
					parts.push(valLatex);
					latex = parts.join(" = ");
				}
			} else {
				latex = isSpeed ? `\\left|${callLatex}\\right| = ${valLatex}` : `${callLatex} = ${valLatex}`;
			}
			recordCalcResult(resQty, displayFn.id);
			return {
				resolved: true,
				step: {
					markdown: joinWrapped(prefix, wrapInlineMath(latex), suffix),
					kind: "calculation",
					line: sourceLine,
				},
			};
		}

		if (trace.missingFunc || (trace.missingArgVars && trace.missingArgVars.length > 0)) {
			return { resolved: false, callLatex, missingWarning: trace.warning };
		}

		hasExplicitFormulaOrCalc = true;
		hasAnyWarning = true;
		finalResult = undefined;
		return {
			resolved: true,
			step: {
				markdown: joinWrapped(prefix, wrapInlineMath(callLatex), suffix),
				kind: "math",
				warning: trace.warning,
				line: sourceLine,
			},
		};
	};

	const handleFunctionQuery = (
		target: ParsedFunctionTarget,
		prefix: string,
		suffix: string,
		sourceLine: number,
		isExplicitVerb: boolean,
	): boolean => {
		// Symbolic function reference like "v of t", "f of x", "v(t)" (parameter variable not in env)
		if (target.arg.kind === "var" && !env.has(target.arg.symbol.id)) {
			const def = lookupFuncDef(target.fn.id, funcs);
			if (isExplicitVerb) {
				hasExplicitFormulaOrCalc = true;
				if (def) {
					steps.push({
						markdown: joinWrapped(prefix, wrapInlineMath(`${def.fn.latex}(${def.param.latex}) = ${formatExprLatex(def.body)}`), suffix),
						kind: "math",
						line: sourceLine,
					});
					return true;
				}
				const callLatex = formatFuncCallLatex(target.fn, target.arg);
				const stepIndex = steps.length;
				steps.push({ markdown: joinWrapped(prefix, `Find ${wrapInlineMath(callLatex)}`, suffix), kind: "text", line: sourceLine });
				deferredQueries.push({ kind: "func", stepIndex, line: sourceLine, prefix, suffix, target, isExplicitVerb: true, resolved: false });
				return true;
			}
			const displayFn = def ? def.fn : target.fn;
			const callLatex = formatFuncCallLatex(displayFn, target.arg);
			steps.push({
				markdown: joinWrapped(prefix, wrapInlineMath(callLatex), suffix),
				kind: "math",
				line: sourceLine,
			});
			return true;
		}

		const outcome = buildFuncTraceStep(target, prefix, suffix, sourceLine);
		if (outcome.resolved) {
			steps.push(outcome.step);
			return true;
		}

		// Defer until out-of-order function definition or argument variable arrives
		hasExplicitFormulaOrCalc = true;
		const stepIndex = steps.length;
		const placeholder = isExplicitVerb
			? `Find ${wrapInlineMath(outcome.callLatex)}`
			: wrapInlineMath(outcome.callLatex);
		steps.push({
			markdown: joinWrapped(prefix, placeholder, suffix),
			kind: isExplicitVerb ? "text" : "math",
			line: sourceLine,
		});
		deferredQueries.push({
			kind: "func",
			stepIndex,
			line: sourceLine,
			prefix,
			suffix,
			target,
			isExplicitVerb,
			resolved: false,
		});
		return true;
	};

	const handleFunctionEquality = (
		target: ParsedFunctionTarget,
		rhsRaw: string,
		verb: "eq" | "is" | "let_be" | "set_to",
		rawFull: string,
		prefix: string,
		suffix: string,
		sourceLine: number,
		allowIncompleteFallback: boolean,
	): boolean => {
		if (!rhsRaw) {
			if (!allowIncompleteFallback) return false;
			hasAnyWarning = true;
			steps.push({ markdown: rawFull, kind: "text", warning: "Incomplete expression", line: sourceLine });
			return true;
		}
		if (!lastResult && verb !== "is" && /^(?:this|that)$/i.test(rhsRaw)) {
			hasAnyWarning = true;
			steps.push({ markdown: rawFull, kind: "text", warning: "No previous result. Say a calculation first.", line: sourceLine });
			return true;
		}

		// Function definition: e.g. "v(t) = t^2 - 4", "velocity of t equals t squared minus four", "f(x) = 2x + 1"
		if (target.isParamSignature && target.arg.kind === "var") {
			const defKnownFuncs = new Set(getKnownFuncs());
			defKnownFuncs.add(target.fn.id);
			const rhsParsed = parseExpression(rhsRaw, { ...getParseOptions(), knownFuncs: defKnownFuncs });
			if (!rhsParsed.ok) {
				if (rhsParsed.reason === "no_prev_result") {
					hasAnyWarning = true;
					steps.push({ markdown: rawFull, kind: "text", warning: rhsParsed.message, line: sourceLine });
					return true;
				}
				if (rhsParsed.reason === "incomplete" || rhsParsed.reason === "too_complex") {
					if (!allowIncompleteFallback) return false;
					hasAnyWarning = true;
					steps.push({
						markdown: rawFull,
						kind: "text",
						warning: rhsParsed.reason === "incomplete" ? "Incomplete expression" : rhsParsed.message,
						line: sourceLine,
					});
					return true;
				}
				return false;
			}
			const { param: normParam, body: normBody } = normalizeBodyParamCase(
				target.fn,
				target.arg.symbol,
				rhsParsed.ast,
				rhsRaw,
				env,
			);
			hasExplicitFormulaOrCalc = true;
			const growing = options.composing && sourceLine === lines.length - 1;
			if (!growing) defineFunction(target.fn, normParam, normBody, sourceLine);
			steps.push({
				markdown: joinWrapped(prefix, wrapInlineMath(`${target.fn.latex}(${normParam.latex}) = ${formatExprLatex(normBody)}`), suffix),
				kind: "math",
				line: sourceLine,
				...(growing ? { composing: "calculating" } : {}),
			});
			resolvePending(false);
			return true;
		}

		// Function evaluation assignment: e.g. "Velocity at one equals one squared -4.", "v(1) = 1^2 - 4", "a(3) = 2 * 3"
		const rhsParsed = parseExpression(rhsRaw, getParseOptions(target.fn.id));
		if (!rhsParsed.ok) {
			if (rhsParsed.reason === "no_prev_result") {
				hasAnyWarning = true;
				steps.push({ markdown: rawFull, kind: "text", warning: rhsParsed.message, line: sourceLine });
				return true;
			}
			if (rhsParsed.reason === "incomplete" || rhsParsed.reason === "too_complex") {
				if (!allowIncompleteFallback) return false;
				hasAnyWarning = true;
				steps.push({
					markdown: rawFull,
					kind: "text",
					warning: rhsParsed.reason === "incomplete" ? "Incomplete expression" : rhsParsed.message,
					line: sourceLine,
				});
				return true;
			}
			return false;
		}

		const fnCtx = getFnContext();
		const argSubst = buildSubstitutionMap(target.arg, env);
		const argFnSubst = buildFnSubstitutionMap(target.arg, env, fnCtx);
		const callLatex = formatFuncCallLatex(target.fn, target.arg, argSubst, argFnSubst);
		const argEval = evaluateExpr(target.arg, env, 0, fnCtx);
		const rhsLatex = formatExprLatex(rhsParsed.ast);
		const rhsMissing = findUndefinedVars(rhsParsed.ast, env, fnCtx);

		hasExplicitFormulaOrCalc = true;
		if (rhsMissing.length === 0) {
			const grouped = spokenResultUnit(target, rhsParsed.ast);
			const outcome = grouped ? { ok: true as const, quantity: grouped.quantity } : evaluateExpr(rhsParsed.ast, env, 0, fnCtx);
			if (outcome.ok) {
				if (argEval.ok) {
					setFuncPointValue(target.fn, argEval.quantity, outcome.quantity, callLatex, sourceLine);
				}
				if (hasComputationStructure(rhsParsed.ast)) {
					const calcLatex = grouped
						? [callLatex, grouped.latex, formatQuantityLatex(outcome.quantity, target.fn.id)].join(" = ")
						: formatCalculationLatex(callLatex, rhsParsed.ast, env, outcome.quantity, target.fn.id, true, fnCtx);
					steps.push({
						markdown: joinWrapped(prefix, wrapInlineMath(calcLatex), suffix),
						kind: "calculation",
						line: sourceLine,
					});
					recordCalcResult(outcome.quantity, target.fn.id);
				} else {
					steps.push({
						markdown: joinWrapped(prefix, wrapInlineMath(`${callLatex} = ${rhsLatex}`), suffix),
						kind: "math",
						line: sourceLine,
					});
				}
				resolvePending(false);
			} else {
				hasAnyWarning = true;
				steps.push({
					markdown: joinWrapped(prefix, wrapInlineMath(`${callLatex} = ${rhsLatex}`), suffix),
					kind: "math",
					warning: outcome.warning,
					line: sourceLine,
				});
			}
		} else {
			steps.push({
				markdown: joinWrapped(prefix, wrapInlineMath(`${callLatex} = ${rhsLatex}`), suffix),
				kind: "math",
				line: sourceLine,
			});
		}
		return true;
	};

	/** Evaluate a forward symbolic assignment `lhs = rhs` immediately when all RHS variables are already known. */
	const evaluateForwardAssignmentNow = (lhsVar: VarSymbol, rhsAst: ExprNode, sourceLine: number): void => {
		const fnCtx = getFnContext();
		const outcome = checkAssignment(lhsVar, evaluateExpr(rhsAst, env, 0, fnCtx));
		if (outcome.ok) {
			const substMap = buildSubstitutionMap(rhsAst, env);
			const fnSubstMap = buildFnSubstitutionMap(rhsAst, env, fnCtx);
			const substLatex = formatExprLatex(rhsAst, substMap, fnSubstMap);
			const valLatex = formatQuantityLatex(outcome.quantity, lhsVar.id);
			setExplicitVar(lhsVar, outcome.quantity, sourceLine);
			const parts = [lhsVar.latex];
			if (substLatex !== valLatex) parts.push(substLatex);
			parts.push(valLatex);
			steps.push({
				markdown: wrapInlineMath(parts.join(" = ")),
				kind: "calculation",
			});
			recordCalcResult(outcome.quantity, lhsVar.id);
		} else {
			hasAnyWarning = true;
			const substMap = buildSubstitutionMap(rhsAst, env);
			const fnSubstMap = buildFnSubstitutionMap(rhsAst, env, fnCtx);
			const substLatex = formatExprLatex(rhsAst, substMap, fnSubstMap);
			steps.push({
				markdown: wrapInlineMath(`${lhsVar.latex} = ${substLatex}`),
				kind: "math",
				warning: outcome.warning,
			});
			finalResult = undefined;
		}
	};

	/** Iteratively resolve any pending symbolic equations and deferred queries whose dependencies are now known. */
	const resolvePending = (allowPhysicsQueries: boolean): void => {
		for (let pass = 0; pass < MAX_SOLVER_PASSES; pass++) {
			let progressed = false;

			for (const eq of equations) {
				if (eq.resolved) continue;
				const solved = solveEquationForUnknown(eq.lhs, eq.rhs, env);
				if (!solved) continue;

				eq.resolved = true;
				progressed = true;

				const rearranged = solved.target.id !== eq.lhs.id;
				if (solved.outcome.ok) {
					const substMap = buildSubstitutionMap(solved.expr, env);
					const exprLatex = formatExprLatex(solved.expr);
					const substLatex = formatExprLatex(solved.expr, substMap);
					const valLatex = formatQuantityLatex(solved.outcome.quantity, solved.target.id);

					if (!rearranged) {
						setExplicitVar(solved.target, solved.outcome.quantity, eq.line);
					} else {
						setDerivedVar(solved.target.id, solved.outcome.quantity, collectVarIds(solved.expr));
					}

					const parts = [solved.target.latex];
					if (rearranged) parts.push(exprLatex);
					if (substLatex !== valLatex) parts.push(substLatex);
					parts.push(valLatex);

					steps.push({
						markdown: wrapInlineMath(parts.join(" = ")),
						kind: "calculation",
					});
					recordCalcResult(solved.outcome.quantity, solved.target.id);
				} else {
					hasAnyWarning = true;
					const substMap = buildSubstitutionMap(solved.expr, env);
					const substLatex = formatExprLatex(solved.expr, substMap);
					steps.push({
						markdown: wrapInlineMath(`${solved.target.latex} = ${substLatex}`),
						kind: "math",
						warning: solved.outcome.warning,
					});
					finalResult = undefined;
				}
			}

			// A conservation equation often comes before the measurements.
			// Keep it symbolic until there is one isolatable, unit-safe unknown.
			for (const balance of balances) {
				if (balance.resolved) continue;
				const solved = solveBalance(balance.left, balance.right, env);
				if (!solved) continue;
				balance.resolved = true;
				progressed = true;
				setExplicitVar(solved.target, solved.quantity, balance.line);
				recordCalcResult(solved.quantity, solved.target.id);
				steps.push({
					markdown: wrapInlineMath(solved.target.latex + " = " + formatQuantityLatex(solved.quantity, solved.target.id)),
					kind: "calculation",
				});
			}

			for (const q of deferredQueries) {
				if (q.resolved) continue;

				if (q.kind === "func") {
					const outcome = buildFuncTraceStep(q.target, q.prefix, q.suffix, q.line);
					if (!outcome.resolved) continue;
					q.resolved = true;
					progressed = true;
					steps[q.stepIndex] = outcome.step;
					continue;
				}

				if (q.kind === "expr") {
					const fnCtx = getFnContext();
					if (findUndefinedVars(q.expr, env, fnCtx).length > 0) continue;
					q.resolved = true;
					progressed = true;
					const outcome = evaluateExpr(q.expr, env, 0, fnCtx);
					if (outcome.ok) {
						const calcLatex = formatCalculationLatex(null, q.expr, env, outcome.quantity, undefined, false, fnCtx);
						steps[q.stepIndex] = {
							markdown: joinWrapped(q.prefix, wrapInlineMath(calcLatex), q.suffix),
							kind: "calculation",
							line: q.line,
						};
						recordCalcResult(outcome.quantity);
					} else {
						hasAnyWarning = true;
						steps[q.stepIndex] = {
							markdown: joinWrapped(q.prefix, wrapInlineMath(formatExprLatex(q.expr)), q.suffix),
							kind: "math",
							warning: outcome.warning,
							line: q.line,
						};
					}
					continue;
				}

				const existing = env.get(q.target.id) ?? env.get(aliases.get(q.target.id) ?? "");
				if (existing && matchesQuantityName(q.target.id,q.rawLabel,existing)) {
					q.resolved = true;
					progressed = true;
					const solution = targetResult(q.target, q.rawLabel, existing);
					steps[q.stepIndex] = {
						markdown: joinWrapped(q.prefix, solution, q.suffix),
						kind: "calculation",
						line: q.line,
					};
					continue;
				}

				let solvedFromEq = false;
				for (const eq of equations) {
					if (eq.resolved) continue;
					const solved = solveEquationForUnknown(eq.lhs, eq.rhs, env, q.target.id);
					if (!solved) continue;
					solvedFromEq = true;
					q.resolved = true;
					eq.resolved = true;
					progressed = true;
					if (solved.outcome.ok) {
						const substMap = buildSubstitutionMap(solved.expr, env);
						const exprLatex = formatExprLatex(solved.expr);
						const substLatex = formatExprLatex(solved.expr, substMap);
						const solution = targetResult(q.target, q.rawLabel, solved.outcome.quantity, exprLatex, substLatex);
						if (solved.target.id === eq.lhs.id) {
							setExplicitVar(q.target, solved.outcome.quantity, eq.line);
						} else {
							setDerivedVar(q.target.id, solved.outcome.quantity, collectVarIds(solved.expr));
						}
						steps[q.stepIndex] = {
							markdown: joinWrapped(q.prefix, solution, q.suffix),
							kind: "calculation",
							line: q.line,
						};
					} else {
						hasAnyWarning = true;
						steps[q.stepIndex] = {
							markdown: joinWrapped(q.prefix, wrapInlineMath(`${q.target.latex} = ${formatExprLatex(solved.expr)}`), q.suffix),
							kind: "math",
							warning: solved.outcome.warning,
							line: q.line,
						};
					}
					break;
				}
				if (solvedFromEq) continue;

				if (allowPhysicsQueries) {
					const physicsSolved = solveRequestedPhysicsTarget(q.target, env, q.rawLabel);
					if (physicsSolved && !("warning" in physicsSolved)) {
						q.resolved = true;
						progressed = true;
						if (physicsSolved.outcome.ok) {
							const substMap = buildSubstitutionMap(physicsSolved.expr, env);
							const exprLatex = formatExprLatex(physicsSolved.expr);
							const substLatex = formatExprLatex(physicsSolved.expr, substMap);
							const solution = targetResult(q.target, q.rawLabel, physicsSolved.outcome.quantity, exprLatex, substLatex);
							if (!physicsSolved.magnitudeOnly) setDerivedVar(q.target.id, physicsSolved.outcome.quantity, collectVarIds(physicsSolved.expr));
							steps[q.stepIndex] = {
								markdown: joinWrapped(q.prefix, solution, q.suffix),
								kind: "calculation",
								calculated: true,
								line: q.line,
							};
						} else {
							hasAnyWarning = true;
							const substMap = buildSubstitutionMap(physicsSolved.expr, env);
							const substLatex = formatExprLatex(physicsSolved.expr, substMap);
							steps[q.stepIndex] = {
								markdown: joinWrapped(q.prefix, wrapInlineMath(`${q.target.latex} = ${formatExprLatex(physicsSolved.expr)} = ${substLatex}`), q.suffix),
								kind: "math",
								warning: physicsSolved.outcome.warning,
								line: q.line,
							};
						}
					}
				}
			}

			if (!progressed) break;
		}
	};

	const handleCoreStatement = (
		rawFull: string,
		prefix: string,
		core: string,
		suffix: string,
		sourceLine: number,
		allowIncompleteFallback: boolean,
	): boolean => {
		if (/^compare (?:the )?(?:(?:initial|starting) and final )?speeds$/i.test(core)) {
			hasExplicitFormulaOrCalc = true;
			const start = env.get("v_i") ?? env.get("v_0");
			const finish = env.get("v_f");
			if (!start || !finish || ![start, finish].every(v => sameDimension(v.dim, DIM_VELOCITY))) {
				steps.push({ markdown: rawFull, kind: "text", line: sourceLine, warning: "Give initial and final velocities with units first." });
				return true;
			}
			const initial = Math.abs(start.siValue);
			const final = Math.abs(finish.siValue);
			const sign = Math.abs(final - initial) <= 1e-12 * Math.max(initial, final) ? "=" : final < initial ? "<" : ">";
			const format = (siValue: number) => formatQuantityLatex({ siValue, dim: DIM_VELOCITY });
			const comparison = "|v_f| = " + format(final) + " " + sign + " " + format(initial) + " = |v_i|";
			steps.push({ markdown: joinWrapped(prefix, wrapInlineMath(comparison), suffix), kind: "calculation", line: sourceLine });
			return true;
		}
		core = functionWording(core, funcs);
		// 1. Explicit calculation / query ("calculate ...", "what is ...", "find ...", "solve for ...")
		const query = splitQueryPrefix(core);
		if (query) {
			const bodyClean = query.body.replace(/^the\s+/i, "").trim();
			if (!bodyClean) {
				if (!allowIncompleteFallback) return false;
				hasAnyWarning = true;
				steps.push({ markdown: rawFull, kind: "text", warning: "Incomplete expression", line: sourceLine });
				return true;
			}

			// 1a-fn. Function query ("find velocity at one", "what is velocity at t equals one second", "evaluate f(-2)")
			const queryAtEq = splitFunctionAtEq(bodyClean, getParseOptions(), funcs);
			if (queryAtEq) {
				if ("incomplete" in queryAtEq) {
					if (!allowIncompleteFallback) return false;
					hasAnyWarning = true;
					steps.push({ markdown: rawFull, kind: "text", warning: "Incomplete expression", line: sourceLine });
					return true;
				}
				if (queryAtEq.rhs === undefined) {
					return handleFunctionQuery(queryAtEq.target, prefix, suffix, sourceLine, true);
				}
			}
			const queryFunc = parseFunctionTarget(bodyClean, getParseOptions(), { inQuery: true, defs: funcs });
			if (queryFunc) {
				return handleFunctionQuery(queryFunc, prefix, suffix, sourceLine, true);
			}

			// 1a. Target variable query ("find acceleration", "what is kinetic energy", "solve for final velocity")
			const targetVar = parseVariableTarget(bodyClean);
			if (targetVar) {
				hasExplicitFormulaOrCalc = true;

				// Try resolving immediately using current notebook state so later redefinitions don't corrupt earlier queries
				const existing = env.get(targetVar.id) ?? env.get(aliases.get(targetVar.id) ?? "");
				if (existing && matchesQuantityName(targetVar.id,bodyClean,existing)) {
					const solution = targetResult(targetVar, bodyClean, existing);
					steps.push({
						markdown: joinWrapped(prefix, solution, suffix),
						kind: "calculation",
						line: sourceLine,
					});
					return true;
				}

				for (const eq of equations) {
					if (eq.resolved) continue;
					const solved = solveEquationForUnknown(eq.lhs, eq.rhs, env, targetVar.id);
					if (!solved) continue;
					eq.resolved = true;
					if (solved.outcome.ok) {
						const substMap = buildSubstitutionMap(solved.expr, env);
						const exprLatex = formatExprLatex(solved.expr);
						const substLatex = formatExprLatex(solved.expr, substMap);
						const solution = targetResult(targetVar, bodyClean, solved.outcome.quantity, exprLatex, substLatex);
						if (solved.target.id === eq.lhs.id) {
							setExplicitVar(targetVar, solved.outcome.quantity, eq.line);
						} else {
							setDerivedVar(targetVar.id, solved.outcome.quantity, collectVarIds(solved.expr));
						}
						steps.push({
							markdown: joinWrapped(prefix, solution, suffix),
							kind: "calculation",
							line: sourceLine,
						});
						resolvePending(false);
					} else {
						hasAnyWarning = true;
						steps.push({
							markdown: joinWrapped(prefix, wrapInlineMath(`${targetVar.latex} = ${formatExprLatex(solved.expr)}`), suffix),
							kind: "math",
							warning: solved.outcome.warning,
							line: sourceLine,
						});
					}
					return true;
				}

				const physicsSolved = solveRequestedPhysicsTarget(targetVar, env, bodyClean);
				if (physicsSolved && !("warning" in physicsSolved) && physicsSolved.outcome.ok) {
					const substMap = buildSubstitutionMap(physicsSolved.expr, env);
					const exprLatex = formatExprLatex(physicsSolved.expr);
					const substLatex = formatExprLatex(physicsSolved.expr, substMap);
					const solution = targetResult(targetVar, bodyClean, physicsSolved.outcome.quantity, exprLatex, substLatex);
					if (!physicsSolved.magnitudeOnly) setDerivedVar(targetVar.id, physicsSolved.outcome.quantity, collectVarIds(physicsSolved.expr));
					steps.push({
						markdown: joinWrapped(prefix, solution, suffix),
						kind: "calculation",
						calculated: true,
						line: sourceLine,
					});
					resolvePending(false);
					return true;
				}

				// Otherwise defer until out-of-order givens arrive
				const stepIndex = steps.length;
				const label = `Find ${wrapInlineMath(targetVar.latex)}`;
				steps.push({ markdown: joinWrapped(prefix, label, suffix), kind: "text", line: sourceLine });
				deferredQueries.push({
					kind: "target",
					stepIndex,
					line: sourceLine,
					prefix,
					suffix,
					target: targetVar,
					rawLabel: bodyClean,
					resolved: false,
				});
				return true;
			}

			// 1b. Expression query ("calculate 3 plus 4 times 2", "what is square root of 144")
			const parsed = parseExpression(query.body, getParseOptions());
			if (parsed.ok) {
				// Avoid interpreting conversational "What is that?" / "What is this?" as math
				if ((query.verb === "what is" || query.verb === "what's") && isBareResultRef(parsed.ast)) {
					return false;
				}
				hasExplicitFormulaOrCalc = true;
				const fnCtx = getFnContext();
				const missing = findUndefinedVars(parsed.ast, env, fnCtx);
				if (missing.length === 0) {
					const outcome = evaluateExpr(parsed.ast, env, 0, fnCtx);
					if (outcome.ok) {
						const calcLatex = formatCalculationLatex(null, parsed.ast, env, outcome.quantity, undefined, false, fnCtx);
						steps.push({
							markdown: joinWrapped(prefix, wrapInlineMath(calcLatex), suffix),
							kind: "calculation",
							line: sourceLine,
						});
						recordCalcResult(outcome.quantity);
					} else {
						hasAnyWarning = true;
						const exprLatex = formatExprLatex(parsed.ast);
						steps.push({
							markdown: joinWrapped(prefix, wrapInlineMath(exprLatex), suffix),
							kind: "math",
							warning: outcome.warning,
							line: sourceLine,
						});
					}
				} else {
					// Defer until out-of-order assignments/equations/functions are resolved
					const stepIndex = steps.length;
					steps.push({
						markdown: joinWrapped(prefix, wrapInlineMath(formatExprLatex(parsed.ast)), suffix),
						kind: "math",
						line: sourceLine,
					});
					deferredQueries.push({
						kind: "expr",
						stepIndex,
						line: sourceLine,
						prefix,
						suffix,
						expr: parsed.ast,
						resolved: false,
					});
				}
				return true;
			}

			if (parsed.reason === "no_prev_result") {
				hasAnyWarning = true;
				steps.push({
					markdown: rawFull,
					kind: "text",
					warning: parsed.message,
					line: sourceLine,
				});
				return true;
			}

			if (parsed.reason === "incomplete" || parsed.reason === "too_complex") {
				if (!allowIncompleteFallback) return false;
				hasAnyWarning = true;
				steps.push({
					markdown: rawFull,
					kind: "text",
					warning: parsed.reason === "incomplete" ? "Incomplete expression" : parsed.message,
					line: sourceLine,
				});
				return true;
			}
			// Non-math English question like "What is Newton's second law?" -> fall through to prose
			return false;
		}

		// 1.5. Function binding form: "<func> at <var> equals <val>" (query for v(1), or with second "= rhs")
		const atEq = splitFunctionAtEq(core, getParseOptions(), funcs);
		if (atEq) {
			if ("incomplete" in atEq) {
				if (!allowIncompleteFallback) return false;
				hasAnyWarning = true;
				steps.push({ markdown: rawFull, kind: "text", warning: "Incomplete expression", line: sourceLine });
				return true;
			}
			if (atEq.rhs !== undefined) {
				if (handleFunctionEquality(atEq.target, atEq.rhs, atEq.verb ?? "eq", rawFull, prefix, suffix, sourceLine, allowIncompleteFallback)) {
					return true;
				}
			} else {
				return handleFunctionQuery(atEq.target, prefix, suffix, sourceLine, false);
			}
		}

		// 2. Assignment or Equation ("LHS = RHS", "initial velocity is 5 m/s", "v(t) = t^2 - 4", "Velocity at one equals one squared -4")
		const eq = splitTopLevelEquality(core);
		if (eq) {
			const lhsVar = parseVariableTarget(eq.lhs);
			const lhsFunc = parseFunctionTarget(eq.lhs, getParseOptions(), { onLhs: true, defs: funcs });
			if (lhsFunc) {
				return handleFunctionEquality(lhsFunc, eq.rhs, eq.verb, rawFull, prefix, suffix, sourceLine, allowIncompleteFallback);
			}

			if (lhsVar) {
				if (!eq.rhs) {
					if (!allowIncompleteFallback) return false;
					hasAnyWarning = true;
					steps.push({ markdown: rawFull, kind: "text", warning: "Incomplete expression", line: sourceLine });
					return true;
				}
				if (!lastResult && eq.verb !== "is" && /^(?:this|that)$/i.test(eq.rhs)) {
					hasAnyWarning = true;
					steps.push({ markdown: rawFull, kind: "text", warning: "No previous result. Say a calculation first.", line: sourceLine });
					return true;
				}
				const rhsParsed = parseExpression(eq.rhs, getParseOptions(lhsVar.id));
				if (rhsParsed.ok) {
					const fnCtx = getFnContext();
					const rhsVars = collectVarIds(rhsParsed.ast);
					const rhsMissing = findUndefinedVars(rhsParsed.ast, env, fnCtx);
					const rhsLatex = formatExprLatex(rhsParsed.ast);
					// Show the expression now. A pause after e.g. sin(37) mustn't
					// give Y a value while "times time ..." is still being spoken.
					if (options.composing && sourceLine === lines.length - 1 && hasComputationStructure(rhsParsed.ast)
						&& (rhsParsed.ast.kind === "binary" || rhsParsed.ast.kind === "call")) {
						hasExplicitFormulaOrCalc = true;
						steps.push({
							markdown: joinWrapped(prefix, wrapInlineMath(lhsVar.latex + " = " + rhsLatex), suffix),
							kind: "math", line: sourceLine, composing: "calculating",
						});
						return true;
					}
					if (rhsVars.length === 0 && rhsMissing.length === 0) {
						// Constant / direct numeric / result-ref / defined-fn assignment (e.g. "initial velocity is 5 m/s", "x = 2 + 3", "a = (v(3)-v(1))/2")
						const outcome = evaluateExpr(rhsParsed.ast, env, 0, fnCtx);
						if (outcome.ok) {
							const assumed = context.assumeSI ? omittedMotionUnit(lhsVar.id, rhsParsed.ast, outcome.quantity) : undefined;
							const quantity = assumed ? { ...outcome.quantity, dim: assumed } : outcome.quantity;
							setExplicitVar(lhsVar, withQuantityName(eq.lhs,quantity), sourceLine);
							if (hasComputationStructure(rhsParsed.ast)) {
								hasExplicitFormulaOrCalc = true;
								const calcLatex = formatCalculationLatex(lhsVar.latex, rhsParsed.ast, env, outcome.quantity, lhsVar.id, true, fnCtx);
								steps.push({
									markdown: joinWrapped(prefix, wrapInlineMath(calcLatex), suffix),
									kind: "calculation",
									line: sourceLine,
								});
								recordCalcResult(outcome.quantity, lhsVar.id);
							} else {
								steps.push({
									markdown: joinWrapped(prefix, wrapInlineMath(`${lhsVar.latex} = ${assumed ? formatQuantityLatex(quantity, lhsVar.id) : rhsLatex}`), suffix),
									...(assumed ? { assumedUnit: formatDimensionPlain(assumed) } : {}),
									kind: "math",
									line: sourceLine,
								});
							}
							resolvePending(false);
						} else {
							hasAnyWarning = true;
							steps.push({
								markdown: joinWrapped(prefix, wrapInlineMath(`${lhsVar.latex} = ${rhsLatex}`), suffix),
								kind: "math",
								warning: outcome.warning,
								line: sourceLine,
							});
						}
					} else {
						// Symbolic equation (e.g. "a = (v_f - v_i) / t", "F = m * a", "v_1 = d_1 / t_1")
						hasExplicitFormulaOrCalc = true;
						steps.push({
							markdown: joinWrapped(prefix, wrapInlineMath(`${lhsVar.latex} = ${rhsLatex}`), suffix),
							kind: "math",
							line: sourceLine,
						});
						if (rhsMissing.length === 0) {
							evaluateForwardAssignmentNow(lhsVar, rhsParsed.ast, sourceLine);
							resolvePending(false);
						} else {
							equations.push({ lhs: lhsVar, rhs: rhsParsed.ast, line: sourceLine, resolved: false });
							resolvePending(false);
						}
					}
					return true;
				}
				if (rhsParsed.reason === "no_prev_result") {
					hasAnyWarning = true;
					steps.push({
						markdown: rawFull,
						kind: "text",
						warning: rhsParsed.message,
						line: sourceLine,
					});
					return true;
				}
				if (rhsParsed.reason === "incomplete" || rhsParsed.reason === "too_complex") {
					if (!allowIncompleteFallback) return false;
					hasAnyWarning = true;
					steps.push({
						markdown: rawFull,
						kind: "text",
						warning: rhsParsed.reason === "incomplete" ? "Incomplete expression" : rhsParsed.message,
						line: sourceLine,
					});
					return true;
				}
				// "Time is running out" / "Force is a vector" -> non_math -> preserve as prose!
				return false;
			}

			if (eq.verb === "eq" && allowIncompleteFallback) {
				const left = parseExpression(eq.lhs, getParseOptions());
				const right = parseExpression(eq.rhs, getParseOptions());
				if (left.ok && (!eq.rhs || (!right.ok && right.reason === "incomplete"))) {
					hasAnyWarning = true;
					steps.push({ markdown: rawFull, kind: "text", line: sourceLine, warning: "Incomplete expression" });
					return true;
				}
			}
			// Reversed equation: compound LHS = single variable RHS (e.g. "m * a = F")
			if ((eq.verb === "eq" || (eq.verb === "is" && /\b(?:times|divided by|plus|minus)\b/i.test(eq.lhs))) && eq.lhs && eq.rhs) {
				const rhsVar = parseVariableTarget(eq.rhs);
				const lhsParsed = parseExpression(eq.lhs, getParseOptions());
				if (rhsVar && lhsParsed.ok) {
					hasExplicitFormulaOrCalc = true;
					const lhsLatex = formatExprLatex(lhsParsed.ast);
					steps.push({
						markdown: joinWrapped(prefix, wrapInlineMath(`${lhsLatex} = ${rhsVar.latex}`), suffix),
						kind: "math",
						line: sourceLine,
					});
					if (findUndefinedVars(lhsParsed.ast, env).length === 0) {
						evaluateForwardAssignmentNow(rhsVar, lhsParsed.ast, sourceLine);
						resolvePending(false);
					} else {
						equations.push({ lhs: rhsVar, rhs: lhsParsed.ast, line: sourceLine, resolved: false });
						resolvePending(false);
					}
					return true;
				}
				// Both sides are compound expressions (e.g. "3 + 4 = 7")
				const rhsParsed = parseExpression(eq.rhs, getParseOptions());
				if (lhsParsed.ok && rhsParsed.ok) {
					const lhsLatex = formatExprLatex(lhsParsed.ast);
					const rhsLatex = formatExprLatex(rhsParsed.ast);
					hasExplicitFormulaOrCalc = true;
					const solved = solveBalance(lhsParsed.ast, rhsParsed.ast, env);
					const checkSquare = (node:ExprNode) => node.kind === "binary" && node.op === "^" &&
						node.right.kind === "number" && node.right.value === 2 && findUndefinedVars(node.left,env).length === 1;
					const ambiguous = !solved && (checkSquare(lhsParsed.ast) || checkSquare(rhsParsed.ast));
					const warning = ambiguous ? "Check both signs before choosing a square root." :
						!solved && !(options.composing && sourceLine === lines.length - 1)
							? numericBalanceWarning(lhsParsed.ast, rhsParsed.ast) : undefined;
					if (!solved && (findUndefinedVars(lhsParsed.ast, env).length + findUndefinedVars(rhsParsed.ast, env).length > 1)) {
						balances.push({ left: lhsParsed.ast, right: rhsParsed.ast, line: sourceLine, resolved: false });
					}
					const growing = solved && options.composing && sourceLine === lines.length - 1;
					let solution = "";
					if (solved && !growing) {
						setExplicitVar(solved.target, solved.quantity, sourceLine);
						recordCalcResult(solved.quantity, solved.target.id);
						solution = " \\quad\\Rightarrow\\quad " + solved.target.latex + " = " + formatQuantityLatex(solved.quantity);
					}
					steps.push({
						markdown: joinWrapped(prefix, wrapInlineMath(lhsLatex + " = " + rhsLatex + solution), suffix),
						kind: solution ? "calculation" : "math",
						line: sourceLine,
						...(growing ? { composing: "calculating" } : {}),
						...(warning ? {warning} : {}),
					});
					if (solution) resolvePending(false);
					return true;
				}
			}

			return false;
		}

		// 2.5. Standalone function call or symbolic reference ("velocity at one", "velocity at three", "v(1)", "v of t", "f of x")
		const standaloneFunc = parseFunctionTarget(core, getParseOptions(), { defs: funcs });
		if (standaloneFunc) {
			return handleFunctionQuery(standaloneFunc, prefix, suffix, sourceLine, false);
		}

		// 3. Standalone math expression (e.g. "5 times 32", "5 x 32", "that times two", "square root of 144", "5 m + 3 s", "v(3) - v(1)")
		const standalone = parseExpression(core, getParseOptions());
		if (standalone.ok) {
			if (standalone.ast.kind === "var" && /^(?:[vp]_(?:[if]_)?[A-D](?:_[xyz])?|m_[A-D]|K_[if])$/.test(standalone.ast.symbol.id)) {
				steps.push({ markdown: joinWrapped(prefix, wrapInlineMath(standalone.ast.symbol.latex), suffix), kind: "math", line: sourceLine });
				return true;
			}
			if (hasComputationStructure(standalone.ast)) {
				// Keep the one-operation calculator instant. A bare sum or
				// product with nested terms can be part of a longer equation.
				const ast = standalone.ast;
				if (options.composing && sourceLine === lines.length - 1 && ast.kind === "binary"
					&& (hasComputationStructure(ast.left) || hasComputationStructure(ast.right))) {
					hasExplicitFormulaOrCalc = true;
					steps.push({ markdown: joinWrapped(prefix, wrapInlineMath(formatExprLatex(ast)), suffix),
						kind: "math", line: sourceLine, composing: "calculating" });
					return true;
				}
				const fnCtx = getFnContext();
				const missing = findUndefinedVars(standalone.ast, env, fnCtx);
				if (missing.length === 0) {
					hasExplicitFormulaOrCalc = true;
					const outcome = evaluateExpr(standalone.ast, env, 0, fnCtx);
					if (outcome.ok) {
						const calcLatex = formatCalculationLatex(null, standalone.ast, env, outcome.quantity, undefined, false, fnCtx);
						steps.push({
							markdown: joinWrapped(prefix, wrapInlineMath(calcLatex), suffix),
							kind: "calculation",
							line: sourceLine,
						});
						recordCalcResult(outcome.quantity);
					} else {
						hasAnyWarning = true;
						steps.push({
							markdown: joinWrapped(prefix, wrapInlineMath(formatExprLatex(standalone.ast)), suffix),
							kind: "math",
							warning: outcome.warning,
							line: sourceLine,
						});
					}
					return true;
				}
				// Symbolic expression with variables (e.g. "x squared plus 2 x plus 1") -> format cleanly as math
				steps.push({
					markdown: joinWrapped(prefix, wrapInlineMath(formatExprLatex(standalone.ast)), suffix),
					kind: "math",
					line: sourceLine,
				});
				return true;
			}
			// Bare number with explicit unit (e.g. "5 meters per second") -> format as math (never bare "this"/"that")
			if (standalone.ast.kind === "number" && standalone.ast.unit && !standalone.ast.fromResultRef) {
				steps.push({
					markdown: joinWrapped(prefix, wrapInlineMath(formatExprLatex(standalone.ast)), suffix),
					kind: "math",
					line: sourceLine,
				});
				return true;
			}
			// Bare single word/number without operators -> leave as prose (avoid turning "A", "one", or "this" into math)
			return false;
		}

		if (standalone.reason === "no_prev_result") {
			hasAnyWarning = true;
			steps.push({
				markdown: rawFull,
				kind: "text",
				warning: standalone.message,
				line: sourceLine,
			});
			return true;
		}

		if (
			allowIncompleteFallback
			&& (standalone.reason === "incomplete" || standalone.reason === "too_complex")
			&& looksLikeIncompleteMathAttempt(core)
		) {
			hasAnyWarning = true;
			steps.push({
				markdown: rawFull,
				kind: "text",
				warning: standalone.reason === "incomplete" ? "Incomplete expression" : standalone.message,
				line: sourceLine,
			});
			return true;
		}

		return false;
	};

	const processRawClause = (rawClause: string, sourceLine: number): void => {
		const trimmed = rawClause.trim();
		if (!trimmed) return;
		if (trimmed.length > MAX_LINE_LENGTH) {
			hasAnyWarning = true;
			steps.push({ markdown: trimmed, kind: "text", warning: "Line exceeds maximum supported length", line: sourceLine });
			return;
		}

		const { core: unpunct, punct } = stripTrailingPunct(trimmed);
		const eq = splitTopLevelEquality(unpunct);
		const label = eq && vectorTarget(eq.lhs);
		const vectorPair = (!eq || label) && vectorExpression(eq?.rhs ?? unpunct, getParseOptions(), env);
		if (vectorPair) {
			const { expression, value, warning } = vectorPair;
			const result = value && value !== expression ? " = " + value : "";
			const markdown = wrapInlineMath((label ? label.latex + " = " : "") + expression + result);
			steps.push({ markdown, kind: result ? "calculation" : "math", line: sourceLine, ...(warning && { warning }) });
			if (label) {
				if (value) varMeta.set(label.id, { id: label.id, label: label.latex, value, line: sourceLine });
				else varMeta.delete(label.id);
				// One entry in the margin, two full-precision signed values
				// available for subsequent component and magnitude calculations.
				if (label.componentBase) {
					for (const axis of ["x", "y"] as const) {
						const id = label.componentBase + "_" + axis;
						varMeta.delete(id);
						if (vectorPair.components) setDerivedVar(id, vectorPair.components[axis]);
						else env.delete(id);
					}
					resolvePending(false);
				}
			}
			hasExplicitFormulaOrCalc = true;
			return;
		}
		const wrappers = extractReasoningWrappers(unpunct);

		// First pass: try clean exact math matches without triggering incomplete-phrase fallback
		for (const w of wrappers) {
			const suffix = w.suffix ? `${w.suffix}${punct}` : "";
			if (handleCoreStatement(trimmed, w.prefix, w.core, suffix, sourceLine, false)) {
				return;
			}
		}

		// Second pass: allow incomplete-expression warning detection on intentional math phrases
		for (const w of wrappers) {
			const suffix = w.suffix ? `${w.suffix}${punct}` : "";
			if (handleCoreStatement(trimmed, w.prefix, w.core, suffix, sourceLine, true)) {
				return;
			}
		}

		const vector = formatSpokenVector(trimmed);
		if (vector) {
			steps.push({ markdown: vector, kind: "math", line: sourceLine });
			return;
		}
		// Pure prose fallback: preserve verbatim
		steps.push({ markdown: trimmed, kind: "text", line: sourceLine });
	};

	// --- Pass 1: Process all input lines chronologically ---
	for (const entry of boundedLines) {
		const trimmed = entry.text.trim();
		if (!trimmed) continue;
		const sourceLine = entry.line;
		if (options.notes?.has(sourceLine)) {
			steps.push({ markdown: entry.text, kind: "text", line: sourceLine });
			continue;
		}

		// Preserve already-formatted math lines verbatim (and softly extract simple assignments/equations)
		if (containsFormattedMath(trimmed)) {
			const wholeInner = extractWholeFormattedMath(trimmed);
			if (wholeInner !== null) {
				steps.push({ markdown: trimmed, kind: "math", line: sourceLine });
				const simplified = simplifySimpleTex(wholeInner);
				if (simplified) {
					const eq = splitTopLevelEquality(simplified);
					if (eq) {
						const lhsFunc = parseFunctionTarget(eq.lhs, getParseOptions(), { onLhs: true, defs: funcs });
						if (lhsFunc && eq.rhs) {
							if (lhsFunc.isParamSignature && lhsFunc.arg.kind === "var") {
								const rhsParsed = parseExpression(eq.rhs, getParseOptions());
								if (rhsParsed.ok) {
									const { param: normParam, body: normBody } = normalizeBodyParamCase(
										lhsFunc.fn,
										lhsFunc.arg.symbol,
										rhsParsed.ast,
										eq.rhs,
										env,
									);
									hasExplicitFormulaOrCalc = true;
									defineFunction(lhsFunc.fn, normParam, normBody, sourceLine);
									resolvePending(false);
								}
							} else {
								const fnCtx = getFnContext();
								const argEval = evaluateExpr(lhsFunc.arg, env, 0, fnCtx);
								const rhsParsed = parseExpression(eq.rhs, getParseOptions(lhsFunc.fn.id));
								if (argEval.ok && rhsParsed.ok && findUndefinedVars(rhsParsed.ast, env, fnCtx).length === 0) {
									const out = evaluateExpr(rhsParsed.ast, env, 0, fnCtx);
									if (out.ok) {
										const callLatex = formatFuncCallLatex(lhsFunc.fn, lhsFunc.arg, buildSubstitutionMap(lhsFunc.arg, env));
										setFuncPointValue(lhsFunc.fn, argEval.quantity, out.quantity, callLatex, sourceLine);
										resolvePending(false);
									}
								}
							}
						} else {
							const lhsVar = parseVariableTarget(eq.lhs);
							if (lhsVar && eq.rhs) {
								const rhsParsed = parseExpression(eq.rhs, getParseOptions(lhsVar.id));
								if (rhsParsed.ok) {
									const fnCtx = getFnContext();
									const rhsVars = collectVarIds(rhsParsed.ast);
									if (rhsVars.length === 0 && findUndefinedVars(rhsParsed.ast, env, fnCtx).length === 0) {
										const out = evaluateExpr(rhsParsed.ast, env, 0, fnCtx);
										if (out.ok) {
											setExplicitVar(lhsVar, out.quantity, sourceLine);
											resolvePending(false);
										}
									} else {
										hasExplicitFormulaOrCalc = true;
										if (findUndefinedVars(rhsParsed.ast, env, fnCtx).length === 0) {
											evaluateForwardAssignmentNow(lhsVar, rhsParsed.ast, sourceLine);
											resolvePending(false);
										} else {
											equations.push({ lhs: lhsVar, rhs: rhsParsed.ast, line: sourceLine, resolved: false });
											resolvePending(false);
										}
									}
								}
							}
						}
					}
				}
			} else {
				// Mixed prose + already formatted $...$ -> preserve untouched!
				steps.push({ markdown: trimmed, kind: "text", line: sourceLine });
			}
			continue;
		}

		// Split multi-sentence / multi-assignment spoken lines
		if (trimmed.length > MAX_LINE_LENGTH) {
			steps.push({ kind: "text", markdown: trimmed, warning: "Line too long for automatic formatting.", line: sourceLine });
			continue;
		}
		const sentences = mathSentences(splitSentences(trimmed));
		for (const sentence of sentences) {
			if (uncertainStatement(sentence)) {
				steps.push({kind:"text",markdown:sentence,line:sourceLine});
				continue;
			}
			const normalized = normalizeSpokenEquation(sentence, context.motion);
			const motion = readMotion(normalized);
			if (motion) {
				setExplicitVar({ id: "v_i", latex: "v_i" }, motion.initial, sourceLine);
				setExplicitVar({ id: "v_f", latex: "v_f" }, motion.speed, sourceLine);
				setExplicitVar({ id: "t", latex: "t" }, motion.time, sourceLine);
				const parts = motion.match.slice(1);
				parts[1] = wrapInlineMath("v_i = " + formatQuantityLatex(motion.initial, "v_i"));
				parts[3] = wrapInlineMath("v_f = " + formatQuantityLatex(motion.speed, "v_f"));
				parts[5] = wrapInlineMath("t = " + formatQuantityLatex(motion.time, "t"));
				steps.push({ kind: "math", markdown: parts.join(""), line: sourceLine });
				resolvePending(false);
				continue;
			}
			const clauses = splitCompoundClauses(normalized);
			for (const clause of clauses) {
				// "Save this" can refer to the last visible automatic preview.
				if (!hasExplicitFormulaOrCalc && !hasAnyWarning && /\b(?:this|that|previous result|last result)\b/i.test(clause)) {
					const preview = inferUniquePhysicsTarget(env);
					if (preview && "outcome" in preview && preview.outcome.ok) lastResult = preview.outcome.quantity;
				}
				const before = steps.length;
				const pending = deferredQueries.length;
				processRawClause(clause, sourceLine);
				const tail = steps.at(-1);
				if (steps.length > before && (tail?.warning || tail?.composing || deferredQueries.length > pending)) {
					// A failed calculation has no previous-result value. Never
					// silently bind "this" to an unrelated earlier calculation.
					lastResult = finalResult = undefined;
					if (tail?.warning) hasAnyWarning = true;
					const assignment = splitTopLevelEquality(stripTrailingPunct(clause).core);
					const lhs = assignment && parseVariableTarget(assignment.lhs);
					if (lhs) forgetValue(lhs.id);
				}
			}
		}
	}

	// --- Pass 2: Final resolution of any remaining deferred equations/queries (including physics library targets) ---
	resolvePending(true);

	// --- Pass 3: Report warnings for any deferred explicit queries still unresolved ---
	for (const q of deferredQueries) {
		if (q.resolved) continue;

		if (q.kind === "func") {
			hasAnyWarning = true;
			const callLatex = formatFuncCallLatex(q.target.fn, q.target.arg, buildSubstitutionMap(q.target.arg, env));
			const trace = evaluateFuncCallWithTrace(q.target.fn, q.target.arg, env, getFnContext());
			const warning = trace.ok ? `Function ${q.target.fn.id} is not defined` : trace.warning;
			steps[q.stepIndex] = {
				markdown: joinWrapped(
					q.prefix,
					q.isExplicitVerb ? `Find ${wrapInlineMath(callLatex)}` : wrapInlineMath(callLatex),
					q.suffix,
				),
				kind: q.isExplicitVerb ? "text" : "math",
				warning,
				line: q.line,
			};
			continue;
		}

		if (q.kind === "expr") {
			const fnCtx = getFnContext();
			const outcome = evaluateExpr(q.expr, env, 0, fnCtx);
			if (outcome.ok) {
				const calcLatex = formatCalculationLatex(null, q.expr, env, outcome.quantity, undefined, false, fnCtx);
				steps[q.stepIndex] = {
					markdown: joinWrapped(q.prefix, wrapInlineMath(calcLatex), q.suffix),
					kind: "calculation",
					line: q.line,
				};
				recordCalcResult(outcome.quantity);
			} else {
				hasAnyWarning = true;
				steps[q.stepIndex] = {
					markdown: joinWrapped(q.prefix, wrapInlineMath(formatExprLatex(q.expr)), q.suffix),
					kind: "math",
					warning: outcome.warning,
					line: q.line,
				};
			}
			continue;
		}

		// Target query still unresolved: check for unit mismatch warning before generic missing-values warning
		const physicsSolved = solveRequestedPhysicsTarget(q.target, env, q.rawLabel);
		if (physicsSolved && "warning" in physicsSolved) {
			hasAnyWarning = true;
			steps[q.stepIndex] = {
				markdown: joinWrapped(q.prefix, `Find ${wrapInlineMath(q.target.latex)}`, q.suffix),
				kind: "text",
				warning: physicsSolved.warning,
				line: q.line,
			};
			continue;
		}

		// Name the missing inputs when the learner already gave the formula.
		const equation = equations.find(eq => !eq.resolved && eq.lhs.id === q.target.id);
		const missing = equation ? findUndefinedVars(equation.rhs, env) : [];
		hasAnyWarning = true;
		steps[q.stepIndex] = {
			markdown: joinWrapped(q.prefix, `Find ${wrapInlineMath(q.target.latex)}`, q.suffix),
			kind: "text",
			warning: missing.length ? `Missing values for ${q.rawLabel}. Give ${missing.map(variableName).join(", ")}.` : `Missing values to calculate ${q.rawLabel}`,
			line: q.line,
		};
	}

	// --- Pass 4: Implicit unique common physics target from givens ---
	if (!hasExplicitFormulaOrCalc && !hasAnyWarning && !steps.some(step=>step.composing || step.warning)) {
		const inferred = inferUniquePhysicsTarget(env);
		if (inferred && "warning" in inferred) {
			const given = steps.findLast(step=>step.kind === "math");
			if (given) given.warning = inferred.warning;
		} else if (inferred) {
			const substMap = buildSubstitutionMap(inferred.expr, env);
			const exprLatex = formatExprLatex(inferred.expr);
			const substLatex = formatExprLatex(inferred.expr, substMap);
			if (inferred.outcome.ok) {
				const valLatex = formatQuantityLatex(inferred.outcome.quantity, inferred.target.id);
				steps.push({
					inferred:inferred.target.id,
					markdown: wrapInlineMath(`${inferred.target.latex} = ${exprLatex} = ${substLatex} = ${valLatex}`),
					kind: "calculation",
				});
				finalResult = wrapInlineMath(valLatex);
			} else {
				// Keep the learner's line intact, including in submitted work.
				// A rejected inferred formula is only a local note.
				const given = steps.findLast(step=>step.kind === "math");
				if (given) given.warning = inferred.outcome.warning;
			}
		}
	}

	const tail = steps.at(-1);
	if (tail?.warning || tail?.composing) finalResult = undefined;
	if (tail && tail.warning === "Incomplete expression") {
		const preview = unfinishedPreview(tail.markdown);
		if (preview) tail.preview = preview;
		if (options.composing && tail.line === lines.length - 1) {
			delete tail.warning;
			tail.composing = "incomplete";
		}
	}
	const variables = [...varMeta.values()];
	if (lines.length > MAX_LINES) {
		steps.push({ kind: "text", markdown: lines.slice(MAX_LINES).join("\n"), warning: "Further lines were kept as spoken. Start a new draft to continue calculating." });
		return { steps, variables };
	}
	const motion = motionGraph(graphInputs);
	return { steps, variables, ...(funcs.size ? { curves: sampleCurves(env, getFnContext()) } : {}), ...(motion ? {motion} : {}), ...(finalResult !== undefined ? {result:finalResult} : {}) };
}
