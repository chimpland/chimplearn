import { formatVoiceWork, originalUnit, reviseMotion, spokenScalar, voiceVariable } from "@/src/core";
import { isSpokenFunction } from "./voice-disfluencies";

// Only interpret finalized speech or explicitly typed commands.
export type VoiceAction =
	| { type: "submit"; confidence?: number }
	| { type: "confirm" | "cancel" | "pause" | "resume" | "stop" | "undo" | "redo" | "clear" | "reveal" | "next" | "help" | "hideHelp" | "unknown" }
	| { type: "mode"; mode: "teach" | "practice" }
	| { type: "choose"; index: number; remove: boolean; indices?: number[]; confidence?: number }
	| { type: "submitChoice"; indices: number[]; confidence?: number }
	| { type: "retryChoice" | "retryConfidence" }
	| { type: "confidence"; percent: number }
	| { type: "line"; index: number; text: string }
	| { type: "replace"; from: string; to: string; assignment: boolean }
	| { type: "dictate" | "edit"; text: string };

const ordinal = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const rankWord = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

// Common Mac speech homophones for option letters. Bare contexts exclude
// ordinary English words ("oh", "why", "you", "are", "queue", "tea") so
// spoken reasoning stays untouched; explicit choice prefixes accept them.
const BARE_LETTER_HOMOPHONES: Record<string, number> = {
	ay: 0,
	be: 1, bee: 1,
	see: 2, sea: 2,
	dee: 3,
	ef: 5, eff: 5,
	gee: 6,
	aitch: 7,
	jay: 9,
	kay: 10,
	el: 11, ell: 11,
	em: 12,
	en: 13,
	vee: 21,
	__w__: 22,
	zee: 25, zed: 25,
};

const PREFIXED_LETTER_HOMOPHONES: Record<string, number> = {
	alpha: 0, alfa: 0, bravo: 1, charlie: 2, delta: 3, echo: 4, foxtrot: 5,
	eh: 0, ei: 0,
	si: 2, ce: 2,
	de: 3,
	ee: 4,
	ach: 7,
	eye: 8, aye: 8,
	oh: 14, owe: 14,
	pea: 15, pee: 15,
	cue: 16, queue: 16, kew: 16,
	are: 17, ar: 17,
	es: 18, ess: 18,
	tea: 19, tee: 19,
	you: 20, ewe: 20,
	ex: 23,
	why: 24, wye: 24,
};

type ChoiceParseOpts = {
	prefixed: boolean;
	allowNumbers: boolean;
	allowNumberHomophones?: boolean;
	allowSpaceList: "none" | "letters-only" | "any";
};

function dedupeIndices(indices: number[]): number[] | undefined {
	const unique: number[] = [];
	for (const idx of indices) {
		if (!unique.includes(idx)) unique.push(idx);
	}
	return unique.length > 0 ? unique : undefined;
}

function cleanChoiceToken(raw: string): string {
	return raw.trim().replace(/^['"“”‘’]+|['"“”‘’]+$/g, "").replace(/\.$/, "").trim();
}

function parseChoiceToken(raw: string, opts: ChoiceParseOpts): number | undefined {
	const tok = cleanChoiceToken(raw);
	if (!tok) return undefined;
	if (/^[a-z]$/.test(tok)) return tok.charCodeAt(0) - 97;
	if (Object.hasOwn(BARE_LETTER_HOMOPHONES, tok)) return BARE_LETTER_HOMOPHONES[tok];
	if (opts.prefixed && Object.hasOwn(PREFIXED_LETTER_HOMOPHONES, tok)) return PREFIXED_LETTER_HOMOPHONES[tok];
	if (opts.allowNumbers) {
		if (/^\d+$/.test(tok)) return Number(tok) - 1;
		if (tok === "zero") return -1;
		const ord = ordinal.indexOf(tok);
		if (ord >= 0) return ord;
		const rank = rankWord.indexOf(tok);
		if (rank >= 0) return rank;
		if (opts.allowNumberHomophones) {
			if (tok === "to" || tok === "too") return 1;
			if (tok === "for") return 3;
		}
	}
	return undefined;
}

function splitExplicitChoiceParts(raw: string): string[] | undefined {
	const text = raw.trim().toLowerCase().replace(/[’‘]/g, "'").replace(/[“”"]/g, "").replace(/\bdouble[- ]?(?:u|you)\b/g, "__w__").replace(/\s+/g, " ").trim();
	if (!text || /\bor\b/.test(text)) return undefined;
	if (/^(?:,|&|and\b)|(?:,|&|\band)$/.test(text)) return undefined;
	if (/(?:,\s*,|&\s*&|\band\s+and\b|,\s*&|&\s*,|\band\s*,|&\s+and\b|\band\s*&)/.test(text)) return undefined;
	const parts = text.split(/\s*(?:,\s*and\b|\band\b|,|&)\s*/);
	if (parts.some((p) => !p.trim())) return undefined;
	return parts;
}

function parseChoiceList(raw: string, opts: ChoiceParseOpts): number[] | undefined {
	const parts = splitExplicitChoiceParts(raw);
	if (!parts) return undefined;
	const indices: number[] = [];
	for (const part of parts) {
		let item = part.trim();
		if (opts.prefixed) {
			item = item.replace(/^(?:the )?(?:option|choice|answer|letter|number)\s+/, "").trim();
		}
		if (opts.allowNumbers) {
			item = item.replace(/^the (?=(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b)/, "").trim();
		}
		if (!item) return undefined;
		if (/\s/.test(item)) {
			if (opts.allowSpaceList === "none") return undefined;
			const tokens = item.split(/\s+/);
			for (const tok of tokens) {
				const cleanedTok = cleanChoiceToken(tok);
				if (opts.allowSpaceList === "letters-only" && !/^(?:[a-z]|\d+)$/.test(cleanedTok)) return undefined;
				const idx = parseChoiceToken(tok, opts);
				if (idx === undefined) return undefined;
				indices.push(idx);
			}
		} else {
			const idx = parseChoiceToken(item, opts);
			if (idx === undefined) return undefined;
			indices.push(idx);
		}
	}
	return dedupeIndices(indices);
}

function parseOrdinalList(raw: string): number[] | undefined {
	const parts = splitExplicitChoiceParts(raw);
	if (!parts) return undefined;
	const indices: number[] = [];
	for (const part of parts) {
		const item = cleanChoiceToken(part.replace(/^the\s+/, ""));
		const idx = rankWord.indexOf(item);
		if (idx < 0) return undefined;
		indices.push(idx);
	}
	return dedupeIndices(indices);
}

function chooseAction(indices: number[], remove: boolean): VoiceAction {
	return indices.length > 1
		? { type: "choose", index: indices[0]!, indices, remove }
		: { type: "choose", index: indices[0]!, remove };
}

const underTwenty = ["zero", ...ordinal, "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const tens = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

// Require a confidence label, or an explicit percent inside an answer command.
// A bare number could be an option or part of the learner's work.
function confidencePercent(text: string, inAnswer = false): number | undefined {
	const clause = text.replace(/^(?:and )?(?:with |at )?/, "").replace(/^(?:i'm|i am) /, "");
	const named = /^(?:set )?(?:(?:my|a|the) )?confidence(?: level)?(?: is| to| of| at)?[:,]? (.+)$/.exec(clause);
	const rated = /^(.+) (?:confidence|confident|sure)$/.exec(clause);
	if (!named && !rated && !(inAnswer && /(?:%| percent)$/.test(clause))) return;
	const value = (named?.[1] ?? rated?.[1] ?? clause).replace(/(?: ?%| percent)$/, "");
	return spokenInteger(value);
}

/** Used by both percentages and notebook addresses. Accept a whole phrase
 * only, so "line two explains why" still belongs in the learner's notes. */
export function spokenInteger(value: string): number | undefined {
	if (/^\d{1,3}$/.test(value)) return Number(value);
	if (/^(?:(?:a|one) )?hundred$/.test(value)) return 100;
	const small = underTwenty.indexOf(value);
	if (small >= 0) return small;
	const [decade, unit, extra] = value.split(/[- ]/);
	const index = tens.indexOf(decade!);
	if (extra !== undefined || index < 0 || (unit !== undefined && !ordinal.slice(0, 9).includes(unit))) return;
	return (index + 2) * 10 + (unit ? ordinal.indexOf(unit) + 1 : 0);
}

/** Apple can put the percentage on either side of a choice. Match both
 * clauses in full so a second rating or a negation cannot be discarded. */
function confidenceAction(speech: string, choiceContext: boolean, onChoice?: (command: string) => void): VoiceAction | undefined {
	if (speech.length > 300 || !/(?:%|\b(?:confidence|confident|sure|percent)\b)/.test(speech)) return;
	const standalone = confidencePercent(speech);
	if (standalone !== undefined) return { type: "confidence", percent: standalone };
	const body = speech.replace(/[.,;! ]+(?:and )?submit(?: (?:my )?answer)?$/, "");
	const trailingSubmit = body !== speech;
	if (trailingSubmit) {
		const percent = confidencePercent(body, true);
		if (percent !== undefined) return { type: "submit", confidence: percent };
	}
	const tokens = body.split(" ");
	// Match the longest rating first. Otherwise the "one" of "one
	// hundred percent" could be taken as an extra selected option.
	for (let i = Math.min(12, tokens.length - 1); i > 0; i--) {
		for (const first of [false, true]) {
			const rating = (first ? tokens.slice(0, i) : tokens.slice(-i)).join(" ").replace(/[.,;!]+$/, "");
			const percent = confidencePercent(rating, true);
			if (percent === undefined) continue;
			const command = (first ? tokens.slice(i) : tokens.slice(0, -i)).join(" ").replace(/^and |[.,;!]+$/g, "")
				.replace(/^submit to (?=(?:answer|choice|option)\b)/, "submit ");
			if (!trailingSubmit && /^submit(?: (?:my |the )?answer)?$/.test(command))
				return { type: "submit", confidence: percent };
			const action = basicAction(command, choiceContext);
			if (action.type === "submitChoice" && !trailingSubmit) {
				onChoice?.(command);
				return { ...action, confidence: percent };
			}
			if (action.type === "choose" && !action.remove && choiceContext) {
				onChoice?.(command);
				return trailingSubmit ? { type: "submitChoice", indices: action.indices ?? [action.index], confidence: percent }
					: { ...action, confidence: percent };
			}
		}
	}
	if (/^(?:submit|send|confidence)\b/.test(speech) && /\b(?:submit|send)\b/.test(speech)) return { type: "retryConfidence" };
}

export function parseVoiceAction(transcript: string, choiceContext = false): VoiceAction {
	const speech = transcript.trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").replace(/[.,;:!。]+$/, "");
	// Preserve a spoken question before basicAction removes punctuation.
	if (speech.includes("?") && /\b(?:submit|send|start|confirm)\b/.test(speech)) return { type: "dictate", text: transcript.trim() };
	if (!speech.endsWith("?") && !/^(?:literal(?:ly)?|edit|replace|change)\b/.test(speech)) {
		const combined = confidenceAction(speech, choiceContext);
		if (combined && "confidence" in combined && combined.confidence !== undefined && combined.confidence > 100)
			return { type: "retryConfidence" };
		if (combined) return combined;
	}
	if (choiceContext && speech === "submit") return { type: "submit" };
	const action = basicAction(transcript, choiceContext);
	if (choiceContext && speech.includes("?") && action.type === "choose") return { type: "retryChoice" };
	if (/[?？]/.test(speech) && ["edit","clear","line","replace","next","undo","redo","reveal"].includes(action.type)) {
		return {type:"dictate",text:transcript.trim()};
	}
	return action;
}

function basicAction(transcript: string, choiceContext: boolean): VoiceAction {
	const cleaned = transcript.trim().replace(/[.?!,;:。]+$/, "").trim();
	// Apple punctuation depends on pause length. Strip it between the
	// command words, keeping the list separators between answer letters.
	const speech = cleaned.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
	const lowered = (choiceContext && !transcript.trim().endsWith("?")
		? speech.replace(/^(?:so[, ]+(?:i )?|i )(?=submit[,:. ]+(?:my |the )?(?:answer|choice|option)s?\b)/, "")
		: speech)
		.replace(/^(submit|send)[,:.]+\s+(?=(?:(?:my|the) )?(?:answers?|choices?|options?)\b)/, "$1 ")
		.replace(/^((?:submit|send) (?:(?:my|the) )?(?:answers?|choices?|options?))\.\s+/, "$1 ")
		.replace(/^(submit|send) (.+?)[, ]+please$/, "$1 $2");
	const words = lowered.replace(/[,:]/g, " ").replace(/\s+/g, " ").trim();
	// A short pause may produce both words in a single final.
	if (/^(?:submit (?:an answer|(?:my |the )?(?:answer|work|thinking))|send (?:my |the )?message|start (?:the |my )?(?:lesson|session|practice))(?:\.? confirm)?$/.test(words)) return { type: "submit" };
	// Explicit whole-final single-utterance choice submission (no confirmation).
	const submitRank = lowered.match(/^(?:submit|send) (?:my |the )?(.+?) (?:answers?|options?|choices?)(?:[.,]?\s+confirm)?$/);
	if (submitRank) {
		const indices = parseOrdinalList(submitRank[1]!);
		if (indices) return { type: "submitChoice", indices };
	}
	const submitNamed = lowered.match(/^(?:submit|send) (?:my |the )?(?:answers?|choices?|options?)(?: (?:as|is|are))?[:,]?\s+(.+?)(?:[.,]?\s+confirm)?$/);
	if (submitNamed) {
		const indices = parseChoiceList(submitNamed[1]!, { prefixed: true, allowNumbers: true, allowNumberHomophones: true, allowSpaceList: "any" });
		if (indices) return { type: "submitChoice", indices };
		if (choiceContext && /^(?:it|this|that|hey|ehm|uh|um)$/.test(submitNamed[1]!)) return { type: "retryChoice" };
	}
	const submitDirect = lowered.match(/^submit[:,]?\s+(letter[:,]?\s+)?(.+?)(?:[.,]?\s+confirm)?$/);
	if (submitDirect) {
		const hasLetter = !!submitDirect[1];
		const indices = parseChoiceList(submitDirect[2]!, { prefixed: hasLetter, allowNumbers: true, allowNumberHomophones: false, allowSpaceList: "letters-only" });
		if (indices) return { type: "submitChoice", indices };
	}
	if (/^(?:confirm|confirm (?:send|submission|answer)|yes send it)$/.test(words)) return { type: "confirm" };
	if (/^(?:cancel|cancel (?:submission|edit)|keep editing|never mind|nevermind)$/.test(words)) return { type: "cancel" };
	if (/^(?:pause|pause dictation|pause listening)$/.test(words)) return { type: "pause" };
	if (/^(?:resume|resume dictation|resume listening)$/.test(words)) return { type: "resume" };
	if (/^(?:stop listening|stop dictation|turn off (?:the )?microphone)$/.test(words)) return { type: "stop" };
	if (/^(?:undo|undo that|scratch that|undo last (?:change|step))$/.test(words)) return { type: "undo" };
	if (/^(?:redo|redo that)$/.test(words)) return { type: "redo" };
	if (/^(?:clear (?:my |the )?(?:work|draft|answer|calculator)|start over)$/.test(words)) return { type: "clear" };
	if (/^(?:show|reveal|open) (?:the )?(?:question|quiz|check)$/.test(words)) return { type: "reveal" };
	if (/^next (?:problem|question)$/.test(words)) return { type: "next" };
	if (/^(?:show (?:voice )?commands|voice help|what can i say)$/.test(words)) return { type: "help" };
	if (/^(?:hide (?:voice )?commands|close help)$/.test(words)) return { type: "hideHelp" };
	if (/^(?:i don't know|i do not know|choose i don't know)$/.test(words)) return { type: "unknown" };
	const mode = words.match(/^(?:switch to |use )?(teach|teaching|practice) mode$/);
	if (mode) return { type: "mode", mode: mode[1] === "practice" ? "practice" : "teach" };
	const rank = lowered.match(/^(choose|pick|select|unselect|deselect|remove) (?:the )?(.+?) (?:answers?|options?|choices?)$/);
	if (rank) {
		const indices = parseOrdinalList(rank[2]!);
		if (indices) return chooseAction(indices, /^(?:remove|unselect|deselect)$/.test(rank[1]!));
	}
	const choiceVerb = lowered.match(/^(choose|pick|select|unselect|deselect|remove)(?: (?:the )?(answers?|options?|choices?|letters?))?[:,]?\s+(.+)$/);
	if (choiceVerb) {
		const hasNoun = !!choiceVerb[2];
		const indices = parseChoiceList(choiceVerb[3]!, {
			prefixed: hasNoun,
			allowNumbers: true,
			allowNumberHomophones: hasNoun,
			allowSpaceList: hasNoun ? "any" : "letters-only",
		});
		if (indices) return chooseAction(indices, /^(?:remove|unselect|deselect)$/.test(choiceVerb[1]!));
	}
	if (choiceContext) {
		// A statement of the learner's choice selects only.
		const declaration = lowered.match(/^(?:so[, ]+)?(?:i (?:choose|pick|select|will go with)|i'll go with|i (?:think|believe) (?:the answer is|it is|it's)|it (?:has to be|is|looks like)|it's)[,:]?\s+(?:(?:the )?(?:answer|answered|option|choice|letter)[,:]?\s+)?(.+)$/);
		if (declaration) {
			const indices = parseChoiceList(declaration[1]!, { prefixed: /\b(?:choose|pick|select|answer|option|choice|letter)\b/.test(lowered), allowNumbers: false, allowNumberHomophones: false, allowSpaceList: "none" });
			if (indices) return chooseAction(indices, false);
		}
		const contextRank = lowered.match(/^(?:the )?(.+?) (?:answers?|options?|choices?)$/);
		if (contextRank) {
			const indices = parseOrdinalList(contextRank[1]!);
			if (indices) return chooseAction(indices, false);
		}
		const contextNamed = lowered.match(/^(?:(?:my |the )?(?:answers?|choices?|options?) (?:is|are)|(?:answers?|choices?|options?|letters?))[:,]?\s+(.+)$/);
		if (contextNamed) {
			const indices = parseChoiceList(contextNamed[1]!, { prefixed: true, allowNumbers: true, allowNumberHomophones: false, allowSpaceList: "letters-only" });
			if (indices) return chooseAction(indices, false);
		}
		const bare = parseChoiceList(lowered, { prefixed: false, allowNumbers: false, allowNumberHomophones: false, allowSpaceList: "none" });
		if (bare) return chooseAction(bare, false);
	}
	if (/^format (?:my |the )?(?:work|answer|equations|math)$/.test(words)) {
		return { type: "edit", text: "Format the mathematics in these lines as inline LaTeX. Keep my reasoning, units and order. Do not solve or complete any step." };
	}
	const edit = cleaned.match(/^(?:edit (?:my |the )?(?:work|answer|draft)|ask (?:the )?model|model edit)(?:[,:.\s-]+(.*))?$/i);
	if (edit) return { type: "edit", text: edit[1]?.trim() ?? "" };
	const line = cleaned.match(/^(replace|change|delete|remove) (?:the )?(?:line|step) ([\da-z -]{1,20}?)(?: (?:to|with) (.+))?$/i);
	if (line && (!!line[3] !== /^(?:delete|remove)$/i.test(line[1]!))) {
		const address = line[2]!.toLowerCase();
		const number = spokenInteger(address);
		if (address === "last" || number !== undefined)
			return { type: "line", index: number === undefined ? -1 : number === 0 ? -2 : number - 1, text: line[3] ?? "" };
	}
	if (/^(?:delete|remove) (?:the )?last (?:line|step)$/.test(words)) return { type: "line", index: -1, text: "" };
	// "Change in velocity is equal to ..." is a physical quantity.
	if (/^change in .+ (?:is|equals?)\b/.test(words)) return { type: "dictate", text: transcript.trim() };
	const correction = cleaned.match(/^(?:actually[,\s]+)?(?:replace|change|correct|set) (?:the )?(.{1,120}?) (with|to) (.+)$/i);
	if (correction) return { type: "replace", from: correction[1]!, to: correction[3]!, assignment: correction[2]!.toLowerCase() === "to" };
	return { type: "dictate", text: transcript.trim().replace(/^literal(?:ly)?[,:]?\s+/i, "") };
}

const choiceBoundary = /(?:[.!;,]\s+| and )(?=(?:so[, ]+)?(?:i (?:choose|select|pick|submit)|choose|pick|select|submit|send|it has to be|my answer is)\b)/gi;

/** Return the actual choice clauses for the number/value check. A rating
 * or a number in a preceding explanation must never count as an option.
 * A standalone review command may use a verb specific to that game. */
export function spokenChoiceClauses(text: string): string[] {
	const parts = text.split(choiceBoundary);
	const result: string[] = [];
	for (const part of parts) {
		let command = part.trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").replace(/[.,;:!。]+$/, "");
		const rated = confidenceAction(command, true, choice => { command = choice; });
		if (parts.length > 1) {
			const action = rated ?? basicAction(part, true);
			if (action.type !== "choose" && action.type !== "submitChoice") continue;
		}
		result.push(command);
	}
	return result;
}

/** Apple can deliver a sentence of reasoning, several "I choose C" attempts
 * and "submit answer C" in one final. Only combine matching declarations.
 * A send after free prose alone needs a repeat, never an inferred choice.
 * The preceding reasoning is literal notebook data, not another command. */
export function choiceFinal(text: string, whole: VoiceAction): { action: VoiceAction; reasoning?: string } {
	if (whole.type !== "dictate" || text.length > 4000 || /(?:\bliteral(?:ly)?\b|["“”?])/i.test(text)) return { action: whole };
	const boundaries = [...text.matchAll(choiceBoundary)];
	if (!boundaries.length || boundaries.length > 9) return { action: whole };
	const parts = text.split(choiceBoundary);
	const end = parts.pop()!;
	const last = parseVoiceAction(end, true);
	if (last.type !== "submitChoice" && last.type !== "choose" && last.type !== "retryChoice" && last.type !== "submit") return { action: whole };
	if (last.type === "submit" && last.confidence === undefined && !/^(?:(?:so[, ]+)?i |so[, ]+)?submit[.,: ]+(?:my |the )?answer[.!]?$/i.test(end)) return { action: whole };
	let chosen: number[] | undefined;
	let rating = "confidence" in last ? last.confidence : undefined;
	const same = (a: number[], b: number[]) => a.length === b.length && a.every(i => b.includes(i));
	while (parts.length) {
		if (!/^(?:so[, ]+)?(?:i (?:choose|select|pick)|choose|pick|select|it has to be|my answer is)\b/i.test(parts.at(-1)!)) break;
		const prev = parseVoiceAction(parts.at(-1)!, true);
		if (prev.type !== "choose" || prev.remove) break;
		if (prev.confidence !== undefined) {
			if (rating !== undefined && rating !== prev.confidence) return { action: { type: "retryConfidence" } };
			rating = prev.confidence;
		}
		const ids = prev.indices ?? [prev.index];
		if (chosen && !same(chosen, ids)) return { action: whole };
		chosen = ids;
		parts.pop();
	}
	const boundary = boundaries[parts.length - 1];
	const reasoning = boundary ? text.slice(0, boundary.index + (/^[.!]/.test(boundary[0]) ? 1 : 0)) : "";
	if (reasoning && (parseVoiceAction(reasoning, true).type !== "dictate" ||
		// A rehearsal can end in two perfectly matching commands.
		/\b(?:imagine|pretend|rehears\w*|practi[cs]ing|practice[- ](?:run|round|command)|as a test|just testing|(?:only |just )?a test|quoting|do not|not ready|not certain|not decided|not yet|read this|unsure|uncertain|undecided|wondering|won['’]t|can['’]t decide|haven['’]t decided|do not want to)\b/i.test(reasoning) ||
		/\b(?:submit|choose|select|send|maybe|instead|unless|never|don['’]t|not sure|say|said|quote|examples?|for instance|hypothetical(?:ly)?|suppose|instructions?|commands?|literal|if|whether)\b/i.test(reasoning) ||
		/\bor\b[^.!?]*[.!?]?$/i.test(reasoning))) return { action: whole };
	if (last.type === "submitChoice" && chosen && !same(chosen, last.indices)) return { action: { type: "retryChoice" }, reasoning };
	if (last.type === "choose" && chosen && !same(chosen, last.indices ?? [last.index])) return { action: whole };
	const confidence = rating === undefined ? {} : { confidence: rating };
	if (last.type === "submit") return chosen ? { action: { type: "submitChoice", indices: chosen, ...confidence }, reasoning } : { action: whole };
	if (last.type === "submitChoice" && !chosen) return { action: { type: "retryChoice" }, reasoning };
	return { action: { ...last, ...confidence }, reasoning };
}

// Commands are parsed independently of the draft. Resolve dictation's
// variable spelling against the definitions already on this page.
export function notebookVariable(name: string, variables: readonly { id: string }[]) {
	const symbol = voiceVariable(name.trim().replace(/^\\Delta\s+/, "delta "));
	if (!symbol || variables.some(v => v.id === symbol.id)) return symbol;
	if (/^(?:delta t|elapsed time|time|change in time)$/i.test(name.trim())) {
		const interval = variables.find(v => v.id === "Delta_t" || v.id === "t");
		if (interval) return voiceVariable(interval.id === "t" ? "time" : "delta t");
	}
	return symbol;
}

/** Only the FRQ editor calls this. The recognizer can join "part A" into
 * "parday" or hear "card C". Without punctuation, require a function immediately
 * after the heading. "Car day was fun" is still prose. */
export function freeResponsePart(text: string) {
	const jump = /^(?:go to|show|read)\s+/i.exec(text);
	let body = text.slice(jump?.[0].length ?? 0).replace(/^for /i, "");
	const alias = /^(?:(?:par|car)\s*day|card ([a-f]))\b/i.exec(body);
	if (alias) {
		const rest = body.slice(alias[0].length);
		const lhs = rest.split(/=|\bequals?\b|[.?!]$/i, 1)[0]!.trim();
		if (!rest || /^[.,:!?]/.test(rest) || isSpokenFunction(lhs)) body = "part " + (alias[1] ?? "A") + rest;
	}
	const part = /^part ([a-f]|[1-6]|bee|see|dee|alpha|bravo|charlie|delta|echo|foxtrot|one|two|three|four|five|six)(?:[.,:!?]\s*|\s+|$)(.*)$/i.exec(body);
	if (!part || (jump && part[2])) return;
	const token = part[1]!.toLowerCase();
	const n = ordinal.indexOf(token);
	const letter = BARE_LETTER_HOMOPHONES[token] ?? PREFIXED_LETTER_HOMOPHONES[token];
	const label = n >= 0 ? String(n + 1) : letter !== undefined ? String.fromCharCode(65 + letter) : token.toUpperCase();
	return { heading: "Part " + label, rest: part[2]!, jump: !!jump };
}

/** Replace the most recent match, preserving the spoken unit on numeric edits. */
export function correctVoiceLines(lines: readonly string[], change: Extract<VoiceAction, { type: "line" | "replace" }>): string[] | undefined {
	const copy = [...lines];
	if (change.type === "line") {
		const index = change.index === -1 ? copy.length - 1 : change.index;
		if (index < 0 || index >= copy.length) return;
		if (change.text) copy[index] = change.text;
		else copy.splice(index, 1);
		return copy;
	}
	const needle = change.from.trim().replace(/[.*+?^{}$()|[\]\\]/g, "\\$&");
	const search = new RegExp("(?<![\\p{L}\\p{N}_])" + needle + "(?![\\p{L}\\p{N}_])", "giu");
	const variables = change.assignment ? formatVoiceWork(lines, { joinAcrossLines: false }).variables : [];
	const target = change.assignment && notebookVariable(change.from, variables);
	const definition = target && variables.find(entry => entry.id === target.id);
	for (let i = copy.length - 1; i >= 0; i--) {
		const line = copy[i]!;
		if (definition && definition.line !== i) continue;
		if (change.assignment) {
			const revised = reviseMotion(line, change.from, change.to);
			if (revised) { copy[i] = revised; return copy; }
		}
		// Resolve “distance one”, “distance of 1” and “d1” to the same
		// definition. A later use in an expression is not a definition.
		const lhs = target && line.match(/^\s*\$?(.{1,120}?)(?=\s*(?:=|\b(?:is|equals?|equal to)\b))/i);
		const hit = lhs && notebookVariable(lhs[1]!.replace(/^(?:and|then|so)[, ]+/i, ""), variables)?.id === target.id ? lhs : [...line.matchAll(search)].at(-1);
		if (!hit) continue;
		const end = (hit.index ?? 0) + hit[0].length;
		const right = line.slice(end);
		const assign = change.assignment && right.match(/^(\s*(?:=|(?:is )?equal to|equals?|is|of|to)\s*)((?:[-+]|negative |minus )?(?:\d+(?:\.\d+)?|[a-z]+))(.*)$/i);
		if (assign) {
			const scalar = spokenScalar(change.to);
			const tail = assign[3]!;
			const rest = tail.match(/(?:[,;]|\.(?=\s|$)|\s+(?:and|so|because|since|which)\b).*$/i)?.[0] ?? "";
			const suffix = scalar === undefined ? undefined : originalUnit(assign[2]! + tail.slice(0, tail.length - rest.length));
			if (definition && lhs && hit === lhs && /^(?:[.!?]+)?$/.test(rest)) {
				// Replace the whole right hand side (including “the previous
				// result” or “5 times 32”), never just its first factor.
				const unit = /\\,.*$/.exec(definition.value)?.[0];
				if (suffix && !line.startsWith("$")) {
					copy[i] = line.slice(0, end) + assign[1] + change.to + suffix + rest;
				} else if (scalar !== undefined && unit) {
					copy[i] = "$" + definition.label + " = " + scalar + unit + "$";
				} else {
					copy[i] = lhs[1]! + " equals " + change.to + rest;
				}
			} else {
				// "Change velocity at one to 3" replaces the substitution,
				// including "squared minus four", but keeps a simple unit.
				copy[i] = line.slice(0, end) + assign[1] + change.to + (suffix ?? "") + rest;
			}
		} else {
			if (target || (change.assignment && /^[a-z ]+$/i.test(change.from) && !ordinal.includes(change.from.toLowerCase()))) continue;
			copy[i] = line.slice(0, hit.index) + change.to + right;
		}
		return copy;
	}
}
