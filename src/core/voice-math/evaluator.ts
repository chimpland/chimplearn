import type { EvalOutcome, ExprNode, FunctionContext, FunctionDef, Quantity, UnitSpec, VarSymbol } from "./types.ts";
import { MATH_CONSTANTS } from "./lexicon.ts";
import { MAX_AST_DEPTH } from "./parser.ts";
import {
	checkParamDimension, exprHasUnitsOrDimVars, getExpectedFuncOutputDims,
	lookupFuncDef, lookupFuncValue,
} from "./functions.ts";
import {
	DIM_NONE, divDimension, formatDimensionPlain, isDimensionless,
	mulDimension, powDimension, rootDimension, sameDimension,
} from "./units.ts";

const MAX_EXPONENT_ABS = 1000;
const MAX_FUNC_CALL_DEPTH = 8;

const DEG_UNIT: UnitSpec = { toSI: 1, dim: DIM_NONE, latex: "^\\circ", angle: "deg" };
const RAD_UNIT: UnitSpec = { toSI: 1, dim: DIM_NONE, latex: "\\text{rad}", angle: "rad" };

export function variableName(id: string) {
	switch (id) {
		case "Delta_t": return "elapsed time (Δt)";
		case "v_i": case "v_0": return "initial velocity";
		case "v_f": return "final velocity";
		default: return id;
	}
}

function lookupVar(id: string, env: ReadonlyMap<string, Quantity>): EvalOutcome | null {
	const direct = env.get(id);
	if (direct) return { ok: true, quantity: direct };

	// Alias fallback between v_i <-> v_0 and x_i <-> x_0
	if (id === "v_i" && env.has("v_0")) return { ok: true, quantity: env.get("v_0")! };
	if (id === "v_0" && env.has("v_i")) return { ok: true, quantity: env.get("v_i")! };
	if (id === "x_i" && env.has("x_0")) return { ok: true, quantity: env.get("x_0")! };
	if (id === "x_0" && env.has("x_i")) return { ok: true, quantity: env.get("x_i")! };

	// Derived deltas when endpoints are known
	if (id === "Delta_v") {
		const vf = env.get("v_f");
		const vi = env.get("v_i") ?? env.get("v_0");
		if (vf && vi) return subtractQuantities(vf, vi);
	}
	if (id === "Delta_x") {
		const xf = env.get("x_f");
		const xi = env.get("x_i") ?? env.get("x_0");
		if (xf && xi) return subtractQuantities(xf, xi);
		const d = env.get("d");
		if (d) return { ok: true, quantity: d };
	}
	if (id === "Delta_t") {
		const tf = env.get("t_f");
		const ti = env.get("t_i");
		if (tf && ti) return subtractQuantities(tf, ti);
		const t = env.get("t");
		if (t) return { ok: true, quantity: t };
	}

	if (id === "t" && !env.has("t_i") && !env.has("t_f") &&
		(env.has("v_i") || env.has("v_0") || env.has("v_f") || env.has("Delta_v"))) {
		const elapsed = env.get("Delta_t");
		if (elapsed) return { ok: true, quantity: elapsed };
	}

	const constant = MATH_CONSTANTS[id];
	if (constant !== undefined) {
		return { ok: true, quantity: { siValue: constant, dim: DIM_NONE } };
	}

	return null;
}

export function addQuantities(a: Quantity, b: Quantity): EvalOutcome {
	if (!sameDimension(a.dim, b.dim)) {
		return {
			ok: false,
			warning: `Incompatible units: cannot add ${formatDimensionPlain(a.dim)} and ${formatDimensionPlain(b.dim)}`,
		};
	}
	if (a.displayUnit?.angle && b.displayUnit?.angle && a.displayUnit.angle !== b.displayUnit.angle) {
		return {
			ok: false,
			warning: "Incompatible units: cannot add degrees and radians",
		};
	}
	const siValue = a.siValue + b.siValue;
	if (!Number.isFinite(siValue)) return { ok: false, warning: "Result is not a finite number" };
	const displayUnit = sameDisplayUnit(a, b) ? a.displayUnit : undefined;
	return { ok: true, quantity: { siValue, dim: a.dim, displayUnit } };
}

export function subtractQuantities(a: Quantity, b: Quantity): EvalOutcome {
	if (!sameDimension(a.dim, b.dim)) {
		return {
			ok: false,
			warning: `Incompatible units: cannot subtract ${formatDimensionPlain(b.dim)} from ${formatDimensionPlain(a.dim)}`,
		};
	}
	if (a.displayUnit?.angle && b.displayUnit?.angle && a.displayUnit.angle !== b.displayUnit.angle) {
		return {
			ok: false,
			warning: "Incompatible units: cannot subtract degrees and radians",
		};
	}
	const siValue = a.siValue - b.siValue;
	if (!Number.isFinite(siValue)) return { ok: false, warning: "Result is not a finite number" };
	const displayUnit = sameDisplayUnit(a, b) ? a.displayUnit : undefined;
	return { ok: true, quantity: { siValue, dim: a.dim, displayUnit } };
}

export function multiplyQuantities(a: Quantity, b: Quantity): EvalOutcome {
	const siValue = a.siValue * b.siValue;
	if (!Number.isFinite(siValue)) return { ok: false, warning: "Result is not a finite number" };
	const dim = mulDimension(a.dim, b.dim);
	let displayUnit = undefined;
	if (isDimensionless(a.dim) && !a.displayUnit?.angle && b.displayUnit) {
		displayUnit = b.displayUnit;
	} else if (isDimensionless(b.dim) && !b.displayUnit?.angle && a.displayUnit) {
		displayUnit = a.displayUnit;
	}
	return { ok: true, quantity: { siValue, dim, displayUnit } };
}

export function divideQuantities(a: Quantity, b: Quantity): EvalOutcome {
	if (b.siValue === 0) {
		return { ok: false, warning: "Division by zero" };
	}
	const siValue = a.siValue / b.siValue;
	if (!Number.isFinite(siValue)) return { ok: false, warning: "Result is not a finite number" };
	const dim = divDimension(a.dim, b.dim);
	const displayUnit = isDimensionless(b.dim) && !b.displayUnit?.angle && a.displayUnit
		? a.displayUnit
		: undefined;
	return { ok: true, quantity: { siValue, dim, displayUnit } };
}

function sameDisplayUnit(a: Quantity, b: Quantity): boolean {
	return Boolean(
		a.displayUnit && b.displayUnit
		&& a.displayUnit.latex === b.displayUnit.latex
		&& a.displayUnit.toSI === b.displayUnit.toSI
		&& a.displayUnit.angle === b.displayUnit.angle,
	);
}

/** Collect any undefined variables (or undefined functions) in an AST relative to `env` and `fnCtx`. */
export function findUndefinedVars(
	node: ExprNode,
	env: ReadonlyMap<string, Quantity>,
	fnCtx?: FunctionContext,
): string[] {
	const missing: string[] = [];
	const seen = new Set<string>();
	const walk = (n: ExprNode, localEnv: ReadonlyMap<string, Quantity>, depth: number, callDepth: number): void => {
		if (depth > MAX_AST_DEPTH) return;
		switch (n.kind) {
			case "number": return;
			case "var": {
				const id = n.symbol.id;
				if (!seen.has(id) && lookupVar(id, localEnv) === null) {
					seen.add(id);
					missing.push(id);
				}
				return;
			}
			case "unary": walk(n.operand, localEnv, depth + 1, callDepth); return;
			case "binary": walk(n.left, localEnv, depth + 1, callDepth); walk(n.right, localEnv, depth + 1, callDepth); return;
			case "call": walk(n.arg, localEnv, depth + 1, callDepth); return;
			case "fn_call": {
				const beforeArg = missing.length;
				walk(n.arg, localEnv, depth + 1, callDepth);
				const argAllKnown = missing.length === beforeArg;
				if (argAllKnown && fnCtx?.values && fnCtx.values.size > 0) {
					const argEval = evaluateExpr(n.arg, localEnv, depth + 1, fnCtx, callDepth);
					if (argEval.ok && lookupFuncValue(n.fn.id, argEval.quantity, fnCtx.values, fnCtx.defs)) {
						return;
					}
				}
				const def = fnCtx ? lookupFuncDef(n.fn.id, fnCtx.defs) : undefined;
				if (!def) {
					const key = `fn:${n.fn.id}`;
					if (!seen.has(key)) {
						seen.add(key);
						missing.push(key);
					}
					return;
				}
				if (callDepth < MAX_FUNC_CALL_DEPTH && fnCtx?.spendCall()) {
					const nextEnv = new Map(localEnv);
					nextEnv.set(def.param.id, { siValue: 0, dim: DIM_NONE });
					walk(def.body, nextEnv, depth + 1, callDepth + 1);
				}
				return;
			}
			case "group": walk(n.inner, localEnv, depth + 1, callDepth); return;
		}
	};
	walk(node, env, 0, 0);
	return missing;
}

/** Build a substitution map for formatting that includes direct env bindings and alias/derived vars. */
export function buildSubstitutionMap(
	node: ExprNode,
	env: ReadonlyMap<string, Quantity>,
): Map<string, Quantity> {
	const map = new Map<string, Quantity>();
	const walk = (n: ExprNode, depth: number): void => {
		if (depth > MAX_AST_DEPTH) return;
		switch (n.kind) {
			case "number": return;
			case "var": {
				const id = n.symbol.id;
				if (id in MATH_CONSTANTS) return; // keep \pi symbolic in substitution display
				if (!map.has(id)) {
					const found = lookupVar(id, env);
					if (found && found.ok) map.set(id, found.quantity);
				}
				return;
			}
			case "unary": walk(n.operand, depth + 1); return;
			case "binary": walk(n.left, depth + 1); walk(n.right, depth + 1); return;
			case "call": walk(n.arg, depth + 1); return;
			case "fn_call": walk(n.arg, depth + 1); return;
			case "group": walk(n.inner, depth + 1); return;
		}
	};
	walk(node, 0);
	return map;
}

/** Evaluate every `fn_call` sub-node in `node` so compound expressions like `v(3) - v(1)` render substituted values. */
export function buildFnSubstitutionMap(
	node: ExprNode,
	env: ReadonlyMap<string, Quantity>,
	fnCtx?: FunctionContext,
): Map<ExprNode, Quantity> {
	const map = new Map<ExprNode, Quantity>();
	if (!fnCtx || (fnCtx.defs.size === 0 && (!fnCtx.values || fnCtx.values.size === 0))) return map;
	const walk = (n: ExprNode, depth: number): void => {
		if (depth > MAX_AST_DEPTH) return;
		switch (n.kind) {
			case "number":
			case "var":
				return;
			case "unary": walk(n.operand, depth + 1); return;
			case "binary": walk(n.left, depth + 1); walk(n.right, depth + 1); return;
			case "call": walk(n.arg, depth + 1); return;
			case "group": walk(n.inner, depth + 1); return;
			case "fn_call": {
				const res = evaluateExpr(n, env, depth + 1, fnCtx, 0);
				if (res.ok) map.set(n, res.quantity);
				return;
			}
		}
	};
	walk(node, 0);
	return map;
}

function evaluateDefinedFunc(
	def: FunctionDef,
	argQty: Quantity,
	env: ReadonlyMap<string, Quantity>,
	fnCtx: FunctionContext,
	depth: number,
	callDepth: number,
): { outcome: EvalOutcome; localEnv: Map<string, Quantity> } {
	if (!fnCtx.spendCall()) {
		return { outcome: { ok: false, warning: "This function is too complex to evaluate." }, localEnv: new Map(env) };
	}
	const dimErr = checkParamDimension(def.param.id, argQty);
	if (dimErr) {
		return { outcome: { ok: false, warning: dimErr }, localEnv: new Map(env) };
	}

	const bodyHasUnits = exprHasUnitsOrDimVars(def.body, env, def.param.id);
	if (isDimensionless(argQty.dim) || bodyHasUnits) {
		const localEnv = new Map(env);
		localEnv.set(def.param.id, argQty);
		const outcome = evaluateExpr(def.body, localEnv, depth + 1, fnCtx, callDepth + 1);
		return { outcome, localEnv };
	}

	// Dimensionless formula (e.g. v(t) = t^2 - 4 or A(r) = pi * r^2) called with a dimensioned input (e.g. 1 s or 2 m):
	// Keep full dimensional evaluation when it succeeds and agrees with the function's expected physical dimension;
	// otherwise evaluate with the scalar value without inventing a unit on the output.
	const dimEnv = new Map(env);
	dimEnv.set(def.param.id, argQty);
	const dimOutcome = evaluateExpr(def.body, dimEnv, depth + 1, fnCtx, callDepth + 1);
	if (dimOutcome.ok) {
		const expectedOut = getExpectedFuncOutputDims(def);
		if (!expectedOut || expectedOut.some(d => sameDimension(d, dimOutcome.quantity.dim))) {
			return { outcome: dimOutcome, localEnv: dimEnv };
		}
	}

	const scalarEnv = new Map(env);
	scalarEnv.set(def.param.id, { siValue: argQty.siValue, dim: DIM_NONE });
	const scalarOutcome = evaluateExpr(def.body, scalarEnv, depth + 1, fnCtx, callDepth + 1);
	return { outcome: scalarOutcome, localEnv: scalarEnv };
}

export type FuncCallTrace =
	| {
		readonly ok: true;
		readonly quantity: Quantity;
		readonly argQty: Quantity;
		readonly def?: FunctionDef;
		readonly localEnv?: ReadonlyMap<string, Quantity>;
		readonly fromPointValue?: boolean;
	}
	| {
		readonly ok: false;
		readonly warning: string;
		readonly missingFunc?: boolean;
		readonly missingArgVars?: readonly string[];
		readonly def?: FunctionDef;
		readonly localEnv?: ReadonlyMap<string, Quantity>;
	};

/** Evaluate a standalone function call `fn(argNode)` and return the local substitution environment for step rendering. */
export function evaluateFuncCallWithTrace(
	fn: VarSymbol,
	argNode: ExprNode,
	env: ReadonlyMap<string, Quantity>,
	fnCtx: FunctionContext,
): FuncCallTrace {
	const argRes = evaluateExpr(argNode, env, 0, fnCtx, 0);
	if (!argRes.ok) {
		return {
			ok: false,
			warning: argRes.warning,
			missingArgVars: argRes.undefinedVars,
		};
	}

	const pointVal = lookupFuncValue(fn.id, argRes.quantity, fnCtx.values, fnCtx.defs);
	if (pointVal) {
		return {
			ok: true,
			quantity: pointVal,
			argQty: argRes.quantity,
			fromPointValue: true,
		};
	}

	const def = lookupFuncDef(fn.id, fnCtx.defs);
	if (!def) {
		return {
			ok: false,
			warning: `Function ${fn.id} is not defined`,
			missingFunc: true,
		};
	}

	const { outcome, localEnv } = evaluateDefinedFunc(def, argRes.quantity, env, fnCtx, 0, 0);
	if (outcome.ok) {
		return {
			ok: true,
			quantity: outcome.quantity,
			argQty: argRes.quantity,
			def,
			localEnv,
		};
	}
	return {
		ok: false,
		warning: outcome.warning,
		def,
		localEnv,
	};
}

export function evaluateExpr(
	node: ExprNode,
	env: ReadonlyMap<string, Quantity>,
	depth = 0,
	fnCtx?: FunctionContext,
	callDepth = 0,
): EvalOutcome {
	if (depth > MAX_AST_DEPTH) {
		return { ok: false, warning: "Expression is nested too deeply" };
	}

	switch (node.kind) {
		case "number": {
			if (node.unit) {
				const siValue = node.value * node.unit.toSI;
				if (!Number.isFinite(siValue)) return { ok: false, warning: "Number out of range" };
				return { ok: true, quantity: { siValue, dim: node.unit.dim, displayUnit: node.unit } };
			}
			if (!Number.isFinite(node.value)) return { ok: false, warning: "Number out of range" };
			return { ok: true, quantity: { siValue: node.value, dim: DIM_NONE } };
		}

		case "var": {
			const found = lookupVar(node.symbol.id, env);
			if (found) return found;
			return {
				ok: false,
				warning: `Undefined variable: ${variableName(node.symbol.id)}`,
				undefinedVars: [node.symbol.id],
			};
		}

		case "group":
			return evaluateExpr(node.inner, env, depth + 1, fnCtx, callDepth);

		case "unary": {
			const res = evaluateExpr(node.operand, env, depth + 1, fnCtx, callDepth);
			if (!res.ok) return res;
			const q = res.quantity;
			return { ok: true, quantity: { siValue: -q.siValue, dim: q.dim, displayUnit: q.displayUnit } };
		}

		case "binary": {
			const left = evaluateExpr(node.left, env, depth + 1, fnCtx, callDepth);
			if (!left.ok) {
				// If undefined vars, also check right so warning lists all missing vars
				if (left.undefinedVars) {
					const allMissing = findUndefinedVars(node, env, fnCtx);
					if (allMissing.length > 1) {
						return {
							ok: false,
							warning: `Undefined variables: ${allMissing.map(variableName).join(", ")}`,
							undefinedVars: allMissing,
						};
					}
				}
				return left;
			}
			const right = evaluateExpr(node.right, env, depth + 1, fnCtx, callDepth);
			if (!right.ok) return right;

			switch (node.op) {
				case "+": return addQuantities(left.quantity, right.quantity);
				case "-": return subtractQuantities(left.quantity, right.quantity);
				case "*": return multiplyQuantities(left.quantity, right.quantity);
				case "/": return divideQuantities(left.quantity, right.quantity);
				case "^": {
					if (!isDimensionless(right.quantity.dim)) {
						return { ok: false, warning: "Exponent must be dimensionless" };
					}
					const exp = right.quantity.siValue;
					if (Math.abs(exp) > MAX_EXPONENT_ABS) {
						return { ok: false, warning: "Exponent out of supported range" };
					}
					if (left.quantity.siValue === 0 && exp < 0) {
						return { ok: false, warning: "Division by zero" };
					}
					if (left.quantity.siValue < 0 && !Number.isInteger(exp)) {
						return { ok: false, warning: "Cannot raise a negative number to a fractional power" };
					}
					const newDim = powDimension(left.quantity.dim, exp);
					if (!newDim) {
						return { ok: false, warning: "Incompatible units for fractional exponent" };
					}
					const siValue = Math.pow(left.quantity.siValue, exp);
					if (!Number.isFinite(siValue)) {
						return { ok: false, warning: "Result is not a finite number" };
					}
					return { ok: true, quantity: { siValue, dim: newDim } };
				}
			}
		}

		case "call": {
			const arg = evaluateExpr(node.arg, env, depth + 1, fnCtx, callDepth);
			if (!arg.ok) return arg;
			const q = arg.quantity;

			switch (node.fn) {
				case "sqrt": {
					if (q.siValue < 0) {
						return { ok: false, warning: "Square root of a negative number" };
					}
					const newDim = rootDimension(q.dim, 2);
					if (!newDim) {
						return { ok: false, warning: `Incompatible units for square root: ${formatDimensionPlain(q.dim)}` };
					}
					return { ok: true, quantity: { siValue: Math.sqrt(q.siValue), dim: newDim } };
				}
				case "cbrt": {
					const newDim = rootDimension(q.dim, 3);
					if (!newDim) {
						return { ok: false, warning: `Incompatible units for cube root: ${formatDimensionPlain(q.dim)}` };
					}
					return { ok: true, quantity: { siValue: Math.cbrt(q.siValue), dim: newDim } };
				}
				case "abs":
					return { ok: true, quantity: { siValue: Math.abs(q.siValue), dim: q.dim, displayUnit: q.displayUnit } };
				case "sin":
				case "cos":
				case "tan": {
					if (!isDimensionless(q.dim)) {
						return { ok: false, warning: `Incompatible units: ${node.fn} requires an angle or dimensionless input` };
					}
					const rad = q.displayUnit?.angle === "deg" ? (q.siValue * Math.PI) / 180 : q.siValue;
					if (node.fn === "tan" && Math.abs(Math.cos(rad)) < 1e-12) {
						return { ok: false, warning: "Undefined tangent value" };
					}
					const val = node.fn === "sin" ? Math.sin(rad) : node.fn === "cos" ? Math.cos(rad) : Math.tan(rad);
					return { ok: true, quantity: { siValue: Math.abs(val) < 1e-12 ? 0 : val, dim: DIM_NONE } };
				}
				case "asin":
				case "acos":
				case "atan": {
					const fnLabel = node.fn === "asin" ? "arcsin" : node.fn === "acos" ? "arccos" : "arctan";
					if (!isDimensionless(q.dim)) {
						return {
							ok: false,
							warning: `Incompatible units: ${fnLabel} requires a dimensionless ratio (got ${formatDimensionPlain(q.dim)})`,
						};
					}
					if (q.displayUnit?.angle) {
						return {
							ok: false,
							warning: `Incompatible units: ${fnLabel} requires a dimensionless ratio, not an angle`,
						};
					}
					if (!Number.isFinite(q.siValue)) {
						return { ok: false, warning: "Result is not a finite number" };
					}
					let radVal: number;
					if (node.fn === "atan") {
						radVal = Math.atan(q.siValue);
					} else {
						if (Math.abs(q.siValue) > 1 + 1e-12) {
							return { ok: false, warning: `${fnLabel} input must be between -1 and 1` };
						}
						const clamped = Math.max(-1, Math.min(1, q.siValue));
						radVal = node.fn === "asin" ? Math.asin(clamped) : Math.acos(clamped);
					}
					if (node.angleUnit === "rad") {
						const val = Math.abs(radVal) < 1e-12 ? 0 : radVal;
						return { ok: true, quantity: { siValue: val, dim: DIM_NONE, displayUnit: RAD_UNIT } };
					}
					const degVal = (radVal * 180) / Math.PI;
					const val = Math.abs(degVal) < 1e-12 ? 0 : degVal;
					return { ok: true, quantity: { siValue: val, dim: DIM_NONE, displayUnit: DEG_UNIT } };
				}
				case "ln":
				case "log": {
					if (!isDimensionless(q.dim)) {
						return { ok: false, warning: `Incompatible units: ${node.fn} requires a dimensionless input` };
					}
					if (q.siValue <= 0) {
						return { ok: false, warning: "Logarithm requires a positive number" };
					}
					const val = node.fn === "ln" ? Math.log(q.siValue) : Math.log10(q.siValue);
					return { ok: true, quantity: { siValue: val, dim: DIM_NONE } };
				}
			}
		}

		case "fn_call": {
			if (callDepth >= MAX_FUNC_CALL_DEPTH) {
				return { ok: false, warning: "Function call is nested too deeply" };
			}
			const argRes = evaluateExpr(node.arg, env, depth + 1, fnCtx, callDepth);
			if (!argRes.ok) return argRes;

			const pointVal = lookupFuncValue(node.fn.id, argRes.quantity, fnCtx?.values, fnCtx?.defs);
			if (pointVal) return { ok: true, quantity: pointVal };

			const def = fnCtx ? lookupFuncDef(node.fn.id, fnCtx.defs) : undefined;
			if (!def) {
				return {
					ok: false,
					warning: `Function ${node.fn.id} is not defined`,
					undefinedVars: [`fn:${node.fn.id}`],
				};
			}

			return evaluateDefinedFunc(def, argRes.quantity, env, fnCtx!, depth, callDepth).outcome;
		}
	}
}
