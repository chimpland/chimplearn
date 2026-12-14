import type { Dimension, EvalOutcome, ExprNode, Quantity, VarSymbol } from "./types.ts";
import { evaluateExpr, findUndefinedVars } from "./evaluator.ts";
import { getExpectedVarDims } from "./lexicon.ts";
import {
	DIM_ACCEL, DIM_AREA, DIM_CURRENT, DIM_DENSITY, DIM_ENERGY, DIM_FORCE,
	DIM_FREQUENCY, DIM_LENGTH, DIM_MASS, DIM_MOMENTUM, DIM_POWER, DIM_PRESSURE,
	DIM_RESISTANCE, DIM_SPRING, DIM_TEMP, DIM_TIME, DIM_VELOCITY, DIM_VOLTAGE, DIM_VOLUME,
	isDimensionless, sameDimension,
} from "./units.ts";

export interface SolvedEquation {
	readonly magnitudeOnly?: boolean;
	readonly target: VarSymbol;
	readonly expr: ExprNode;
	readonly outcome: EvalOutcome;
}

function countOccurrences(node: ExprNode, varId: string): number {
	switch (node.kind) {
		case "number": return 0;
		case "var": return node.symbol.id === varId ? 1 : 0;
		case "unary": return countOccurrences(node.operand, varId);
		case "binary": return countOccurrences(node.left, varId) + countOccurrences(node.right, varId);
		case "call": return countOccurrences(node.arg, varId);
		case "fn_call": return countOccurrences(node.arg, varId);
		case "group": return countOccurrences(node.inner, varId);
	}
}

function findVarSymbol(node: ExprNode, varId: string): VarSymbol | null {
	switch (node.kind) {
		case "number": return null;
		case "var": return node.symbol.id === varId ? node.symbol : null;
		case "unary": return findVarSymbol(node.operand, varId);
		case "binary": return findVarSymbol(node.left, varId) ?? findVarSymbol(node.right, varId);
		case "call": return findVarSymbol(node.arg, varId);
		case "fn_call": return findVarSymbol(node.arg, varId);
		case "group": return findVarSymbol(node.inner, varId);
	}
}

/**
 * Isolate `targetId` from `exprWithTarget = otherSide` when `targetId` occurs exactly once in `exprWithTarget`.
 * Returns the rearranged RHS AST for `targetId = <returned>`, or null if not invertible.
 */
function isolateVar(exprWithTarget: ExprNode, otherSide: ExprNode, targetId: string, depth = 0): ExprNode | null {
	if (depth > 16) return null;
	switch (exprWithTarget.kind) {
		case "var":
			return exprWithTarget.symbol.id === targetId ? otherSide : null;
		case "group":
			return isolateVar(exprWithTarget.inner, otherSide, targetId, depth + 1);
		case "unary":
			return isolateVar(exprWithTarget.operand, { kind: "unary", op: "-", operand: otherSide }, targetId, depth + 1);
		case "call": {
			if (exprWithTarget.fn === "sqrt") {
				return isolateVar(
					exprWithTarget.arg,
					{ kind: "binary", op: "^", left: otherSide, right: { kind: "number", value: 2 } },
					targetId,
					depth + 1,
				);
			}
			if (exprWithTarget.fn === "cbrt") {
				return isolateVar(
					exprWithTarget.arg,
					{ kind: "binary", op: "^", left: otherSide, right: { kind: "number", value: 3 } },
					targetId,
					depth + 1,
				);
			}
			return null;
		}
		case "fn_call":
			return null;
		case "binary": {
			const inLeft = countOccurrences(exprWithTarget.left, targetId) > 0;
			const inRight = countOccurrences(exprWithTarget.right, targetId) > 0;
			if (inLeft && inRight) return null;
			if (!inLeft && !inRight) return null;

			switch (exprWithTarget.op) {
				case "+":
					return inLeft
						? isolateVar(exprWithTarget.left, { kind: "binary", op: "-", left: otherSide, right: exprWithTarget.right }, targetId, depth + 1)
						: isolateVar(exprWithTarget.right, { kind: "binary", op: "-", left: otherSide, right: exprWithTarget.left }, targetId, depth + 1);
				case "-":
					return inLeft
						? isolateVar(exprWithTarget.left, { kind: "binary", op: "+", left: otherSide, right: exprWithTarget.right }, targetId, depth + 1)
						: isolateVar(exprWithTarget.right, { kind: "binary", op: "-", left: exprWithTarget.left, right: otherSide }, targetId, depth + 1);
				case "*":
					return inLeft
						? isolateVar(exprWithTarget.left, { kind: "binary", op: "/", left: otherSide, right: exprWithTarget.right, fraction: true }, targetId, depth + 1)
						: isolateVar(exprWithTarget.right, { kind: "binary", op: "/", left: otherSide, right: exprWithTarget.left, fraction: true }, targetId, depth + 1);
				case "/":
					return inLeft
						? isolateVar(exprWithTarget.left, { kind: "binary", op: "*", left: otherSide, right: exprWithTarget.right }, targetId, depth + 1)
						: isolateVar(exprWithTarget.right, { kind: "binary", op: "/", left: exprWithTarget.left, right: otherSide, fraction: true }, targetId, depth + 1);
				case "^": {
					if (!inLeft) return null;
					if (exprWithTarget.right.kind === "number" && !exprWithTarget.right.unit && exprWithTarget.right.value === 2) {
						// A principal square root loses one branch of an equation.
						// Leave it symbolic until the learner specifies the sign.
						return null;
					}
					if (exprWithTarget.right.kind === "number" && !exprWithTarget.right.unit && exprWithTarget.right.value === 3) {
						return isolateVar(exprWithTarget.left, { kind: "call", fn: "cbrt", arg: otherSide }, targetId, depth + 1);
					}
					return null;
				}
			}
		}
		case "number":
			return null;
	}
}

/** Balance equations where neither side is a single assignment. Accept
 * only one occurrence of a missing variable, verified by substitution. */
export function solveBalance(left: ExprNode, right: ExprNode, env: ReadonlyMap<string, Quantity>) {
	const missing = [...findUndefinedVars(left, env), ...findUndefinedVars(right, env)];
	if (missing.length !== 1) return;
	const id = missing[0]!;
	const [unknown, known] = countOccurrences(left, id) ? [left, right] : [right, left];
	if (countOccurrences(unknown, id) !== 1) return;
	const target = findVarSymbol(unknown, id);
	const expr = isolateVar(unknown, known, id);
	if (!target || !expr) return;
	const result = evaluateExpr(expr, env);
	if (!result.ok) return;
	const check = new Map(env).set(id, result.quantity);
	const a = evaluateExpr(left, check), b = evaluateExpr(right, check);
	if (!a.ok || !b.ok || !sameDimension(a.quantity.dim, b.quantity.dim)) return;
	const scale = Math.max(1, Math.abs(a.quantity.siValue), Math.abs(b.quantity.siValue));
	if (Math.abs(a.quantity.siValue - b.quantity.siValue) > 1e-9 * scale) return;
	return { target, quantity: result.quantity };
}

/**
 * Given an explicit equation `lhs = rhs` and known variables `env`:
 * - If `lhs` is unknown and all vars in `rhs` are known -> evaluate `rhs` for `lhs`.
 * - If `lhs` is known and exactly ONE variable in `rhs` is unknown (occurring once) -> isolate and evaluate it!
 * Returns null if not solvable (e.g. >1 unknown or 0 unknowns).
 */
export function solveEquationForUnknown(
	lhs: VarSymbol,
	rhs: ExprNode,
	env: ReadonlyMap<string, Quantity>,
	explicitTargetId?: string,
): SolvedEquation | null {
	const rhsMissing = findUndefinedVars(rhs, env);
	const lhsKnown = env.has(lhs.id);

	// Standard forward substitution: lhs = rhs where all RHS vars are known
	if (rhsMissing.length === 0 && (!lhsKnown || explicitTargetId === lhs.id)) {
		return {
			target: lhs,
			expr: rhs,
			outcome: checkAssignment(lhs, evaluateExpr(rhs, env)),
		};
	}

	// Single-unknown algebraic rearrangement: lhs is known, exactly 1 var in rhs is missing
	if (lhsKnown && rhsMissing.length === 1) {
		const unknownId = rhsMissing[0]!;
		if (explicitTargetId && explicitTargetId !== unknownId) return null;
		if (countOccurrences(rhs, unknownId) !== 1) return null;
		const unknownSym = findVarSymbol(rhs, unknownId);
		if (!unknownSym) return null;
		const rearranged = isolateVar(rhs, { kind: "var", symbol: lhs }, unknownId);
		if (!rearranged) return null;
		let outcome = checkAssignment(unknownSym, evaluateExpr(rearranged, env));
		if (outcome.ok) {
			const original = evaluateExpr(rhs, new Map(env).set(unknownId, outcome.quantity));
			const expected = env.get(lhs.id)!;
			if (!original.ok) outcome = original;
			else if (!sameDimension(original.quantity.dim, expected.dim) ||
				Math.abs(original.quantity.siValue - expected.siValue) > 1e-10 * Math.max(Math.abs(expected.siValue), Math.abs(original.quantity.siValue))) {
				outcome = {ok:false, warning:"The rearranged value does not satisfy the original equation."};
			}
		}
		return {target:unknownSym, expr:rearranged, outcome};
	}

	return null;
}

/** Only constrain named physics results. Generic x, y and arbitrary
 * notebook variables can legitimately stand for any dimension. */
export function checkAssignment(target: VarSymbol, outcome: EvalOutcome): EvalOutcome {
	if (!outcome.ok || !/^(?:F|F_net|m|a|v|v_f|v_i|p|K|W|E|P|V|I|R|Delta_t)$/.test(target.id)) return outcome;
	const dims = getExpectedVarDims(target.id);
	const q = outcome.quantity;
	if (dims && (q.displayUnit?.angle || (!isDimensionless(q.dim) && !dims.some(d => sameDimension(d,q.dim))))) {
		return {ok:false,warning:"Incompatible units for " + target.id + ". Check the units of each factor."};
	}
	return outcome;
}

const namedDimensions: Record<string, Dimension> = {
	pressure:DIM_PRESSURE, power:DIM_POWER, "electrical power":DIM_POWER, "electric power":DIM_POWER,
	period:DIM_TIME, temperature:DIM_TEMP, tension:DIM_FORCE, "tension force":DIM_FORCE,
	volume:DIM_VOLUME, voltage:DIM_VOLTAGE, "potential difference":DIM_VOLTAGE,
};

function namedDimension(label:string) {
	const key = label.toLowerCase();
	return Object.hasOwn(namedDimensions,key) ? namedDimensions[key] : undefined;
}

export function withQuantityName(label:string, value:Quantity): Quantity {
	const named = namedDimension(label);
	return named && isDimensionless(value.dim) ? {...value,namedDimension:named} : value;
}

export function matchesQuantityName(id:string, label:string, value: Quantity) {
	const named = namedDimension(label);
	const dims = named ? [named] : label.length > 1 ? getExpectedVarDims(id) : undefined;
	if (!dims) return true;
	const actual = value.namedDimension ?? value.dim;
	return !value.displayUnit?.angle && (isDimensionless(actual) || dims.some(dim=>sameDimension(dim,actual)));
}

interface FormulaInput {
	readonly slot: string;
	readonly candidates: readonly VarSymbol[];
	readonly expectedDims: readonly Dimension[];
}

interface PhysicsFormula {
	readonly id: string;
	readonly target: VarSymbol;
	readonly targetAliases?: readonly string[];
	readonly inputs: readonly FormulaInput[];
	/** True only when the exact set of inputs uniquely and unambiguously implies this target. */
	readonly implicitEligible: boolean;
	readonly buildExpr: (vars: Readonly<Record<string, VarSymbol>>) => ExprNode;
}

const SYM = {
	a: { id: "a", latex: "a" },
	a_c: { id: "a_c", latex: "a_c" },
	v: { id: "v", latex: "v" },
	v_i: { id: "v_i", latex: "v_i" },
	v_0: { id: "v_0", latex: "v_0" },
	v_f: { id: "v_f", latex: "v_f" },
	Delta_v: { id: "Delta_v", latex: "\\Delta v" },
	t: { id: "t", latex: "t" },
	Delta_t: { id: "Delta_t", latex: "\\Delta t" },
	d: { id: "d", latex: "d" },
	Delta_x: { id: "Delta_x", latex: "\\Delta x" },
	x: { id: "x", latex: "x" },
	h: { id: "h", latex: "h" },
	r: { id: "r", latex: "r" },
	m: { id: "m", latex: "m" },
	g: { id: "g", latex: "g" },
	F: { id: "F", latex: "F" },
	F_net: { id: "F_net", latex: "F_{\\text{net}}" },
	F_N: { id: "F_N", latex: "F_N" },
	F_g: { id: "F_g", latex: "F_g" },
	p: { id: "p", latex: "p" },
	J: { id: "J", latex: "J" },
	W: { id: "W", latex: "W" },
	E: { id: "E", latex: "E" },
	K: { id: "K", latex: "K" },
	U_g: { id: "U_g", latex: "U_g" },
	P: { id: "P", latex: "P" },
	A: { id: "A", latex: "A" },
	V: { id: "V", latex: "V" },
	I: { id: "I", latex: "I" },
	R: { id: "R", latex: "R" },
	f: { id: "f", latex: "f" },
	T: { id: "T", latex: "T" },
	lambda: { id: "lambda", latex: "\\lambda" },
	k: { id: "k", latex: "k" },
	rho: { id: "rho", latex: "\\rho" },
} as const satisfies Record<string, VarSymbol>;

const vNode = (symbol: VarSymbol): ExprNode => ({ kind: "var", symbol });
const nNode = (value: number): ExprNode => ({ kind: "number", value });
const halfNode = (): ExprNode => ({ kind: "binary", op: "/", left: nNode(1), right: nNode(2), fraction: true });
const mul = (left: ExprNode, right: ExprNode, implicit = true): ExprNode => ({ kind: "binary", op: "*", left, right, implicit });
const frac = (left: ExprNode, right: ExprNode): ExprNode => ({ kind: "binary", op: "/", left, right, fraction: true });
const add = (left: ExprNode, right: ExprNode): ExprNode => ({ kind: "binary", op: "+", left, right });
const sub = (left: ExprNode, right: ExprNode): ExprNode => ({ kind: "binary", op: "-", left, right });
const sq = (left: ExprNode): ExprNode => ({ kind: "binary", op: "^", left, right: nNode(2) });
const sqrt = (arg: ExprNode): ExprNode => ({ kind: "call", fn: "sqrt", arg });

const PHYSICS_FORMULAS: readonly PhysicsFormula[] = [
	// Kinematics: acceleration
	{
		id: "accel_from_velocities_time",
		target: SYM.a,
		implicitEligible: true,
		inputs: [
			{ slot: "vf", candidates: [SYM.v_f], expectedDims: [DIM_VELOCITY] },
			{ slot: "vi", candidates: [SYM.v_i, SYM.v_0], expectedDims: [DIM_VELOCITY] },
			{ slot: "t", candidates: [SYM.Delta_t, SYM.t], expectedDims: [DIM_TIME] },
		],
		buildExpr: v => frac(sub(vNode(v.vf!), vNode(v.vi!)), vNode(v.t!)),
	},
	{
		id: "accel_from_dv_dt",
		target: SYM.a,
		implicitEligible: true,
		inputs: [
			{ slot: "dv", candidates: [SYM.Delta_v], expectedDims: [DIM_VELOCITY] },
			{ slot: "t", candidates: [SYM.Delta_t, SYM.t], expectedDims: [DIM_TIME] },
		],
		buildExpr: v => frac(vNode(v.dv!), vNode(v.t!)),
	},
	{
		id: "accel_from_velocities_disp",
		target: SYM.a,
		implicitEligible: true,
		inputs: [
			{ slot: "vf", candidates: [SYM.v_f], expectedDims: [DIM_VELOCITY] },
			{ slot: "vi", candidates: [SYM.v_i, SYM.v_0], expectedDims: [DIM_VELOCITY] },
			{ slot: "d", candidates: [SYM.Delta_x, SYM.d], expectedDims: [DIM_LENGTH] },
		],
		buildExpr: v => frac(sub(sq(vNode(v.vf!)), sq(vNode(v.vi!))), mul(nNode(2), vNode(v.d!))),
	},
	// Kinematics: velocity, displacement, time
	{
		id: "vel_from_dist_time",
		target: SYM.v,
		implicitEligible: true,
		inputs: [
			{ slot: "d", candidates: [SYM.d, SYM.Delta_x], expectedDims: [DIM_LENGTH] },
			{ slot: "t", candidates: [SYM.Delta_t, SYM.t], expectedDims: [DIM_TIME] },
		],
		buildExpr: v => frac(vNode(v.d!), vNode(v.t!)),
	},
	{
		id: "dist_from_vel_time",
		target: SYM.d,
		targetAliases: ["Delta_x"],
		implicitEligible: true,
		inputs: [
			{ slot: "v", candidates: [SYM.v], expectedDims: [DIM_VELOCITY] },
			{ slot: "t", candidates: [SYM.Delta_t, SYM.t], expectedDims: [DIM_TIME] },
		],
		buildExpr: v => mul(vNode(v.v!), vNode(v.t!)),
	},
	{
		id: "time_from_dist_vel",
		target: SYM.t,
		targetAliases: ["Delta_t"],
		implicitEligible: true,
		inputs: [
			{ slot: "d", candidates: [SYM.d, SYM.Delta_x], expectedDims: [DIM_LENGTH] },
			{ slot: "v", candidates: [SYM.v], expectedDims: [DIM_VELOCITY] },
		],
		buildExpr: v => frac(vNode(v.d!), vNode(v.v!)),
	},
	{
		id: "vf_from_vi_a_t",
		target: SYM.v_f,
		targetAliases: ["v"],
		implicitEligible: false, // {v_i, a, t} can also compute displacement
		inputs: [
			{ slot: "vi", candidates: [SYM.v_i, SYM.v_0], expectedDims: [DIM_VELOCITY] },
			{ slot: "a", candidates: [SYM.a], expectedDims: [DIM_ACCEL] },
			{ slot: "t", candidates: [SYM.Delta_t, SYM.t], expectedDims: [DIM_TIME] },
		],
		buildExpr: v => add(vNode(v.vi!), mul(vNode(v.a!), vNode(v.t!))),
	},
	{
		id: "vi_from_vf_a_t",
		target: SYM.v_i,
		targetAliases: ["v_0"],
		implicitEligible: false,
		inputs: [
			{ slot: "vf", candidates: [SYM.v_f], expectedDims: [DIM_VELOCITY] },
			{ slot: "a", candidates: [SYM.a], expectedDims: [DIM_ACCEL] },
			{ slot: "t", candidates: [SYM.Delta_t, SYM.t], expectedDims: [DIM_TIME] },
		],
		buildExpr: v => sub(vNode(v.vf!), mul(vNode(v.a!), vNode(v.t!))),
	},
	{
		id: "time_from_velocities_accel",
		target: SYM.t,
		targetAliases: ["Delta_t"],
		implicitEligible: true,
		inputs: [
			{ slot: "vf", candidates: [SYM.v_f], expectedDims: [DIM_VELOCITY] },
			{ slot: "vi", candidates: [SYM.v_i, SYM.v_0], expectedDims: [DIM_VELOCITY] },
			{ slot: "a", candidates: [SYM.a], expectedDims: [DIM_ACCEL] },
		],
		buildExpr: v => frac(sub(vNode(v.vf!), vNode(v.vi!)), vNode(v.a!)),
	},
	{
		id: "disp_from_vi_a_t",
		target: SYM.Delta_x,
		targetAliases: ["d"],
		implicitEligible: false,
		inputs: [
			{ slot: "vi", candidates: [SYM.v_i, SYM.v_0], expectedDims: [DIM_VELOCITY] },
			{ slot: "a", candidates: [SYM.a], expectedDims: [DIM_ACCEL] },
			{ slot: "t", candidates: [SYM.Delta_t, SYM.t], expectedDims: [DIM_TIME] },
		],
		buildExpr: v => add(mul(vNode(v.vi!), vNode(v.t!)), mul(mul(halfNode(), vNode(v.a!)), sq(vNode(v.t!)))),
	},
	{
		id: "disp_from_vi_vf_t",
		target: SYM.Delta_x,
		targetAliases: ["d"],
		implicitEligible: false, // keep {v_i, v_f, t} uniquely resolving acceleration implicitly
		inputs: [
			{ slot: "vi", candidates: [SYM.v_i, SYM.v_0], expectedDims: [DIM_VELOCITY] },
			{ slot: "vf", candidates: [SYM.v_f], expectedDims: [DIM_VELOCITY] },
			{ slot: "t", candidates: [SYM.Delta_t, SYM.t], expectedDims: [DIM_TIME] },
		],
		buildExpr: v => mul(frac(add(vNode(v.vi!), vNode(v.vf!)), nNode(2)), vNode(v.t!)),
	},
	{
		id: "vf_from_vi_a_d",
		target: SYM.v_f,
		targetAliases: ["v"],
		implicitEligible: true,
		inputs: [
			{ slot: "vi", candidates: [SYM.v_i, SYM.v_0], expectedDims: [DIM_VELOCITY] },
			{ slot: "a", candidates: [SYM.a], expectedDims: [DIM_ACCEL] },
			{ slot: "d", candidates: [SYM.Delta_x, SYM.d], expectedDims: [DIM_LENGTH] },
		],
		buildExpr: v => sqrt(add(sq(vNode(v.vi!)), mul(mul(nNode(2), vNode(v.a!)), vNode(v.d!)))),
	},

	// Dynamics: Newton's 2nd Law (F = ma)
	{
		id: "force_from_m_a",
		target: SYM.F,
		targetAliases: ["F_net"],
		implicitEligible: true,
		inputs: [
			{ slot: "m", candidates: [SYM.m], expectedDims: [DIM_MASS] },
			{ slot: "a", candidates: [SYM.a], expectedDims: [DIM_ACCEL] },
		],
		buildExpr: v => mul(vNode(v.m!), vNode(v.a!)),
	},
	{
		id: "accel_from_F_m",
		target: SYM.a,
		implicitEligible: true,
		inputs: [
			{ slot: "F", candidates: [SYM.F, SYM.F_net], expectedDims: [DIM_FORCE] },
			{ slot: "m", candidates: [SYM.m], expectedDims: [DIM_MASS] },
		],
		buildExpr: v => frac(vNode(v.F!), vNode(v.m!)),
	},
	{
		id: "mass_from_F_a",
		target: SYM.m,
		implicitEligible: true,
		inputs: [
			{ slot: "F", candidates: [SYM.F, SYM.F_net], expectedDims: [DIM_FORCE] },
			{ slot: "a", candidates: [SYM.a], expectedDims: [DIM_ACCEL] },
		],
		buildExpr: v => frac(vNode(v.F!), vNode(v.a!)),
	},
	{
		id: "weight_from_m_g",
		target: SYM.F_g,
		targetAliases: ["F"],
		implicitEligible: true,
		inputs: [
			{ slot: "m", candidates: [SYM.m], expectedDims: [DIM_MASS] },
			{ slot: "g", candidates: [SYM.g], expectedDims: [DIM_ACCEL] },
		],
		buildExpr: v => mul(vNode(v.m!), vNode(v.g!)),
	},

	// Momentum & Kinetic Energy ({m, v} is NOT unique -> explicit only!)
	{
		id: "momentum_from_m_v",
		target: SYM.p,
		implicitEligible: false,
		inputs: [
			{ slot: "m", candidates: [SYM.m], expectedDims: [DIM_MASS] },
			{ slot: "v", candidates: [SYM.v], expectedDims: [DIM_VELOCITY] },
		],
		buildExpr: v => mul(vNode(v.m!), vNode(v.v!)),
	},
	{
		id: "ke_from_m_v",
		target: SYM.K,
		targetAliases: ["E"],
		implicitEligible: false,
		inputs: [
			{ slot: "m", candidates: [SYM.m], expectedDims: [DIM_MASS] },
			{ slot: "v", candidates: [SYM.v], expectedDims: [DIM_VELOCITY] },
		],
		buildExpr: v => mul(mul(halfNode(), vNode(v.m!)), sq(vNode(v.v!))),
	},
	{
		id: "impulse_from_F_t",
		target: SYM.J,
		implicitEligible: true,
		inputs: [
			{ slot: "F", candidates: [SYM.F, SYM.F_net], expectedDims: [DIM_FORCE] },
			{ slot: "t", candidates: [SYM.Delta_t, SYM.t], expectedDims: [DIM_TIME] },
		],
		buildExpr: v => mul(vNode(v.F!), vNode(v.t!)),
	},

	// Work, Potential Energy, Power
	{
		id: "pe_from_m_g_h",
		target: SYM.U_g,
		targetAliases: ["E"],
		implicitEligible: true,
		inputs: [
			{ slot: "m", candidates: [SYM.m], expectedDims: [DIM_MASS] },
			{ slot: "g", candidates: [SYM.g], expectedDims: [DIM_ACCEL] },
			{ slot: "h", candidates: [SYM.h], expectedDims: [DIM_LENGTH] },
		],
		buildExpr: v => mul(mul(vNode(v.m!), vNode(v.g!)), vNode(v.h!)),
	},
	{
		id: "work_from_F_d",
		target: SYM.W,
		implicitEligible: true,
		inputs: [
			{ slot: "F", candidates: [SYM.F, SYM.F_net], expectedDims: [DIM_FORCE] },
			{ slot: "d", candidates: [SYM.d, SYM.Delta_x], expectedDims: [DIM_LENGTH] },
		],
		buildExpr: v => mul(vNode(v.F!), vNode(v.d!)),
	},
	{
		id: "power_from_W_t",
		target: SYM.P,
		implicitEligible: true,
		inputs: [
			{ slot: "W", candidates: [SYM.W, SYM.E], expectedDims: [DIM_ENERGY] },
			{ slot: "t", candidates: [SYM.Delta_t, SYM.t], expectedDims: [DIM_TIME] },
		],
		buildExpr: v => frac(vNode(v.W!), vNode(v.t!)),
	},
	{
		id: "power_from_F_v",
		target: SYM.P,
		implicitEligible: false,
		inputs: [
			{ slot: "F", candidates: [SYM.F, SYM.F_net], expectedDims: [DIM_FORCE] },
			{ slot: "v", candidates: [SYM.v], expectedDims: [DIM_VELOCITY] },
		],
		buildExpr: v => mul(vNode(v.F!), vNode(v.v!)),
	},

	// Circular motion, Waves, Springs, Pressure, Density, Circuits
	{
		id: "ac_from_v_r",
		target: SYM.a_c,
		targetAliases: ["a"],
		implicitEligible: true,
		inputs: [
			{ slot: "v", candidates: [SYM.v], expectedDims: [DIM_VELOCITY] },
			{ slot: "r", candidates: [SYM.r], expectedDims: [DIM_LENGTH] },
		],
		buildExpr: v => frac(sq(vNode(v.v!)), vNode(v.r!)),
	},
	{
		id: "wave_speed",
		target: SYM.v,
		implicitEligible: true,
		inputs: [
			{ slot: "f", candidates: [SYM.f], expectedDims: [DIM_FREQUENCY] },
			{ slot: "lambda", candidates: [SYM.lambda], expectedDims: [DIM_LENGTH] },
		],
		buildExpr: v => mul(vNode(v.f!), vNode(v.lambda!)),
	},
	{
		id: "freq_from_period",
		target: SYM.f,
		implicitEligible: false,
		inputs: [
			{ slot: "T", candidates: [SYM.T], expectedDims: [DIM_TIME] },
		],
		buildExpr: v => frac(nNode(1), vNode(v.T!)),
	},
	{
		id: "period_from_freq",
		target: SYM.T,
		implicitEligible: false,
		inputs: [
			{ slot: "f", candidates: [SYM.f], expectedDims: [DIM_FREQUENCY] },
		],
		buildExpr: v => frac(nNode(1), vNode(v.f!)),
	},
	{
		id: "hooke_force",
		target: SYM.F,
		implicitEligible: true,
		inputs: [
			{ slot: "k", candidates: [SYM.k], expectedDims: [DIM_SPRING] },
			{ slot: "x", candidates: [SYM.x, SYM.Delta_x], expectedDims: [DIM_LENGTH] },
		],
		buildExpr: v => mul(vNode(v.k!), vNode(v.x!)),
	},
	{
		id: "pressure_from_F_A",
		target: SYM.P,
		implicitEligible: true,
		inputs: [
			{ slot: "F", candidates: [SYM.F, SYM.F_N], expectedDims: [DIM_FORCE] },
			{ slot: "A", candidates: [SYM.A], expectedDims: [DIM_AREA] },
		],
		buildExpr: v => frac(vNode(v.F!), vNode(v.A!)),
	},
	{
		id: "density_from_m_V",
		target: SYM.rho,
		implicitEligible: true,
		inputs: [
			{ slot: "m", candidates: [SYM.m], expectedDims: [DIM_MASS] },
			{ slot: "V", candidates: [SYM.V], expectedDims: [DIM_VOLUME] },
		],
		buildExpr: v => frac(vNode(v.m!), vNode(v.V!)),
	},
	{
		id: "ohm_voltage",
		target: SYM.V,
		implicitEligible: true,
		inputs: [
			{ slot: "I", candidates: [SYM.I], expectedDims: [DIM_CURRENT] },
			{ slot: "R", candidates: [SYM.R], expectedDims: [DIM_RESISTANCE] },
		],
		buildExpr: v => mul(vNode(v.I!), vNode(v.R!)),
	},
	{
		id: "ohm_current",
		target: SYM.I,
		implicitEligible: true,
		inputs: [
			{ slot: "V", candidates: [SYM.V], expectedDims: [DIM_VOLTAGE] },
			{ slot: "R", candidates: [SYM.R], expectedDims: [DIM_RESISTANCE] },
		],
		buildExpr: v => frac(vNode(v.V!), vNode(v.R!)),
	},
	{
		id: "ohm_resistance",
		target: SYM.R,
		implicitEligible: false, // {V, I} can also compute P = I*V
		inputs: [
			{ slot: "V", candidates: [SYM.V], expectedDims: [DIM_VOLTAGE] },
			{ slot: "I", candidates: [SYM.I], expectedDims: [DIM_CURRENT] },
		],
		buildExpr: v => frac(vNode(v.V!), vNode(v.I!)),
	},
	{
		id: "elec_power",
		target: SYM.P,
		implicitEligible: false,
		inputs: [
			{ slot: "I", candidates: [SYM.I], expectedDims: [DIM_CURRENT] },
			{ slot: "V", candidates: [SYM.V], expectedDims: [DIM_VOLTAGE] },
		],
		buildExpr: v => mul(vNode(v.I!), vNode(v.V!)),
	},
];

function matchFormulaInputs(
	formula: PhysicsFormula,
	env: ReadonlyMap<string, Quantity>,
): { matchedVars: Record<string, VarSymbol>; usedIds: Set<string> } | { unitMismatch: string } | null {
	const matchedVars: Record<string, VarSymbol> = {};
	const usedIds = new Set<string>();
	let firstMismatch: string | null = null;

	for (const input of formula.inputs) {
		let matched: VarSymbol | null = null;
		for (const cand of input.candidates) {
			const q = env.get(cand.id);
			if (!q) continue;
			const actual = q.namedDimension ?? q.dim;
			const dimOk = !q.displayUnit?.angle && (input.expectedDims.some(d => sameDimension(d,actual)) || isDimensionless(actual));
			if (dimOk) {
				matched = cand;
				break;
			}
			if (!firstMismatch) {
				firstMismatch = `Incompatible units for ${cand.id}`;
			}
		}
		if (!matched) {
			return firstMismatch ? { unitMismatch: firstMismatch } : null;
		}
		matchedVars[input.slot] = matched;
		usedIds.add(matched.id);
	}
	const bare = [...usedIds].filter(id=>isDimensionless(env.get(id)!.dim));
	if (bare.length && bare.length !== usedIds.size) return {unitMismatch:"Missing units for " + bare.join(", ") + "."};
	if (matchedVars.t && env.get(matchedVars.t.id)!.siValue <= 0) return {unitMismatch:"Use a positive elapsed time."};
	return { matchedVars, usedIds };
}

/** Both the preview and explicit requests use the same signed motion
 * equations. Displacement measures change in position. Distance counts
 * the path on both sides of a turn. */
function solveFormula(formula:PhysicsFormula, vars:Record<string,VarSymbol>, target:VarSymbol,
	env:ReadonlyMap<string,Quantity>, speedOnly = false): SolvedEquation {
	let expr = formula.buildExpr(vars);
	const value = (slot:string) => env.get(vars[slot]!.id)!.siValue;
	const absolute = (arg:ExprNode):ExprNode => ({kind:"call",fn:"abs",arg});
	const refuse = (warning:string):SolvedEquation => ({target,expr,outcome:{ok:false,warning}});
	if (target.id === "d") {
		if (vars.vi && vars.t) {
			const vi = vNode(vars.vi), t = vNode(vars.t);
			const vf = vars.vf ? vNode(vars.vf) : add(vi,mul(vNode(vars.a!),t));
			const end = vars.vf ? value("vf") : value("vi")+value("a")*value("t");
			if (value("vi") * end < 0) {
				const a = vars.a ? vNode(vars.a) : frac(sub(vf,vi),t);
				expr = frac(add(sq(vi),sq(vf)),mul(nNode(2),absolute(a)));
			} else if (value("vi") < 0 || end < 0) expr = absolute(expr);
		} else if (vars.v && value("v") < 0) expr = absolute(expr);
	}
	if (formula.id === "time_from_dist_vel" && vars.d?.id === "d" && value("v") < 0) expr = absolute(expr);
	if (formula.id === "vf_from_vi_a_d") {
		const magnitude = evaluateExpr(expr,env);
		if (!magnitude.ok) return {target,expr,outcome:magnitude};
		const v = magnitude.quantity.siValue, vi = value("vi"), a = value("a");
		if (vars.d?.id === "d" && (vi < 0 || a < 0)) {
			return refuse("Give signed displacement or elapsed time to resolve the direction of motion.");
		}
		if (a === 0) {
			if (vi === 0 ? value("d") !== 0 : value("d") / vi < 0) return refuse("No forward time reaches this displacement.");
			expr = vNode(vars.vi!);
		} else {
			const plus = (v-vi)/a >= 0;
			const minus = (-v-vi)/a >= 0;
			if (!plus && !minus) return refuse("No forward time reaches this displacement.");
			if (plus && minus && v !== 0) {
				if (speedOnly) return {target,expr,outcome:magnitude,magnitudeOnly:true};
				return refuse("Two directions are possible. Give the elapsed time, or ask for speed.");
			}
			if (!plus) expr = {kind:"unary",op:"-",operand:expr};
		}
	}
	const outcome = evaluateExpr(expr,env);
	if (outcome.ok && (target.id === "t" || target.id === "Delta_t") && outcome.quantity.siValue < 0) {
		return refuse("The given motion would require negative elapsed time.");
	}
	return {target,expr,outcome};
}

/**
 * Infer a unique common physics target from givens when no explicit formula or query was given.
 * Only fires when exactly one distinct physics target matches cleanly and covers the givens.
 */
export function inferUniquePhysicsTarget(env: ReadonlyMap<string, Quantity>): SolvedEquation | {warning:string} | null {
	if (env.size < 2) return null;

	const matches: { formula: PhysicsFormula; vars: Record<string, VarSymbol> }[] = [];
	const issues = new Set<string>();

	for (const formula of PHYSICS_FORMULAS) {
		if (!formula.implicitEligible) continue;
		if (env.has(formula.target.id)) continue;
		if (formula.targetAliases?.some(a => env.has(a))) continue;

		const res = matchFormulaInputs(formula, env);
		if (!res) continue;
		if ("unitMismatch" in res) {
			// A partial match is not enough to call a number a missing unit.
			if (env.size === formula.inputs.length &&
				formula.inputs.every(slot=>slot.candidates.some(symbol=>env.has(symbol.id))) &&
				(res.unitMismatch.startsWith("Missing units") || res.unitMismatch.startsWith("Use a positive") ||
					[...env.values()].some(q=>q.displayUnit?.angle))) issues.add(res.unitMismatch);
			continue;
		}

		// Prefer formulas that use ALL provided variables (so extra unrelated givens don't trigger surprises)
		if (res.usedIds.size !== env.size) continue;

		matches.push({ formula, vars: res.matchedVars });
	}

	if (matches.length === 0) return issues.size === 1 ? {warning:[...issues][0]!} : null;

	// Check uniqueness by target id
	const distinctTargets = new Set(matches.map(m => m.formula.target.id));
	if (distinctTargets.size !== 1) return null;

	const chosen = matches[0]!;
	return solveFormula(chosen.formula,chosen.vars,chosen.formula.target,env);
}

/**
 * Solve an explicitly requested physics target (e.g. "find acceleration", "what is kinetic energy")
 * using the physics formula library.
 */
export function solveRequestedPhysicsTarget(
	target: VarSymbol,
	env: ReadonlyMap<string, Quantity>,
	label = target.id,
): SolvedEquation | { warning: string } | null {
	let unitWarning: string | null = null;
	const candidates: { formula: PhysicsFormula; vars: Record<string, VarSymbol> }[] = [];

	for (const formula of PHYSICS_FORMULAS) {
		const matchesTarget = formula.target.id === target.id
			|| Boolean(formula.targetAliases?.includes(target.id));
		if (!matchesTarget) continue;
		// A letter alone is ambiguous (P, T, V). Respect an explicit name
		// even when the inputs are all dimensionless.
		const named = namedDimension(label);
		if (named) {
			const output = formula.id === "pressure_from_F_A" ? DIM_PRESSURE : formula.id === "period_from_freq" ? DIM_TIME :
				formula.id === "ohm_voltage" ? DIM_VOLTAGE : formula.target.id === "P" ? DIM_POWER : undefined;
			if (!output || !sameDimension(output,named)) continue;
		}

		const res = matchFormulaInputs(formula, env);
		if (!res) continue;
		if ("unitMismatch" in res) {
			unitWarning = res.unitMismatch;
			continue;
		}
		candidates.push({ formula, vars: res.matchedVars });
	}

	if (candidates.length === 0) {
		return unitWarning ? { warning: unitWarning } : null;
	}

	// Pick the candidate that uses the most givens (most specific formula, e.g. 3-var kinematics over 2-var)
	candidates.sort((a, b) => b.formula.inputs.length - a.formula.inputs.length);
	const chosen = candidates[0]!;
	const solution = solveFormula(chosen.formula,chosen.vars,target,env,/\bspeed$/i.test(label));
	if (!solution.outcome.ok) return {warning:solution.outcome.warning};
	return {...solution,outcome:{ok:true,quantity:withQuantityName(label,solution.outcome.quantity)}};
}
