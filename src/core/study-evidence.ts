import { lookupAtomicUnit, sameDimension } from "./voice-math/units.ts";

/** Narrow checks for directly stated quantities. An unparsed question
 * is outside this check, never evidence that an answer is correct. */
function notation(text: string) {
	return text.normalize().replace(/\p{Cf}/gu, "").trim()
		.replace(/\\[()[\]]|\$/g, "").replace(/−/g, "-")
		.replace(/\\(?:times|cdot)\b|×/g, "*").replace(/\\div\b|÷/g, "/")
		.replace(/\\(?:mathrm|text)\{([a-zA-Zµ°/·*^²³0-9-]+)\}/g," $1")
		.replace(/\\(?:d?frac|tfrac)\{(-?\d+)\}\{(\d+)\}/g," $1/$2")
		.replace(/\\[,;:!]/g," ").replace(/\s+/g," ").trim().replace(/[.?!]$/, "").trim()
		.replace(/(?<![\d,])\d{1,3}(?:,\d{3})+(?![\d,])/g, group => group.replaceAll(",",""));
}

type Ratio = readonly [bigint, bigint];
const decimal = String.raw`[+-]?(?:\d{1,20}(?:\.\d{1,20})?|\.\d{1,20})`;
const binary = new RegExp("^(" + decimal + ")\\s*([+*/-])\\s*(" + decimal + ")$");
function number(text:string): Ratio {
	const scale = text.split(".")[1]?.length ?? 0;
	return [BigInt(text.replace(".","")), 10n ** BigInt(scale)];
}

function calculate([a,b]: Ratio, op:string, [c,d]: Ratio): Ratio {
	switch(op) {
		case "+": return [a*d+c*b,b*d];
		case "-": return [a*d-c*b,b*d];
		case "*": return [a*c,b*d];
		default: return [a*d,b*c];
	}
}

const simple = new RegExp("^"+decimal+"$");
function literal(value: string): Ratio | undefined {
	const text = notation(value.replace(/^\s*(?:it is|it['’]s|(?:the )?(?:answer|result) is)\s+/i,""));
	if (simple.test(text)) return number(text);
	const mixed = /^([+-]?)(\d{1,20}) (\d{1,20})\s*\/\s*(\d{1,20})$/.exec(text);
	if (mixed) {
		const denominator = BigInt(mixed[4]!);
		return [(mixed[1] === "-" ? -1n : 1n) * (BigInt(mixed[2]!)*denominator + BigInt(mixed[3]!)), denominator];
	}
	const pair = binary.exec(text);
	if (pair?.[2] === "/") return calculate(number(pair[1]!),"/",number(pair[3]!));
}

function same([a,b]:Ratio,[c,d]:Ratio) {
	return b !== 0n && d !== 0n && a*d === c*b;
}

export function ambiguousChoices(options: string[]) {
	const seen = new Set<string>();
	const values: Ratio[] = [];
	for (const option of options) {
		const label = notation(option);
		if (!label || seen.has(label)) return true;
		seen.add(label);
		const value = literal(option);
		if (value) {
			if (values.some(prev => same(prev,value))) return true;
			values.push(value);
		}
	}
	return false;
}

export function revealsKey(text:string) {
	return /\b(?:the (?:correct )?(?:answer|choice|option) is|correct (?:answer|option)\s*[:=]|answer key\s*[:=])\s*\S/i
		.test(notation(text).replace(/[*_]/g,""));
}

export function arithmeticConflict(question: string, choices: string[], explanation = "") {
	const expression = notation(question.replace(/^\s*(?:(?:what|which number) is|what['’]s|calculate|compute|evaluate)\s+/i, "")).replace(/\s*=$/,"");
	const pair = binary.exec(expression);
	if (!pair) return false;
	const expected = calculate(number(pair[1]!),pair[2]!,number(pair[3]!));
	function contradicts(reply:string) {
		const value = literal(reply);
		if (value) return !same(expected,value);
		const words = notation(reply);
		if (/^(?:[+-]?(?:infinity|∞)|NaN)$/i.test(words)) return true;
		return expected[1] !== 0n && /^(?:undefined|not defined|no solution)$/i.test(words);
	}
	if (choices.some(contradicts)) return true;
	// Do not mine unrelated examples or rounded explanations for numbers.
	// Match exact left sides across standalone clauses.
	return explanation.split(/[;!\n]|\.\s+|,\s+/).some(clause => {
		const [lhs,rhs,extra] = notation(clause).split("=");
		const stated = lhs && binary.exec(lhs.trim());
		return !!(rhs && !extra && stated && pair[2] === stated[2] &&
			same(number(pair[1]!),number(stated[1]!)) && same(number(pair[3]!),number(stated[3]!)) &&
			contradicts(rhs.trim()));
	});
}

// Only map unambiguous short names in direct recall questions. P, V and T
// each have several meanings in the notebook.
const fields = new Map([["m","mass"], ["v","velocity"], ["t","time"], ["a","acceleration"], ["F","force"]]);
function directQuantity(text:string) {
	const pair = /^(.+?)([a-zA-Zµ°][a-zA-Zµ°/·*^²³0-9-]*)?$/.exec(text);
	const amount = pair && literal(pair[1]!);
	return amount ? {amount,unit:pair?.[2] ?? ""} : undefined;
}

// Only compare a direct recall to the cited line. A question about twice
// the mass, for instance, can legitimately have a different answer.
export function recallConflict(source:string, question:string, answer:string) {
	const request = /^what is (?:the )?([a-z]+)$/i.exec(notation(question));
	const fact = /^([a-z]+)\s*=\s*(.+)$/i.exec(notation(source));
	if (!request || !fact) return false;
	const field = (name:string) => name.length === 1 ? fields.get(name) ?? name : name.toLowerCase();
	if (field(request[1]!) !== field(fact[1]!)) return true;
	const given = directQuantity(fact[2]!);
	const reply = directQuantity(notation(answer.replace(/^(?:it is|it['’]s|(?:the )?(?:answer|result) is)\s+/i,"")));
	if (!given || !reply) return false;
	if (given.amount[1]===0n || reply.amount[1]===0n) return true;
	if (given.unit === reply.unit || !reply.unit) return !same(given.amount, reply.amount);
	const left = lookupAtomicUnit(given.unit)?.spec;
	const right = lookupAtomicUnit(reply.unit)?.spec;
	if (!left || !right || left.angle !== right.angle) return false;
	if (!sameDimension(left.dim,right.dim)) return true;
	const numeric = ([n,d]:Ratio)=>Number(n)/Number(d);
	const a = numeric(given.amount)*left.toSI, b = numeric(reply.amount)*right.toSI;
	return Math.abs(a-b) > 1e-12 * Math.max(Math.abs(a), Math.abs(b));
}
