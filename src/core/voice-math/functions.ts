import type { ExprNode, FunctionDef, Quantity, VarSymbol } from "./types.ts";
import { getExpectedVarDims, lookupPhysicsPhrase } from "./lexicon.ts";
import {
	collectVarIds, formatExprLatex, parseExpression, parseVariableTarget, type ParseOptions,
} from "./parser.ts";
import {
	DIM_NONE, formatDimensionPlain, formatNumberLatex, isDimensionless, sameDimension,
} from "./units.ts";

export interface ParsedFunctionTarget {
	readonly fn: VarSymbol;
	readonly arg: ExprNode;
	readonly style: "paren" | "of" | "at" | "at_eq";
	readonly boundVar?: VarSymbol;
	readonly isParamSignature: boolean;
	readonly rawHead: string;
}

export interface FunctionAtEqSplit {
	readonly target: ParsedFunctionTarget;
	readonly rhs?: string;
	readonly verb?: "eq" | "is";
}

export interface FunctionTargetParseMode {
	/** True when parsing the LHS of an equality (`=`, `equals`, `is`). */
	readonly onLhs?: boolean;
	/** True when preceded by an explicit query verb (`find`, `what is`, `calculate`, `evaluate`). */
	readonly inQuery?: boolean;
	/** Optional map of currently defined functions (used to infer parameter targetVarId for unit disambiguation). */
	readonly defs?: ReadonlyMap<string, FunctionDef>;
}

const BUILTIN_FN_HEADS = new Set([
	"sin", "sine", "cos", "cosine", "tan", "tangent",
	"ln", "log", "abs", "sqrt", "cbrt",
	"square root", "cube root", "root", "natural log", "absolute value",
]);

/** Heads that prefer function notation for `"<head> of <0..99>"` even before a function definition exists. */
const PREFERRED_FUNCTION_OF_HEADS = new Set([
	"f", "g", "v", "a", "x", "y",
	"velocity", "acceleration", "position", "speed",
]);

/** Heads allowed for bare standalone `"<head> at <arg>"` without `=`, query verb, or prior definition. */
const BARE_AT_ALLOWED_HEADS = new Set([
	"velocity", "speed", "acceleration", "position", "displacement", "height",
	"momentum", "angular velocity", "angular acceleration",
	"f", "g", "v", "x", "y",
]);

const KINEMATIC_TIME_FUNCS = new Set(["v", "a", "x", "s", "h", "y", "Delta_x"]);

const THERMAL_CONTEXT_RE = /\b(?:temperature|kelvins?|celsius|fahrenheit|K)\b/i;

/** Only normalize a candidate for the math parser. The original sentence
 * remains the fallback if the rest turns out to be ordinary reasoning. */
export function functionWording(text: string, defs: ReadonlyMap<string, FunctionDef>): string {
	const definition = /^define (?:the function )?(.{1,80}?) (?:as|by|to be) (.+)$/i.exec(text);
	if (definition && parseFunctionTarget(definition[1]!, {}, { onLhs: true, defs })?.isParamSignature) {
		return definition[1] + " = " + definition[2];
	}
	// "At t = 1 second, the velocity is ..." and "when x is 2, f equals ...".
	const at = /^(?:at|when) (?:time )?([a-z])\s*(?:=| equals? | is )\s*([^,]{1,50}),\s*(?:the )?([a-z]|velocity|acceleration|speed|position) (?:equals?|is|=) (.+)$/i.exec(text);
	if (at) return at[3] + " at " + at[1] + " = " + at[2] + " = " + at[4];

	const ask = /^(evaluate|find|calculate|compute|what is|what's) (.+)$/i.exec(text);
	const phrase = (ask?.[2] ?? text).replace(/^(?:the )?value of (?=.+ (?:at|of|when|evaluated at) )/i, "")
		.replace(/^(?:the )?function (?=[a-z](?: of |\())/i, "")
		.replace(/^(?:the )?(?:velocity|acceleration|position) function is (?=[vax](?: of |\())/i, "");
	let body = phrase;
	if (ask && defs.size === 1 && /^(?:it|(?:the )?function) (?:at|when) /i.test(phrase)) {
		const [def] = defs.values();
		body = phrase.replace(/^(?:it|(?:the )?function) /i, def!.fn.id + " ");
	}
	const evaluation = /^(.{1,80}?) (?:evaluated )?(?:at|when) (.+)$/i.exec(body);
	if (evaluation) {
		const [, name, arg] = evaluation;
		const signature = parseFunctionTarget(name!, {}, { defs });
		if (signature?.isParamSignature) body = signature.fn.id + " at " + arg;
		else if (parseFunctionHead(name!)) body = name + " at " + arg;
	}
	return ask ? ask[1] + " " + body : body;
}

/** Look up a defined function by exact ID first, then unique single-letter case fallback. */
export function lookupFuncDef(
	fnId: string,
	defs: ReadonlyMap<string, FunctionDef>,
): FunctionDef | undefined {
	const direct = defs.get(fnId);
	if (direct) return direct;
	if (/^[A-Za-z]$/.test(fnId)) {
		const alt = fnId === fnId.toLowerCase() ? fnId.toUpperCase() : fnId.toLowerCase();
		return defs.get(alt);
	}
	return undefined;
}

/** Build a canonical lookup key for an explicitly assigned function point value like v(1) or v(1 s). */
export function funcPointKey(fnId: string, qty: Quantity): string {
	const val = Object.is(qty.siValue, -0) || Math.abs(qty.siValue) < 1e-12
		? "0"
		: Number(qty.siValue.toPrecision(10)).toString();
	const d = qty.dim;
	const dimKey = `${d.m},${d.kg},${d.s},${d.A},${d.K},${d.mol}`;
	return `${fnId}@${val}|${dimKey}`;
}

/** Look up an explicitly assigned function point value (e.g. from `v(1) = 1^2 - 4`). */
export function lookupFuncValue(
	fnId: string,
	qty: Quantity,
	values?: ReadonlyMap<string, Quantity>,
	defs?: ReadonlyMap<string, FunctionDef>,
): Quantity | undefined {
	if (!values || values.size === 0) return undefined;
	const direct = values.get(funcPointKey(fnId, qty));
	if (direct) return direct;
	// Allow matching dimensionless value when queried with a compatible unit (e.g. v(1) assigned, queried as v(1 s))
	if (!isDimensionless(qty.dim)) {
		const param = inferParamTargetVarId(fnId, defs);
		if (param && checkParamDimension(param, qty)) return undefined;
		const scalarKey = funcPointKey(fnId, { siValue: qty.siValue, dim: DIM_NONE });
		const scalarHit = values.get(scalarKey);
		if (scalarHit) return scalarHit;
	}
	if (/^[A-Za-z]$/.test(fnId) && !defs?.has(fnId)) {
		const alt = fnId === fnId.toLowerCase() ? fnId.toUpperCase() : fnId.toLowerCase();
		const altDirect = values.get(funcPointKey(alt, qty));
		if (altDirect) return altDirect;
	}
	return undefined;
}

function isKnownFunctionId(fnId: string, knownFuncs?: ReadonlySet<string>): boolean {
	if (!knownFuncs || knownFuncs.size === 0) return false;
	if (knownFuncs.has(fnId)) return true;
	if (/^[A-Za-z]$/.test(fnId)) {
		const alt = fnId === fnId.toLowerCase() ? fnId.toUpperCase() : fnId.toLowerCase();
		return knownFuncs.has(alt);
	}
	return false;
}

function resolveFunctionSymbol(symbol: VarSymbol, defs?: ReadonlyMap<string, FunctionDef>): VarSymbol {
	if (!defs) return symbol;
	const found = lookupFuncDef(symbol.id, defs);
	return found ? found.fn : symbol;
}

function inferParamTargetVarId(fnId: string, defs?: ReadonlyMap<string, FunctionDef>): string | undefined {
	const def = defs ? lookupFuncDef(fnId, defs) : undefined;
	if (def) return def.param.id;
	if (KINEMATIC_TIME_FUNCS.has(fnId)) return "t";
	return undefined;
}

/** Parse a function head such as "velocity", "v", "f", "acceleration", "position", "v_x". */
export function parseFunctionHead(raw: string): { symbol: VarSymbol; rawHead: string } | null {
	const trimmed = raw.trim();
	if (!trimmed || trimmed.length > 80) return null;
	const headClean = trimmed.replace(/^the\s+/i, "").trim();
	if (!headClean) return null;
	if (BUILTIN_FN_HEADS.has(headClean.toLowerCase())) return null;
	const sym = parseVariableTarget(headClean);
	if (!sym) return null;
	if (sym.id === "Delta" || sym.id === "delta") return null;
	return { symbol: sym, rawHead: headClean };
}

/** True when `"<head> of <0..99>"` should be read as function notation instead of a numbered subscript. */
export function shouldPreferFunctionOf(
	rawHead: string,
	symbol: VarSymbol,
	knownFuncs?: ReadonlySet<string>,
): boolean {
	if (isKnownFunctionId(symbol.id, knownFuncs)) return true;
	const low = rawHead.trim().toLowerCase();
	// Preserve uppercase single-letter physics symbols like "F of 1" as subscripts unless F is a defined function
	if (rawHead.trim().length === 1 && rawHead.trim() !== low) return false;
	return PREFERRED_FUNCTION_OF_HEADS.has(low);
}

/** Split an equality inside the tail after `at <var> = ...` (e.g. `one equals one squared -4`). */
function splitTailEquality(text: string): { left: string; right: string; verb: "eq" | "is" } | null {
	let depth = 0;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i]!;
		if (ch === "(" || ch === "[") depth++;
		else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
		else if (ch === "=" && depth === 0) {
			return { left: text.slice(0, i).trim(), right: text.slice(i + 1).trim(), verb: "eq" };
		}
	}
	const eqWord = /^(.+?)\s+(?:is\s+equal\s+to|equals\s+to|equals|equal\s+to)(?:\s+(.*)|$)/i.exec(text);
	if (eqWord) {
		return { left: eqWord[1]!.trim(), right: (eqWord[2] ?? "").trim(), verb: "eq" };
	}
	const isWord = /^(.+?)\s+is(?:\s+(.*)|$)/i.exec(text);
	if (isWord) {
		return { left: isWord[1]!.trim(), right: (isWord[2] ?? "").trim(), verb: "is" };
	}
	return null;
}

/**
 * Parse `"<func> at <var> equals <val>"` (or `"when <var> = <val>"`), optionally followed by a second
 * equality `"equals <rhs>"` / `"is <rhs>"`.
 * Examples:
 * - `"velocity at t equals one"` -> query for `v(1)`
 * - `"velocity at t equals one second"` -> query for `v(1 s)`
 * - `"velocity at t equals one equals one squared -4"` -> evaluation `v(1) = 1^2 - 4`
 * - `"position at t = 2 seconds is 10 meters"` -> evaluation `x(2 s) = 10 m`
 */
export function splitFunctionAtEq(
	core: string,
	options: ParseOptions = {},
	defs?: ReadonlyMap<string, FunctionDef>,
): FunctionAtEqSplit | { incomplete: true } | null {
	const m = /^(.+?)\s+(?:at|when)\s+([A-Za-z]+(?:_[A-Za-z0-9]+)?)(?:\s*=\s*(.*)|\s+(?:is\s+equal\s+to|equals\s+to|equals|equal\s+to|is)(?:\s+(.*)|$))$/i.exec(core.trim());
	if (!m) return null;

	const head = parseFunctionHead(m[1]!);
	if (!head) return null;
	if (head.rawHead === "I" && !isKnownFunctionId("I", options.knownFuncs)) return null;
	if (head.rawHead.toLowerCase() === "a" && head.rawHead.length === 1 && !isKnownFunctionId("a", options.knownFuncs)) {
		return null;
	}

	const boundVar = parseVariableTarget(m[2]!);
	if (!boundVar) return null;
	if (boundVar.id === head.symbol.id) return null;

	const rest = (m[3] ?? m[4] ?? "").trim();
	if (!rest) return { incomplete: true };

	const resolvedFn = resolveFunctionSymbol(head.symbol, defs);
	const argOpts: ParseOptions = { ...options, targetVarId: boundVar.id };

	const tailEq = splitTailEquality(rest);
	if (tailEq && tailEq.left) {
		const argParsed = parseExpression(tailEq.left, argOpts);
		if (argParsed.ok) {
			if (!tailEq.right) return { incomplete: true };
			return {
				target: {
					fn: resolvedFn,
					arg: argParsed.ast,
					style: "at_eq",
					boundVar,
					isParamSignature: false,
					rawHead: head.rawHead,
				},
				rhs: tailEq.right,
				verb: tailEq.verb,
			};
		}
	}

	const argParsed = parseExpression(rest, argOpts);
	if (!argParsed.ok) {
		if (argParsed.reason === "incomplete") return { incomplete: true };
		return null;
	}

	return {
		target: {
			fn: resolvedFn,
			arg: argParsed.ast,
			style: "at_eq",
			boundVar,
			isParamSignature: false,
			rawHead: head.rawHead,
		},
	};
}

/** Extract `head(inside)` when the entire string ends with a matching `)` for the first `(`. */
function splitBalancedParenCall(text: string): { head: string; inside: string; attached: boolean } | null {
	const openIdx = text.indexOf("(");
	if (openIdx <= 0 || !text.endsWith(")")) return null;
	let depth = 0;
	for (let i = openIdx; i < text.length; i++) {
		const ch = text[i]!;
		if (ch === "(") depth++;
		else if (ch === ")") {
			depth--;
			if (depth === 0) {
				if (i !== text.length - 1) return null;
				const before = text.slice(0, openIdx);
				const inside = text.slice(openIdx + 1, i).trim();
				if (!inside) return null;
				return {
					head: before.trim(),
					inside,
					attached: !/\s$/.test(before),
				};
			}
		}
	}
	return null;
}

function isSimpleNumericFractionNode(node: ExprNode): boolean {
	return node.kind === "binary" && node.op === "/" && node.fraction === true
		&& node.left.kind === "number" && !node.left.unit
		&& node.right.kind === "number" && !node.right.unit;
}

/**
 * True when an AST is a simple atomic argument suitable for unparenthesized spoken `"of <arg>"` or `"at <arg>"`,
 * preventing compound expressions like `"distance of 1 divided by t_2"` or `"velocity at 3 minus velocity at 1"`
 * from swallowing trailing operators into the argument.
 */
function isSimpleSpokenFnArg(node: ExprNode): boolean {
	switch (node.kind) {
		case "number":
		case "var":
		case "group":
			return true;
		case "unary":
			return node.operand.kind === "number"
				|| node.operand.kind === "var"
				|| node.operand.kind === "group"
				|| isSimpleNumericFractionNode(node.operand);
		case "binary":
			return isSimpleNumericFractionNode(node);
		default:
			return false;
	}
}

function isSimpleSubscriptIntegerArg(node: ExprNode): boolean {
	return node.kind === "number"
		&& !node.unit
		&& !node.fromResultRef
		&& Number.isInteger(node.value)
		&& node.value >= 0
		&& node.value <= 99;
}

function isBareNumberWithUnit(node: ExprNode): boolean {
	if (node.kind === "unary") return isBareNumberWithUnit(node.operand);
	return node.kind === "number" && Boolean(node.unit) && !node.fromResultRef;
}

/**
 * Parse a function target expression such as:
 * - Typed: `v(t)`, `v(1)`, `f(x)`, `v(1 s)`, `a(3)`
 * - Spoken "as a function of": `velocity as a function of t`
 * - Spoken "of": `velocity of t`, `v of t`, `f of x`, `f of 2`, `v of 1`
 * - Spoken "at": `velocity at one`, `acceleration at three`, `v at -2`
 */
export function parseFunctionTarget(
	raw: string,
	options: ParseOptions = {},
	mode: FunctionTargetParseMode = {},
): ParsedFunctionTarget | null {
	const trimmed = raw.trim();
	if (!trimmed || trimmed.length > 160) return null;
	// Apply the same interpretation on assignment, lookup and replay.
	// "Final momentum of B" and p_f(B) name a body, while v(t) is a function.
	if (/\bof\b|\(/i.test(trimmed) &&
		/^(?:[vp]_(?:[if]_)?[A-D](?:_[xyz])?|m_[A-D])$/.test(parseVariableTarget(trimmed)?.id ?? "")) return null;

	// 1. Typed parenthesized notation: v(t), v(1), f(x), v_x(t), a(3 s)
	const paren = splitBalancedParenCall(trimmed);
	if (paren) {
		const head = parseFunctionHead(paren.head);
		if (head) {
			const isKnown = isKnownFunctionId(head.symbol.id, options.knownFuncs);
			// Require attached paren (no space) unless on LHS, in query, or already a known function
			if (paren.attached || mode.onLhs || mode.inQuery || isKnown) {
				const resolvedFn = resolveFunctionSymbol(head.symbol, mode.defs);
				const targetVarId = inferParamTargetVarId(resolvedFn.id, mode.defs);
				const argParsed = parseExpression(paren.inside, { ...options, targetVarId });
				if (argParsed.ok) {
					const isParam = argParsed.ast.kind === "var" && !argParsed.ast.symbol.id.includes("_");
					return {
						fn: resolvedFn,
						arg: argParsed.ast,
						style: "paren",
						isParamSignature: isParam,
						rawHead: head.rawHead,
					};
				}
			}
		}
	}

	// Preserve multi-word physics phrases containing "of" (e.g. "force of gravity", "force of friction")
	if (lookupPhysicsPhrase(trimmed.replace(/^the\s+/i, ""))) return null;

	// 2. Spoken "<head> as a function of <param>"
	const asFunc = /^(.+?)\s+as\s+a\s+function\s+of\s+(.+)$/i.exec(trimmed);
	if (asFunc) {
		const head = parseFunctionHead(asFunc[1]!);
		const param = parseVariableTarget(asFunc[2]!);
		if (head && param && !param.id.includes("_")) {
			return {
				fn: resolveFunctionSymbol(head.symbol, mode.defs),
				arg: { kind: "var", symbol: param },
				style: "of",
				isParamSignature: true,
				rawHead: head.rawHead,
			};
		}
	}

	// 3. Spoken "<head> of <arg>"
	const ofMatch = /^(.+?)\s+of\s+(.+)$/i.exec(trimmed);
	if (ofMatch) {
		const head = parseFunctionHead(ofMatch[1]!);
		if (head) {
			const isKnown = isKnownFunctionId(head.symbol.id, options.knownFuncs);
			if (head.rawHead === "I" && !isKnown) return null;
			const resolvedFn = resolveFunctionSymbol(head.symbol, mode.defs);
			const targetVarId = inferParamTargetVarId(resolvedFn.id, mode.defs);
			const argParsed = parseExpression(ofMatch[2]!, { ...options, targetVarId });
			if (argParsed.ok && isSimpleSpokenFnArg(argParsed.ast)) {
				const arg = argParsed.ast;
				// Symbolic parameter: "velocity of t", "v of t", "f of x"
				if (arg.kind === "var") {
					// Avoid English fragments like "velocity of a" unless explicitly "f of a = ..."
					if (arg.symbol.id === "a" && !(mode.onLhs && /^[fghFGH]$/.test(head.symbol.id))) {
						return null;
					}
					return {
						fn: resolvedFn,
						arg,
						style: "of",
						isParamSignature: !arg.symbol.id.includes("_"),
						rawHead: head.rawHead,
					};
				}
				// Numeric / fraction argument with "of"
				if (
					(isSimpleSubscriptIntegerArg(arg) || isSimpleNumericFractionNode(arg))
					&& !shouldPreferFunctionOf(head.rawHead, head.symbol, options.knownFuncs)
				) {
					return null;
				}
				// Preserve standalone measurement phrases like "distance of 12 meters" as prose
				if (isBareNumberWithUnit(arg) && !mode.onLhs && !mode.inQuery && !isKnown) {
					return null;
				}
				return {
					fn: resolvedFn,
					arg,
					style: "of",
					isParamSignature: false,
					rawHead: head.rawHead,
				};
			}
		}
	}

	// 4. Spoken "<head> at <arg>"
	const atMatch = /^(.+?)\s+at\s+(.+)$/i.exec(trimmed);
	if (atMatch) {
		const head = parseFunctionHead(atMatch[1]!);
		if (head) {
			const isKnown = isKnownFunctionId(head.symbol.id, options.knownFuncs);
			if (head.rawHead === "I" && !isKnown) return null;
			if (head.rawHead.toLowerCase() === "a" && head.rawHead.length === 1 && !mode.onLhs && !mode.inQuery && !isKnown) {
				return null;
			}
			if (!mode.onLhs && !mode.inQuery && !isKnown && !BARE_AT_ALLOWED_HEADS.has(head.rawHead.toLowerCase())) {
				return null;
			}
			const resolvedFn = resolveFunctionSymbol(head.symbol, mode.defs);
			const targetVarId = inferParamTargetVarId(resolvedFn.id, mode.defs);
			const argParsed = parseExpression(atMatch[2]!, { ...options, targetVarId });
			if (argParsed.ok && isSimpleSpokenFnArg(argParsed.ast)) {
				const arg = argParsed.ast;
				// Reject bare article "a" as an argument (e.g. "velocity at a")
				if (arg.kind === "var" && arg.symbol.id === "a" && !options.knownVars?.has("a")) {
					return null;
				}
				return {
					fn: resolvedFn,
					arg,
					style: "at",
					isParamSignature: false,
					rawHead: head.rawHead,
				};
			}
		}
	}

	return null;
}

/** Rewrite all occurrences of variable `fromId` to `toSym` in an AST (immutable). */
function rewriteVarSymbol(node: ExprNode, fromId: string, toSym: VarSymbol): ExprNode {
	switch (node.kind) {
		case "number": return node;
		case "var": return node.symbol.id === fromId ? { kind: "var", symbol: toSym } : node;
		case "unary": return { ...node, operand: rewriteVarSymbol(node.operand, fromId, toSym) };
		case "binary": return {
			...node,
			left: rewriteVarSymbol(node.left, fromId, toSym),
			right: rewriteVarSymbol(node.right, fromId, toSym),
		};
		case "call": return { ...node, arg: rewriteVarSymbol(node.arg, fromId, toSym) };
		case "fn_call": return { ...node, arg: rewriteVarSymbol(node.arg, fromId, toSym) };
		case "group": return { ...node, inner: rewriteVarSymbol(node.inner, fromId, toSym) };
	}
}

/**
 * Repair speech-recognizer capitalization mismatches between a function's parameter and its RHS body,
 * e.g. `"v of t equals T squared -4."` -> `v(t) = t^2 - 4`, and `"Velocity of T equals T squared - 4"` -> `v(t) = t^2 - 4`.
 * Respects explicit temperature / thermal variables and globally defined variables.
 */
export function normalizeBodyParamCase(
	fn: VarSymbol,
	param: VarSymbol,
	body: ExprNode,
	rawRhs: string,
	env: ReadonlyMap<string, Quantity>,
): { param: VarSymbol; body: ExprNode } {
	let nextParam = param;
	let nextBody = body;
	const hasThermal = THERMAL_CONTEXT_RE.test(rawRhs);

	// Kinematics function of STT-capitalized "T" without thermal context -> normalize parameter to "t"
	if (KINEMATIC_TIME_FUNCS.has(fn.id) && nextParam.id === "T" && !hasThermal && !env.has("T")) {
		const lowerT: VarSymbol = { id: "t", latex: "t" };
		nextParam = lowerT;
		nextBody = rewriteVarSymbol(nextBody, "T", lowerT);
	}

	// Single-letter parameter whose opposite case appears in the RHS (e.g. `v of t equals T^2 - 4`)
	if (/^[A-Za-z]$/.test(nextParam.id)) {
		const altId = nextParam.id === nextParam.id.toLowerCase()
			? nextParam.id.toUpperCase()
			: nextParam.id.toLowerCase();
		if (altId === "T" && hasThermal) return { param: nextParam, body: nextBody };
		const bodyVars = collectVarIds(nextBody);
		if (bodyVars.includes(altId) && !bodyVars.includes(nextParam.id) && !env.has(altId)) {
			nextBody = rewriteVarSymbol(nextBody, altId, nextParam);
		}
	}

	return { param: nextParam, body: nextBody };
}

/** True when `node` contains an explicit unit literal or references a dimensioned variable (excluding `paramId`). */
export function exprHasUnitsOrDimVars(
	node: ExprNode,
	env: ReadonlyMap<string, Quantity>,
	paramId: string,
): boolean {
	switch (node.kind) {
		case "number":
			return Boolean(node.unit);
		case "var": {
			if (node.symbol.id === paramId) return false;
			const q = env.get(node.symbol.id);
			return Boolean(q && !isDimensionless(q.dim));
		}
		case "unary":
			return exprHasUnitsOrDimVars(node.operand, env, paramId);
		case "binary":
			return exprHasUnitsOrDimVars(node.left, env, paramId) || exprHasUnitsOrDimVars(node.right, env, paramId);
		case "call":
			return exprHasUnitsOrDimVars(node.arg, env, paramId);
		case "fn_call":
			return exprHasUnitsOrDimVars(node.arg, env, paramId);
		case "group":
			return exprHasUnitsOrDimVars(node.inner, env, paramId);
	}
}

/** Expected output dimensions for a physics function head (excluding generic math `f(x)` / `g(x)`). */
export function getExpectedFuncOutputDims(def: FunctionDef) {
	if (def.fn.id === "f" && def.param.id !== "T") return undefined;
	return getExpectedVarDims(def.fn.id);
}

/** Validate that a dimensioned argument is compatible with the parameter's expected physics dimension (if any). */
export function checkParamDimension(paramId: string, argQty: Quantity): string | null {
	if (isDimensionless(argQty.dim)) return null;
	const expected = getExpectedVarDims(paramId);
	if (!expected) return null;
	if (expected.some(d => sameDimension(d, argQty.dim))) return null;
	return `Incompatible units: ${paramId} expects ${expected.map(formatDimensionPlain).join(" or ")}, got ${formatDimensionPlain(argQty.dim)}`;
}

/** Format a function call expression like `v(1)`, `v(1\,\text{s})`, `f(x)` in KaTeX. */
export function formatFuncCallLatex(
	fn: VarSymbol,
	arg: ExprNode,
	subst?: ReadonlyMap<string, Quantity>,
	fnSubst?: ReadonlyMap<ExprNode, Quantity>,
): string {
	return formatExprLatex({ kind: "fn_call", fn, arg }, subst, fnSubst);
}

/** Format a clean variable ID for an explicitly assigned function point value (e.g. `v(1)` or `v(1 s)`). */
export function formatFuncPointVarId(fn: VarSymbol, argQty: Quantity): string {
	const numStr = formatNumberLatex(argQty.siValue);
	if (isDimensionless(argQty.dim)) return `${fn.id}(${numStr})`;
	return `${fn.id}(${numStr} ${formatDimensionPlain(argQty.dim)})`;
}
