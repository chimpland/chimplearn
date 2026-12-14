// Only finalized dictation goes through this pass. Never rewrite typed work,
// model output, quoted text, or a literal instruction. Keep the separators
// so a decimal, a sign or a sentence boundary cannot disappear with a word.
interface Word {
	before: string;
	text: string;
	key: string;
}

const verbatim = /\bliteral(?:ly)?\b|["“”$\x60\\]/i;
const pause = /^(?:[\s,…]+|\.{3}\s*)$/;
const filler = /^(?:uh+|um+|uh+m+|erm+)$/i;
const number = /^(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|point)$/;

// A repeated operand, unary operator or bracket can change the result.
// In “velocity times velocity times two” the repeated phrase is real math.
const keep = /^(?:negative|positive|minus|not|no|never|had|that|very|really|more|less|squared|cubed|sin|sine|cos|cosine|tan|tangent|log|ln|sqrt|percent)$/;
const operation = /^(?:times|plus|divided|over|per|power|squared|cubed|brackets?|parenthes[ie]s|paren|quantity)$/;

function restart(words: Word[], size: number) {
	const start = words.length - 2 * size;
	for (let i = start; i < start + size; i++) {
		const word = words[i]!;
		const repeat = words[i + size]!;
		if (word.key !== repeat.key || !pause.test(repeat.before) || (i > start && !pause.test(word.before))) return false;
		if (!/^[a-z]+(?:['’][a-z]+)?$/.test(word.key) || number.test(word.key) || keep.test(word.key)) return false;
		if (word.key.length === 1 && (word.key !== "i" || (size === 1 && start > 0 && !repeat.before.includes(",")))) return false;
		if (size > 1 && operation.test(word.key)) return false;
		if (size > 1 && word.key === "root" && !words[start + size]!.before.includes(",")) return false;
	}
	return true;
}

// Only repair dictation in a component or measurement context. Keep
// ordinary prose and numeric subscripts outside these patterns intact.
function spokenComponents(input: string): string {
	let text = input
		// Apple sometimes joins a possessive letter into a word at the
		// start of a measurement. Require a quantity and either a
		// measurement with units or explicit numerical multiplication.
		.replace(/^(ace|these|bees) (?=(?:(?:initial|final) )?(?:[xyz] )?(?:mass|velocity|momentum) (?:equals?|is|=) [-−+]?\d[\d.]*\s*(?:(?:kilograms?|kg|meters?|m\/s)\b|(?:times|[×*])\s*[-−+]?\d))/i,
			(_, name: string) => name.toLowerCase() === "ace" ? "A's " : "B's ")
		.replace(/^massive ([a-d])(?= (?:equals?|=) [-−+]?\d)/i, "Mass of $1")
		.replace(/\b([mvp]),? (?:cell|salv|sub),? (?=[a-d][xyz]?\b(?:[.,]| (?:times|plus|initial|final|equals?|is|[xyzif])\b|$))/gi, "$1 sub ")
		.replace(/\b(?:the subscript|these are) ([a-d][xyz])(?= (?:initial |final )?(?:equals?|is|=) .{0,70}\b(?:meters? per (?:second|2nd)|m\/s)\b)/gi, "v sub $1")
		// "V subscript" can start a calculation with "the subscript".
		// Require both object and axis, a time label and a numeric product.
		.replace(/^the subscript ([a-d][xyz])(?= (?:initial|final) (?:equals?|=) [-−+]?\d[\d.]*\s*(?:times|[×*])\s*[-−+]?\d)/i, "v sub $1")
		.replace(/\bPC of ([a-d]) (?=(?:initial|final) (?:equals?|is|=) .{0,70}\b(?:kilogram|kg))/gi, "p sub $1 ");
	if (/\b(?:velocity|momentum)\b/i.test(text)) {
		text = text
			.replace(/\bpug ?(?:bee|b)\b/gi, "puck B")
			.replace(/\b(?:pug|puck) ([a-d])\b/gi, "puck $1")
			.replace(/\btime['’]s (?=(?:the )?(?:initial|final) [xyz] velocity\b)/gi, "times ")
			.replace(/\bmassive (?=(?:(?:puck|object) )?[a-d8] times\b)/gi, "mass of ");
	}
	// Apple can join "A times" into "8 times". Only resolve it when
	// that same product explicitly names A's velocity.
	return text.replace(/\b(m sub(?:script)?|mass(?: of)?(?: (?:object|puck))?) 8(?= times (?:the )?(?:v sub(?:script)? a[xyz]\b|a['’]s (?:initial |final )?[xyz] velocity\b|(?:initial |final )?[xyz] velocity of (?:puck |object )?a\b))/gi, "$1 A");
}

export function cleanSpokenFinal(raw: string): string {
	let text = raw.trim();
	if (!text || text.length > 4000 || verbatim.test(text)) return text;
	text = spokenComponents(text);
	// Apple can transcribe “the, the initial velocity” with a leading “duh”.
	text = text.replace(/^duh,\s+(?=the (?:initial velocity|final velocity|acceleration|mass|time) (?:is|equals)\b)/i, "");
	// "V of t" sometimes becomes the acronym VFT. Require a formula in t
	// on the right before expanding it. Never apply this to typed input.
	text = text.replace(/^VFT(?=\s*(?:=|equals?\b)[^.!?]*\b[Tt]\s*(?:squared\b|cubed\b|times\b|plus\b|minus\b|[-+*/^]))/, "v of t");
	// The recognizer capitalizes the first letter, even for v(t) or f(x).
	// Keep "F of one" as a numbered force unless the speaker says "at".
	text = text.replace(/^(?:[VA](?= (?:at|of) )|[FG](?= (?:of [xX]\b|at )))/, letter => letter.toLowerCase());
	// "Velocity at t equals three seconds" sometimes arrives with "of".
	// A time measurement identifies the input, never the output speed.
	text = text.replace(/^(velocity|acceleration|position|speed) of t (?=equals? (?:\d+(?:\.\d+)?|[a-z]+) seconds?[.!?]?$)/i, "$1 at t ");
	text = text.replace(/^(velocity|acceleration|position|speed) is a function of (time|t) (?=(?:equals?|is)\b)/i, "$1 as a function of $2 ")
		// In a spoken definition, "t as t" can arrive as a single acronym.
		.replace(/^(define (?:the function )?(?:[vax]|velocity|acceleration|position) of )TST (?=(?:squared|cubed|times|plus|minus)\b)/i, "$1t as t ")
		.replace(/\b(at(?: t equals)?|when t equals) 12nd\b/gi, "$1 1 second");
	// A spoken letter can be fused with "at". Require an explicit query.
	text = text.replace(/^(evaluate|find) via t (?=equals?\b)/i, "$1 v at t ")
		.replace(/^(evaluate|find) ffx (?=equals?\b)/i, "$1 f at x ");
	const choice = /\b(?:submit|send|choose|pick|select|answer)\b/i.test(text);
	if (choice && text.endsWith("?")) return text;
	const words: Word[] = [];
	let end = 0;
	for (const match of text.matchAll(/[\p{L}\p{N}_]+(?:['’][\p{L}]+)*/gu)) {
		words.push({ before: text.slice(end, match.index), text: match[0], key: match[0].toLowerCase() });
		end = match.index + match[0].length;
	}
	const tail = text.slice(end);
	// Handle interrupted syllables such as “s-s-square” and “vel- velocity”.
	// Keep genuine hyphenated words and symbolic subtraction intact.
	for (let i = words.length - 1; i > 0; i--) {
		const word = words[i]!;
		const prev = words[i - 1]!;
		if (!/^[-‐‑—]\s*$/.test(word.before) || !/^[a-z]{1,6}$/.test(prev.key) ||
			word.key.length < Math.max(3, prev.key.length + 1) || !word.key.startsWith(prev.key)) continue;
		words[i - 1] = { ...word, before: prev.before };
		words.splice(i, 1);
	}

	const out: Word[] = [];
	for (let i = 0; i < words.length; i++) {
		const word = words[i]!;
		const next = words[i + 1];
		const prev = out.at(-1);
		const hesitation = filler.test(word.text) || (word.text === "ah" && next?.before.includes(","));
		if (hesitation && (!word.before || pause.test(word.before))) {
			if (!prev && !next && /^[.!?,]*$/.test(tail)) return "";
			// A trailing "uh" must not turn an unfinished choice into a
			// submission of a previously selected answer. Keep units like 5 um.
			const unit = word.key === "um" && /\d$/.test(prev?.text ?? "") && !word.before.includes(",") && !next?.before.includes(",");
			// A hesitation between two different choices isn't a request
			// for a multi-select answer. Leave it to the existing parser.
			const ambiguous = choice && prev && prev.key !== next?.key &&
				!/^(?:submit|send|choose|pick|select|answers?|options?|choices?|letter|is|the|my)$/i.test(prev.key);
			if (!unit && !ambiguous && next && pause.test(next.before)) {
				next.before = prev ? " " : "";
				continue;
			}
			if (!next && !unit && !choice && /^[.!?,]*$/.test(tail)) continue;
		}
		out.push(word);
		for (let size = Math.min(6, Math.floor(out.length / 2)); size > 0; size--) {
			if (restart(out, size)) {
				out.length -= size;
				break;
			}
		}
	}
	return out.map(w => w.before + w.text).join("") + tail;
}

// Only the short, standalone left side of a spoken function. This keeps
// "velocity at the start" and ordinary sentences out of speech repairs.
export function isSpokenFunction(text: string): boolean {
	const arg = /^(?:velocity|acceleration|speed|position|[fvaxg]) (?:at|of) (-?\d+(?:\.\d+)?|[a-z]+)(?: seconds?)?$/i.exec(text)?.[1]?.toLowerCase();
	return !!arg && (arg === "t" || arg === "x" || /^-?\d/.test(arg) || number.test(arg));
}

/** A bare trig argument is normally radians. Carry a degree sign over only
 * from that exact number in the visible problem, never the answer key. */
export function spokenAngles(text: string, question?: string): string {
	if (!question || !/\b(?:sin|sine|cos|cosine|tan|tangent)\b/i.test(text) || verbatim.test(text)) return text;
	const degrees = new Set<number>();
	for (const angle of question.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:°|\^?\s*\{?\s*\\circ\b|degrees?\b)/gi)) {
		degrees.add(Number(angle[1]));
	}
	if (!degrees.size || /\b(?:rad|radians?)\b/i.test(question)) return text;
	return text.replace(/\b((?:sin|sine|cos|cosine|tan|tangent)(?: of)?\s*\(?\s*)(\d+(?:\.\d+)?)(?!\w|\.\d|\s*(?:°|(?:deg(?:rees?)?|rad(?:ians?)?)\b))/gi,
		(all, head: string, value: string) => degrees.has(Number(value)) ? head + value + " degrees" : all);
}

/** The Mac may finalize a fragment during a long pause. Join a repeated
 * mathematical fragment or the two sides of a dictated function equation.
 * This runs after command routing, so joined lines can never issue a command. */
export function joinMathRestart(prior: string, next: string): string | undefined {
	if (prior.length + next.length > 2000 || verbatim.test(prior) || verbatim.test(next)) return;
	const fragment = prior.trim().replace(/[.,…]+$/, "");
	if (/^(?:equals?\b|is equal to\b|=)\s+\S/i.test(next) && isSpokenFunction(fragment)) {
		return fragment + " " + next;
	}
	const suffix = fragment.match(/\b(?:equals|times|plus|divided by|all over|square root of|open (?:bracket|parenthesis)|(?:(?:initial|final) )?(?:velocity|distance|speed|time|mass|force|acceleration) is)$/i)?.[0];
	if (!suffix) return;
	// Only the operator overlaps. "Five times. Five times five." has
	// three factors, unlike "Five times. Times five."
	if (next.toLowerCase().startsWith(suffix.toLowerCase() + " ")) return fragment + next.slice(suffix.length);
}

/** Apple often ends a sentence mid-clause during a thinking pause. Only
 * remove the artificial period at a grammatical continuation, never at a
 * question, an explicit line boundary, a quotation or a math command. */
export function joinThought(prior: string, next: string): string | undefined {
	if (prior.length + next.length > 1500 || verbatim.test(prior + " " + next)
		|| /[?!:]\s*$/.test(prior) || !/^[a-z\d]/i.test(next)
		|| /^(?:part [a-f]|calculate|find|evaluate|submit|send|let|new|show)\b/i.test(next)) return;
	const left = prior.replace(/[.…]+\s*$/, "").trimEnd();
	const fragment = /\b(?:because|since|so|which|that|and|but|is the|is a|to be|to|in|of|for|the|if|then|when|with|at the|as a|would be|should be)$/i.test(left);
	if (!fragment && !(/^(?:because|which|and therefore|so that|but|since|meaning)\b/i.test(next) && /\s/.test(left))) return;
	if (/\b(?:times|squared|equals?|divided|minus|plus|cosine|sine|root)\b|[=+*/^×÷]/i.test(left)) return;
	const rest = next.replace(/^[A-Z](?=[a-z])/, letter => letter.toLowerCase());
	return left + " " + rest;
}
