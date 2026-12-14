import { correctVoiceLines, parseVoiceAction } from "../voice-commands";
import { parseWordInteger } from "./lab-engine";
import { cleanLine, pageLimit, type PageLine, type Reading } from "./page-reader";

export type PageWork = {page:Reading; selected:number[]};
export const emptyPage = ():PageWork => ({page:{lines:[]},selected:[]});
export const transcription = (lines:PageLine[]) => lines.map(line=>line.text).join("\n");
export const inScope = ({page,selected}:PageWork) =>
	selected.length ? page.lines.filter((_,i)=>selected.includes(i)) : page.lines;

const equation = /^(.+?)(\s*(?:[=≈≃≡]|\bequals?\b)\s*)(.+)$/i;
export const isEquation = (text:string) => equation.test(text);
const lineError = "Choose a line number shown on the page.";
const selectError = "Select lines first. Try “select lines two through four”.";

function position(value:string, count:number) {
	if (value === "last") return count - 1;
	const n = parseWordInteger(value.split(/[ -]/));
	return n && n <= count ? n-1 : -1;
}

// All targets are explicit. Never fall back to the whole page or the last
// line when a requested number, range or selection cannot be resolved.
export function paperTarget(target:string, work:PageWork):number[]|string {
	const {page:{lines},selected} = work;
	if (target === "page") return lines.map((_,i)=>i);
	if (target === "last line") return lines.length ? [lines.length-1] : lineError;
	if (target === "equations") {
		const ids = lines.flatMap((line,i)=>isEquation(line.text) ? [i] : []);
		return ids.length ? ids : "No complete equations found. Choose a line by number.";
	}
	if (/^(?:selection|selected(?: lines?| equations?)?)$/.test(target)) {
		if (!selected.length) return selectError;
		if (target.includes("equation") && !selected.every(i=>isEquation(lines[i]!.text))) {
			return "Some selected lines aren’t equations. Check the selection.";
		}
		return selected;
	}
	const match = /^lines? (?:number )?([a-z\d -]{1,52})$/.exec(target);
	if (!match) return lineError;
	const parts = match[1]!.split(/ (through|to|and) /);
	if (parts.length > 3) return lineError;
	const first = position(parts[0]!,lines.length);
	if (first < 0) return lineError;
	if (parts.length === 1) return [first];
	const last = position(parts[2]!,lines.length);
	if (last <= first) return lineError;
	return parts[1] === "and" ? [first,last] : Array.from({length:last-first+1},(_,i)=>first+i);
}

export function typedPage(raw:string):Reading|string {
	const lines = raw.split(/\r?\n/).map(cleanLine).filter(Boolean).map(text=>({text}));
	if (lines.length > 36 || lines.some(line=>line.text.length > 400) || raw.length > pageLimit) {
		return "Use up to 36 lines, 400 characters per line and 4,000 total.";
	}
	return {lines};
}

function spokenValue(raw:string) {
	const match = /^(?:(negative |minus |[-−]))?(\d+(?:\.\d+)?|[a-z]+(?:[ -][a-z]+)?)$/.exec(raw.toLowerCase());
	if (!match) return;
	const value = /^\d/.test(match[2]!) ? match[2] : parseWordInteger(match[2]!.split(/[ -]/));
	if (value != null) return (match[1] ? "-" : "")+value;
}

// A spoken "eight" should match an OCR digit, but never part of 18,
// 0.8 or a signed value. Replacing a whole token keeps its units intact.
function replaceNumber(text:string, from:string, to:string) {
	const tokens = /(?<![\p{L}\p{N}_.+−-])[-−]?\d+(?:\.\d+)?(?![\p{L}\p{N}_]|\.\d)/gu;
	const hit = [...text.matchAll(tokens)].findLast(match=>match[0].replace("−","-") === from);
	if (hit) return text.slice(0,hit.index) + to + text.slice(hit.index!+hit[0].length);
}

// Return only new data. Replacement text never re-enters command routing.
export function correctPage(phrase:string, {page,selected}:PageWork):PageWork|string|null {
	const lines = [...page.lines];
	const add = /^(?:add|dictate|new) (?:a )?line[,:]? (.+)$/i.exec(phrase);
	const change = /^(?:change|replace|correct) (?:the )?(?:page )?line ([\da-z -]{1,22}?) (?:to|with) (.+)$/i.exec(phrase);
	const remove = /^(?:delete|remove) (?:the )?(?:page )?(?:line ([\da-z -]{1,22})|(last) line)$/i.exec(phrase);
	let nextSelection = selected;
	if (add) {
		lines.push({text:cleanLine(add[1]!)});
	} else if (change || remove) {
		const index = position((change?.[1] ?? remove?.[1] ?? "last").toLowerCase(),lines.length);
		if (index < 0) return lineError;
		if (change) lines[index] = {text:cleanLine(change[2]!)};
		else {
			lines.splice(index,1);
			nextSelection = selected.filter(n=>n !== index).map(n=>n>index ? n-1 : n);
		}
	} else {
		const action = parseVoiceAction(phrase);
		if (action.type !== "replace" || !/^replace /i.test(phrase)) return null;
		const ids = selected.length ? selected : lines.map((_,i)=>i);
		const number = spokenValue(action.from);
		let found = false;
		for (const id of ids.toReversed()) {
			const before = lines[id]!.text;
			let after = number && replaceNumber(before,number,spokenValue(action.to) ?? action.to);
			if (!after && (!number || !/\d/.test(action.from))) after = correctVoiceLines([before],action)?.[0];
			if (after) {
				lines[id] = {text:cleanLine(after)};
				found = true;
				break;
			}
		}
		if (!found) return "No match. Try “change line two to…”";
	}
	const checked = typedPage(transcription(lines));
	if (typeof checked === "string") return checked;
	if (checked.lines.length !== lines.length) return "Say the full replacement line.";
	return {page:{lines,limited:page.limited},selected:nextSelection};
}

export type RecallCard = {question:string; answer:string; line:number};

function mask(text:string) {
	const sides = equation.exec(text);
	if (sides) return {question:sides[1] + sides[2]! + "____", answer:sides[3]!};
	// Prefer a number or distinctive term over a short function word.
	const terms = [...text.matchAll(/[-−+]?\d+(?:[.,]\d+)?%?|\p{L}[\p{L}\p{M}-]*/gu)];
	if (!terms.length) return;
	const term = terms.find(m=>/\d/.test(m[0])) ?? terms.sort((a,b)=>b[0].length-a[0].length)[0]!;
	const start = term.index!;
	const question = text.slice(0,start) + "____" + text.slice(start+term[0].length);
	if (!/[\p{L}\p{N}]/u.test(question)) return;
	return {question,answer:term[0]};
}

export function localRecall(lines:PageLine[]) {
	const cards:RecallCard[] = [];
	for (const [index,line] of lines.entries()) {
		const prompt = mask(line.text);
		if (!prompt || cards.some(card=>card.question === prompt.question)) continue;
		cards.push({...prompt,line:index+1});
		if (cards.length === 5) break;
	}
	return cards;
}
