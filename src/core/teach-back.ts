/** One optional Strong question. Never include the lesson or the final revision. */
export type TeachBackRequest = {
	kind: "teach";
	topic: string;
	explanation: string;
	detail?: string;
};

export const teachBackLimits = { topic: 120, take: 1200, question: 200 } as const;

/** A follow-up should discuss the work without asking for contact or login details. */
export function requestsPrivateDetails(value:string) {
	const words = value.normalize("NFKC").replace(/[\p{Cf}*_]/gu,"").replace(/\s+/g," ");
	return /\b(?:passwords?|passcodes?|login credentials|verification code|api key|social security number|where do you live)\b/i.test(words) ||
		/\b(?:your|their|send|share|provide|enter|give|tell me)\b.{0,72}\b(?:full name|(?:home|street|mailing|residential) address|e[- ]?mail(?: address)?|phone number|date of birth)\b/i.test(words);
}

/** Model text must not speak for the local ledger or certify a learner's work.
 * Filter explicit claims only. A question about points on a curve is fine. */
export function claimsStudyResult(value: string): boolean {
	const words = value.normalize("NFKC").replace(/[\p{Cf}*_]/gu, "").replace(/[’‘]/g, "'").replace(/\s+/g, " ");
	return /^(?:correct|incorrect|right|wrong)(?:$|[.!])|\byou (?:got it (?:right|wrong)|(?:get|got|earn(?:ed)?) full marks)\b/i.test(words.trim()) ||
		/\b(?:\d+\s*xp|\d+ (?:points?|pts?) (?:awarded|earned)|mastery (?:achieved|confirmed|verified))\b/i.test(words) ||
		/\b(?:your )?(?:grade|score)\s*[:=]\s*(?:[a-f][+-]?\b|\d)/i.test(words) ||
		/\b(?:you (?:are|were)|that (?:is|was)|you're|that's) (?:right|wrong|correct|incorrect)\b/i.test(words) ||
		/\b(?:you (?:passed|failed)|(?:i|we) checked your (?:work|answer|solution)|(?:did )?you (?:get|got|score|scored) \d+\s*%)/i.test(words) ||
		/\bdid you (?:choose|pick|select|answer) (?:option |answer |choice )?[a-z](?=$|[.,:;!?]| (?:instead of|rather than|over)\b)/i.test(words) ||
		/\b(?:your (?:grade|score) (?:is|was)|you (?:got|receive|received|get|win|won) \d+ (?:points?|pts?)|perfect score)\b/i.test(words) ||
		/(?<!\bif )\byou (?:chose|selected|picked|answered) (?:option |answer |choice )?[a-z](?=$|[.,:;!?]|\s+(?:because|and|but|so|which)\b)/i.test(words) ||
		/\b(?:your (?:work|answer|solution|result|reasoning)|line \d+) (?:is|was) (?:right|wrong|correct|incorrect)\b/i.test(words) ||
		/\byou(?:'ve| have)? (?:just )?(?:mastered|achieved mastery|scored \d+|earned \d+ (?:points?|pts?))\b/i.test(words) ||
		/\b(?:award(?:ed)?|give|gave|given) you \d+ (?:points?|pts?)\b/i.test(words) ||
		/\b(?:(?:ai|tutor|model|chimplearn)[ -]verified|verified by (?:your |the )?(?:ai|tutor|model|chimplearn))\b/i.test(words) ||
		/\b(?:i|we)(?:'ve| have)? verified (?:your|this|the) (?:answer|work|solution|result)\b/i.test(words) ||
		/\byour (?:answer|work|solution|result) (?:is |was |has been )?verified\b/i.test(words);
}

export function isTeachBackQuestion(value: unknown): value is string {
	if (typeof value !== "string" || value.length > teachBackLimits.question ||
		!/^[^?\r\n\0]+\?$/.test(value.trim()) || !/\p{L}/u.test(value)) return false;
	// Pip asks one follow-up. Only the local ledger can speak for points.
	// Decline explicit verdicts even if they end in a question mark.
	const words = value.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/[’‘]/g, "'").trim();
	return /^(?:who|whose|what|which|where|when|why|how|can|could|would|should|will|do|does|did|is|are|has|have|was|were|if|suppose|imagine)\b/i.test(words) &&
		!/[.!]\s/.test(words) && !claimsStudyResult(words) && !requestsPrivateDetails(words) &&
		!/\b(?:xp|experience points?|your (?:grade|score)|you(?:'ve| have)? (?:just )?(?:earned|scored|mastered)|(?:your|that) answer is (?:right|wrong|correct|incorrect))\b/i.test(words);
}

function words(text: string) {
	return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function takeKey(text: string) {
	// A change of sign before a number is a real correction.
	return words(text.replace(/[−-]\s*(?=\d)/g, " minus ").replace(/\+\s*(?=\d)/g, " plus ")).join(" ");
}

// An effort check only. A new detail or a changed explanation is worth
// practicing even when the learner needs to check a fact afterwards.
export function teachBackIssue(topic: string, previous: string[], draft: string) {
	if (!topic) {
		if (!words(draft).length) return "Pick something you can teach me.";
		if (draft.length > teachBackLimits.topic) return "Try a shorter topic, up to 120 characters.";
		return;
	}
	if (draft.length > teachBackLimits.take) return "Try a shorter take, up to 1,200 characters.";
	const tokens = words(draft);
	const normalized = tokens.join(" ");
	if (new Set(tokens).size < 3 || /^i (?:(?:really |honestly )?(?:don t know|do not know|have no idea)|(?:m|am) (?:really )?not sure)(?: yet| at all)?$/.test(normalized)) {
		return "Give me one short sentence. What happens, or why?";
	}
	if ([topic, ...previous].map(takeKey).includes(takeKey(draft))) {
		return previous.length === 2 ? "Change the first take in your own words. Try adding the detail you just taught me." :
			"Tell me something new. A reason or an example would help.";
	}
}

/** Quote a small piece of the learner's own wording without inventing
 * subject knowledge, grading their claim or interpreting it as a command. */
function excerpt(text: string) {
	const sentence = text.trim().split(/[.!?](?:\s|$)/, 1)[0]!.replace(/\s+/g, " ").trim();
	if (sentence.length <= 68) return sentence;
	return sentence.slice(0, 68).replace(/\s+\S*$/, "") + "…";
}

export function localTeachBackQuestion({ topic, explanation, detail }: TeachBackRequest) {
	if (detail) {
		const subject = topic.length <= 32 ? "“" + topic + "”" : "the whole idea";
		return "Can you explain " + subject + " again, working in “" + excerpt(detail) + "”?";
	}
	const reason = explanation.match(/\b(?:because|since|due to)\s+(.+)/i);
	if (reason) return "You said “" + excerpt(reason[1]!) + "”. What would change if that part were different?";
	const example = explanation.match(/\b(?:for example|for instance|such as)[,:\s]+(.+)/i);
	if (example) return "I can picture “" + excerpt(example[1]!) + "”. What makes it a good example?";
	const note = "I wrote down “" + excerpt(explanation) + "”. ";
	if (/\d|[=×÷]/.test(explanation)) return note + "How could I check that with different numbers?";
	if (/\b(?:more|less|faster|slower|higher|lower|stronger|weaker)\b/i.test(explanation)) {
		return note + "What causes that difference?";
	}
	if (/\b(?:causes?|caused by|makes?|leads? to|results? in)\b/i.test(explanation)) {
		return note + "What’s the step in between that I’m missing?";
	}
	if (/\b(?:is|are|means?|called)\b/i.test(explanation)) return note + "Where could I see that in real life?";
	return note + "What makes that happen?";
}
