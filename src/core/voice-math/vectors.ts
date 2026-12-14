import { evaluateExpr } from "./evaluator.ts";
import { normalizeComponentNames } from "./component-names.ts";
import { formatExprLatex, parseExpression, type ParseOptions } from "./parser.ts";
import { formatQuantityLatex, sameDimension } from "./units.ts";
import type { ExprNode, Quantity, VarSymbol } from "./types.ts";

const symbols: Record<string, string> = {
	velocity: "v", momentum: "p", force: "F", acceleration: "a", position: "r", displacement: "\\Delta r",
};

/** Keep the body and state separate. Puck A's initial velocity is neither
 * the scalar v_i nor the function v(A). */
export function vectorTarget(text: string): (VarSymbol & { componentBase?: string }) | undefined {
	const name = text.trim().replace(/,$/, "").trim();
	const words = /^(?:the )?(?:(initial|final) )?(velocity|momentum|force|acceleration|position|displacement)(?: (?:of |for )?(?:(?:puck|cart|object|ball|block) )?([a-z]|\d{1,2}))?$/i.exec(name);
	const typed = /^([vpFar])(?:_?\{?([A-Z]|\d{1,2})[,_]?([if])?\}?|_?([if])_?([A-Z]|\d{1,2})?)?$/.exec(words ? name : normalizeComponentNames(name));
	if (!words && !typed) return;
	const symbol = words ? symbols[words[2]!.toLowerCase()]! : typed![1]!;
	const body = words?.[3]?.toUpperCase() ?? typed?.[2] ?? typed?.[5];
	const state = words?.[1]?.[0]?.toLowerCase() ?? typed?.[3] ?? typed?.[4];
	const subscript = [body, state].filter(Boolean).join(",");
	return {
		id: ["vector", symbol, body, state].filter(Boolean).join("_"),
		componentBase: symbol === "v" || symbol === "p" ? [symbol, state, body].filter(Boolean).join("_") : undefined,
		latex: "\\vec{" + symbol + "}" + (subscript ? "_{" + subscript + "}" : ""),
	};
}

// A speech homophone is only an axis when both coefficients parse and
// the other axis is present. Never globally replace the words "I have".
const axes = /^(.+?)\s*,?\s*(?:\b(?:i|eye)[ -]?(?:hat|have|had|hap)\b|[iî]̂?)\s*,?\s*(plus\b|minus\b|[+−-])\s*(.+?)\s*,?\s*(?:\b(?:j|jay)[ -]?(?:hat|hap|had)\b|[jĵ]̂?)$/i;
const basis = (x: string, sign: string, y: string) => x + "\\,\\hat{\\imath} " + sign + " " + y + "\\,\\hat{\\jmath}";
function component(node: ExprNode) {
	const latex = formatExprLatex(node);
	return node.kind === "binary" && (node.op === "+" || node.op === "-") ? "(" + latex + ")" : latex;
}

export function vectorExpression(text: string, options: ParseOptions = {}, env: ReadonlyMap<string, Quantity> = new Map()) {
	if (!/(?:hat|hap|had|[jĵ]̂?)$/i.test(text)) return;
	const pair = axes.exec(text.replace(/\s+/g, " "));
	if (!pair) return;
	const x = parseExpression(pair[1]!, options);
	const y = parseExpression(pair[3]!, options);
	if (!x.ok || !y.ok) return;
	const sign = /^(?:-|−|minus)$/i.test(pair[2]!) ? "-" : "+";
	const expression = basis(component(x.ast), sign, component(y.ast));
	const a = evaluateExpr(x.ast, env);
	const b = evaluateExpr(y.ast, env);
	if (!a.ok || !b.ok) return { expression };
	if (!sameDimension(a.quantity.dim, b.quantity.dim) && a.quantity.siValue !== 0 && b.quantity.siValue !== 0) {
		return { expression, warning: "Vector components need compatible units" };
	}
	const negative = (sign === "-") !== (b.quantity.siValue < 0);
	const value = basis(formatQuantityLatex(a.quantity), negative && b.quantity.siValue !== 0 ? "-" : "+",
		formatQuantityLatex({ ...b.quantity, siValue: Math.abs(b.quantity.siValue) }));
	return {
		expression, value,
		components: {
			x: a.quantity,
			y: sign === "-" ? { ...b.quantity, siValue: -b.quantity.siValue } : b.quantity,
		},
	};
}
