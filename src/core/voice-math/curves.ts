import { evaluateFuncCallWithTrace } from "./evaluator.ts";
import { formatDimensionPlain, isDimensionless, sameDimension } from "./units.ts";
import type { FunctionContext, Quantity } from "./types.ts";

export type Curve = { name: string; argument: string; unit: string; values: (number | null)[] };

// Evaluate the same syntax tree and unrounded quantities as a call on paper.
// Bound total work across nested calls, even for a circular definition.
export function sampleCurves(env: ReadonlyMap<string, Quantity>, context: FunctionContext): Curve[] {
	let budget = 8000;
	const ctx = { ...context, spendCall: () => --budget >= 0 };
	return [...ctx.defs.values()].slice(-6).map(({ fn, param }) => {
		let dimension;
		const values: Curve["values"] = [];
		for (let i = -100; i <= 100; i++) {
			const result = evaluateFuncCallWithTrace(fn, { kind: "number", value: i / 10 }, env, ctx);
			const q = result.ok ? result.quantity : undefined;
			if (q) dimension ??= q.dim;
			values.push(q && dimension && sameDimension(dimension, q.dim) && Number.isFinite(q.siValue)
				? q.siValue : null);
		}
		const unit = dimension && !isDimensionless(dimension) ? formatDimensionPlain(dimension) : "";
		return { name: fn.id, argument: param.id, unit, values };
	});
}
