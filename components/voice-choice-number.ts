import { spokenChoiceClauses } from "./voice-commands";

// “The answer is four” can refer to the value on A or option D. Only a
// positional noun or letter can disambiguate when those disagree.
const numbers = ["zero","one","two","three","four","five","six","seven","eight","nine","ten",
	"eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen","twenty"];

export function ambiguousSpokenNumber(text: string, labels: readonly string[], indices: readonly number[]) {
	const conflicts = new Set<number>();
	for (const [index, label] of labels.entries()) {
		const value = label.trim().toLowerCase().replace(/\$/g,"").match(/^([a-z]+|\d+(?:\.\d+)?)(?=$|[a-z\s\\°])/);
		if (!value) continue;
		const n = /^\d/.test(value[1]!) ? Number(value[1]) : numbers.indexOf(value[1]!);
		if (n > 0 && n !== index + 1 && indices.includes(n - 1)) conflicts.add(n);
	}
	if (!conflicts.size) return false;
	// A trailing “submit answer” does not erase an earlier “choose four”.
	// Each new cue starts its own list. “Options four and two” explicitly
	// names positions, but “answers A and two” still needs a value check.
	for (const command of spokenChoiceClauses(text)) {
		let positional = false;
		let namedAnswer = false;
		for (const word of command.match(/[a-z]+|\d+/g) ?? []) {
			if (/^(?:options?|choices?|letters?)$/.test(word)) positional = true;
			if (/^answers?$/.test(word)) { positional = false; namedAnswer = true; }
			if (positional) continue;
			const n = namedAnswer && word === "for" ? 4 : namedAnswer && /^(?:to|too)$/.test(word) ? 2 :
				/^\d+$/.test(word) ? Number(word) : numbers.indexOf(word);
			if (conflicts.has(n)) return true;
		}
	}
	return false;
}
