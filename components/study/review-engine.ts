export type ReviewCard = {
	id: string;
	/** Unverified model quest, distinct from the hand-authored offline deck. */
	modelGenerated?: boolean;
	lesson: string;
	topicId?: string;
	topic?: string;
	question: string;
	options: string[];
	correct: number[];
	selected: number[];
	explanation: string;
	confidence?: number;
	correctBefore: boolean;
	attemptedAt: number;
};

export type ReviewRecord = {
	due: number;
	interval: number;
	attempts: number;
	streak: number;
	last: number;
};

export type CardOrigin =
	| "new"
	| "high-confidence-miss"
	| "past-miss"
	| "lapsed"
	| "due-review"
	| "past-correct";

export type GradeOutcome = "correct" | "incorrect" | "revealed";

export type GradeEvaluation = {
	outcome: GradeOutcome;
	isCorrect: boolean;
	isRecovery: boolean;
	record: ReviewRecord;
	points: number;
	basePoints: number;
	bonusPoints: number;
	bonusReason: string | null;
	missedCorrect: number[];
	wrongSelected: number[];
	matchedCorrect: number[];
	feedbackTitle: string;
	feedbackDetail: string;
	shouldRetry: boolean;
};

export type HintResult = {
	eliminatedIndex: number | null;
	message: string;
	exhausted: boolean;
};

export type ReviewCommandAction =
	| { type: "answer"; indices: number[]; autoSubmit: boolean }
	| { type: "toggle"; indices: number[]; remove: boolean }
	| { type: "clear" }
	| { type: "submit" }
	| { type: "next" }
	| { type: "skip" }
	| { type: "hint" }
	| { type: "reveal" }
	| { type: "newRound" }
	| { type: "invalidOption"; raw: string; maxLetter: string }
	| { type: "unrecognized"; raw: string };

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export const DEFAULT_ROUND_SIZE = 5;
export const MAX_RETRIES_PER_CARD = 2;
export const HIGH_CONFIDENCE_THRESHOLD = 0.6;
const RETRY_SPACING = 2;
const MAX_INTERVAL_MS = 90 * DAY_MS;
const REPEATED_RECALL_MS = 3 * DAY_MS;

export function optionLetter(index: number): string {
	return index >= 0 && index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

export function formatOptionLetters(indices: readonly number[]): string {
	const sorted = normalizeOptionIndices(indices);
	if (sorted.length === 0) return "";
	const letters = sorted.map(optionLetter);
	if (letters.length === 1) return letters[0]!;
	if (letters.length === 2) return `${letters[0]} and ${letters[1]}`;
	return `${letters.slice(0, -1).join(", ")}, and ${letters[letters.length - 1]}`;
}

export function normalizeOptionIndices(indices: readonly number[], optionCount?: number): number[] {
	const seen = new Set<number>();
	for (const idx of indices) {
		if (!Number.isInteger(idx) || idx < 0) continue;
		if (optionCount !== undefined && idx >= optionCount) continue;
		seen.add(idx);
	}
	return [...seen].sort((a, b) => a - b);
}

export function isValidReviewCard(card: ReviewCard): boolean {
	if (!card || !Array.isArray(card.options) || card.options.length === 0) return false;
	const validCorrect = normalizeOptionIndices(card.correct, card.options.length);
	return validCorrect.length > 0;
}

/** Newly generated cards have attemptedAt === 0 (or <= 0) and carry no prior lesson performance. */
export function isNewlyGeneratedCard(card: ReviewCard): boolean {
	return !Number.isFinite(card.attemptedAt) || card.attemptedAt <= 0;
}

/** Whether a card has prior lesson attempt performance safe to display (never true for attemptedAt === 0). */
export function hasPastPerformance(card: ReviewCard): boolean {
	return !isNewlyGeneratedCard(card);
}

// The ledger keeps a schedule, not a transcript of attempts. Only a clean
// repeat reaches this interval. A hint can retain a streak, but caps at 2d.
export function hasConfirmedRecall(card: ReviewCard, record: ReviewRecord, now: number) {
	// Early practice updates last, but leaves the scheduled interval intact.
	const scheduledAt = record.due - record.interval;
	return record.streak >= 2 && record.interval >= REPEATED_RECALL_MS &&
		scheduledAt >= card.attemptedAt + DAY_MS && scheduledAt <= record.last &&
		record.last <= now && record.due > now;
}

export function isHighConfidencePastMiss(card: ReviewCard): boolean {
	if (!hasPastPerformance(card) || card.correctBefore) return false;
	return typeof card.confidence === "number" && Number.isFinite(card.confidence) && card.confidence >= HIGH_CONFIDENCE_THRESHOLD;
}

export function clampConfidence(confidence: number | undefined): number | undefined {
	if (typeof confidence !== "number" || !Number.isFinite(confidence)) return undefined;
	return Math.max(0, Math.min(1, confidence));
}

export function classifyCardOrigin(card: ReviewCard, record?: ReviewRecord): CardOrigin {
	if (isNewlyGeneratedCard(card)) {
		if (record && record.attempts > 0) {
			return record.streak === 0 ? "lapsed" : "due-review";
		}
		return "new";
	}
	if (record && record.attempts > 0) {
		return record.streak === 0 ? "lapsed" : "due-review";
	}
	if (!card.correctBefore) {
		return isHighConfidencePastMiss(card) ? "high-confidence-miss" : "past-miss";
	}
	return "past-correct";
}

function isCardDue(card: ReviewCard, record: ReviewRecord | undefined, now: number): boolean {
	if (!isValidReviewCard(card)) return false;
	// Newly generated cards without a review record are always ready for initial attempts.
	if (!record) return true;
	if (record.attempts <= 0 && record.due <= 0) return true;
	return record.due <= now;
}

type PriorityKey = {
	tier: number;
	primary: number;
	secondary: number;
	tertiary: number;
	originalIndex: number;
};

function priorityForDueCard(
	card: ReviewCard,
	record: ReviewRecord | undefined,
	now: number,
	originalIndex: number,
): PriorityKey {
	const origin = classifyCardOrigin(card, record);
	const conf = clampConfidence(card.confidence);

	// Tier 0: High-confidence past misses (strongest hypercorrection priority).
	if (origin === "high-confidence-miss") {
		return {
			tier: 0,
			// Higher confidence first (negated for ascending sort)
			primary: -(conf ?? HIGH_CONFIDENCE_THRESHOLD),
			// Older attempt first
			secondary: card.attemptedAt,
			tertiary: 0,
			originalIndex,
		};
	}

	// Tier 1: Other unreviewed past misses & lapsed review cards (streak === 0).
	if (origin === "past-miss" || origin === "lapsed") {
		const isLapsed = origin === "lapsed";
		// If a past miss has confidence info, prioritize higher confidence;
		// lapsed review cards use overdue urgency while respecting high prior confidence.
		const overdueMs = record ? Math.max(0, now - record.due) : 0;
		const confWeight = !isNewlyGeneratedCard(card) && !card.correctBefore ? (conf ?? -0.1) : -0.1;
		return {
			tier: 1,
			primary: -confWeight,
			secondary: isLapsed ? -overdueMs : card.attemptedAt,
			tertiary: isLapsed ? (record?.last ?? 0) : 0,
			originalIndex,
		};
	}

	// Tier 2: Newly generated cards (attemptedAt === 0) awaiting initial attempt.
	if (origin === "new") {
		return {
			tier: 2,
			primary: 0,
			secondary: 0,
			tertiary: 0,
			originalIndex,
		};
	}

	// Tier 3: Scheduled spaced-review cards that are now due (streak > 0).
	if (origin === "due-review" && record) {
		const overdueRatio = (now - record.due) / Math.max(record.interval, MINUTE_MS);
		return {
			tier: 3,
			primary: -overdueRatio,
			secondary: record.streak,
			tertiary: record.last,
			originalIndex,
		};
	}

	// Tier 4: Unreviewed past-correct cards — lowest confidence first, then oldest attempt.
	return {
		tier: 4,
		primary: conf ?? 1,
		secondary: card.attemptedAt,
		tertiary: 0,
		originalIndex,
	};
}

function comparePriority(a: PriorityKey, b: PriorityKey): number {
	if (a.tier !== b.tier) return a.tier - b.tier;
	if (a.primary !== b.primary) return a.primary - b.primary;
	if (a.secondary !== b.secondary) return a.secondary - b.secondary;
	if (a.tertiary !== b.tertiary) return a.tertiary - b.tertiary;
	return a.originalIndex - b.originalIndex;
}

/**
 * Pure selector returning cards currently due for review, prioritized with
 * high-confidence past misses first, followed by other misses/lapses, newly
 * generated cards (attemptedAt === 0), overdue scheduled cards, and finally
 * unreviewed past-correct cards (least confident first).
 */
export function dueCards(
	cards: ReviewCard[],
	records: Record<string, ReviewRecord>,
	now: number,
): ReviewCard[] {
	const ranked: Array<{ card: ReviewCard; key: PriorityKey }> = [];
	for (let i = 0; i < cards.length; i++) {
		const card = cards[i]!;
		const record = records[card.id];
		if (!isCardDue(card, record, now)) continue;
		ranked.push({
			card,
			key: priorityForDueCard(card, record, now, i),
		});
	}
	ranked.sort((a, b) => comparePriority(a.key, b.key));
	return ranked.map((entry) => entry.card);
}

/**
 * Pick cards for an optional early/bonus round when no cards are currently due.
 * Orders by soonest due timestamp first, then lowest streak.
 */
export function earlyPracticeCards(
	cards: ReviewCard[],
	records: Record<string, ReviewRecord>,
	limit = DEFAULT_ROUND_SIZE,
): ReviewCard[] {
	return cards
		.filter(isValidReviewCard)
		.map((card, index) => ({ card, record: records[card.id], index }))
		.sort((a, b) => {
			const dueA = a.record?.due ?? 0;
			const dueB = b.record?.due ?? 0;
			if (dueA !== dueB) return dueA - dueB;
			const streakA = a.record?.streak ?? 0;
			const streakB = b.record?.streak ?? 0;
			if (streakA !== streakB) return streakA - streakB;
			return a.index - b.index;
		})
		.slice(0, Math.max(1, limit))
		.map((entry) => entry.card);
}

/**
 * Earliest future due timestamp across cards that are not currently due.
 */
export function nextDueTimestamp(
	cards: ReviewCard[],
	records: Record<string, ReviewRecord>,
	now: number,
): number | null {
	let earliest: number | null = null;
	for (const card of cards) {
		if (!isValidReviewCard(card)) continue;
		const rec = records[card.id];
		if (rec && rec.due > now) {
			if (earliest === null || rec.due < earliest) {
				earliest = rec.due;
			}
		}
	}
	return earliest;
}

export function formatDurationCompact(ms: number): string {
	const safe = Math.max(0, ms);
	if (safe < MINUTE_MS) return "<1m";
	if (safe < HOUR_MS) return `${Math.round(safe / MINUTE_MS)}m`;
	if (safe < DAY_MS) {
		const hours = Math.round(safe / HOUR_MS);
		return hours >= 24 ? "1d" : `${hours}h`;
	}
	const days = Math.round(safe / DAY_MS);
	return `${days}d`;
}

export function isExactChoiceMatch(selected: readonly number[], correct: readonly number[], optionCount: number): boolean {
	const a = normalizeOptionIndices(selected, optionCount);
	const b = normalizeOptionIndices(correct, optionCount);
	if (a.length !== b.length || b.length === 0) return false;
	return a.every((val, i) => val === b[i]);
}

export function gradeReviewAttempt(params: {
	card: ReviewCard;
	previousRecord?: ReviewRecord;
	selected: readonly number[];
	now: number;
	revealed?: boolean;
	usedHint?: boolean;
	isRetry?: boolean;
	/** Includes every retry in a round begun before any card was due. */
	earlyRound?: boolean;
	retriesUsed?: number;
	roundStreakBefore?: number;
}): GradeEvaluation {
	const {
		card,
		previousRecord,
		now,
		revealed = false,
		usedHint = false,
		isRetry: queuedRetry = false,
		retriesUsed = 0,
		roundStreakBefore = 0,
	} = params;

	const optionCount = card.options.length;
	const correctNorm = normalizeOptionIndices(card.correct, optionCount);
	const selectedNorm = revealed ? [] : normalizeOptionIndices(params.selected, optionCount);

	const correctSet = new Set(correctNorm);
	const selectedSet = new Set(selectedNorm);

	const matchedCorrect = selectedNorm.filter((idx) => correctSet.has(idx));
	const wrongSelected = selectedNorm.filter((idx) => !correctSet.has(idx));
	const missedCorrect = correctNorm.filter((idx) => !selectedSet.has(idx));

	const isCorrect = !revealed && wrongSelected.length === 0 && missedCorrect.length === 0 && correctNorm.length > 0;
	const outcome: GradeOutcome = revealed ? "revealed" : isCorrect ? "correct" : "incorrect";

	const prevAttempts = previousRecord?.attempts ?? 0;
	const prevStreak = previousRecord?.streak ?? 0;
	const prevInterval = previousRecord?.interval ?? 0;

	let nextStreak = 0;
	let nextInterval = 10 * MINUTE_MS;
	// Switching decks or starting another round doesn't turn a recent reveal
	// into a clean check. Use the same schedule for every card source.
	const early = previousRecord && previousRecord.due > now;
	const isRetry = queuedRetry || (early && prevStreak === 0);
	const earlyWin = isCorrect && prevStreak > 0 && early;

	if (isCorrect) {
		if (earlyWin && !usedHint) {
			// Practicing a successful card before it is due should neither
			// postpone its check nor manufacture a longer recall streak.
			nextStreak = prevStreak;
			nextInterval = previousRecord.due - now;
		} else if (isRetry) {
			nextStreak = 1;
			nextInterval = (usedHint ? 6 : 8) * HOUR_MS;
		} else if (usedHint) {
			// Hint-assisted recall consolidates more cautiously than unaided recall.
			nextStreak = prevStreak > 0 ? prevStreak : 1;
			nextInterval = prevInterval > 0
				? Math.max(4 * HOUR_MS, Math.min(Math.round(prevInterval * 0.8), 2 * DAY_MS))
				: 6 * HOUR_MS;
			if (earlyWin) nextInterval = Math.min(nextInterval, previousRecord.due - now);
		} else {
			nextStreak = prevStreak + 1;
			if (nextStreak === 1) {
				const recoveringMiss = (hasPastPerformance(card) && !card.correctBefore) || (prevAttempts > 0 && prevStreak === 0);
				nextInterval = recoveringMiss ? 12 * HOUR_MS : DAY_MS;
			} else if (nextStreak === 2) {
				nextInterval = REPEATED_RECALL_MS;
			} else {
				nextInterval = Math.min(
					Math.round(Math.max(prevInterval, REPEATED_RECALL_MS) * 2.2),
					MAX_INTERVAL_MS,
				);
			}
		}
	} else {
		nextStreak = 0;
		nextInterval = 10 * MINUTE_MS;
	}

	const record: ReviewRecord = {
		due: now + nextInterval,
		interval: earlyWin && !usedHint ? prevInterval : nextInterval,
		attempts: prevAttempts + 1,
		streak: nextStreak,
		last: now,
	};

	// Honest scoring: 0 for misses/reveals, reduced points for hints or in-round retries,
	// transparent bonus for overturning a high-confidence past miss or clean streak.
	let basePoints = 0;
	let bonusPoints = 0;
	let bonusReason: string | null = null;

	if (isCorrect && !earlyWin && !params.earlyRound && !(early && !queuedRetry)) {
		if (isRetry) {
			basePoints = usedHint ? 3 : 5;
		} else if (usedHint) {
			basePoints = 6;
		} else {
			basePoints = 10;
			if (isHighConfidencePastMiss(card) && prevAttempts === 0) {
				bonusPoints = 5;
				bonusReason = "High-confidence miss overturned";
			} else if (roundStreakBefore + 1 >= 5) {
				bonusPoints = 4;
				bonusReason = `${roundStreakBefore + 1}x clean streak`;
			} else if (roundStreakBefore + 1 >= 3) {
				bonusPoints = 2;
				bonusReason = `${roundStreakBefore + 1}x clean streak`;
			}
		}
	}

	const points = basePoints + bonusPoints;
	const shouldRetry = !isCorrect && retriesUsed < MAX_RETRIES_PER_CARD;

	// Useful, honest feedback tailored to exact error shape.
	let feedbackTitle: string;
	let feedbackDetail: string;

	if (card.modelGenerated) {
		feedbackTitle = revealed ? "Model answer" : isCorrect ? "Matches the model" : "Different from the model";
		feedbackDetail = "The model chose " + formatOptionLetters(correctNorm) + ". Check its reasoning before saving.";
	} else if (isCorrect) {
		if (earlyWin) {
			feedbackTitle = "Correct in early practice";
			feedbackDetail = `No extra XP for early practice. Next check in ${formatDurationCompact(nextInterval)}.`;
		} else if (isRetry) {
			feedbackTitle = usedHint ? "Right on retry with a hint" : "Right on retry";
			feedbackDetail = `Got ${formatOptionLetters(correctNorm)} right on retry. Checking again in ${formatDurationCompact(nextInterval)}.`;
		} else if (usedHint) {
			feedbackTitle = "Correct with hint";
			feedbackDetail = `Recalled ${formatOptionLetters(correctNorm)} with a nudge. Next check in ${formatDurationCompact(nextInterval)}.`;
		} else if (isHighConfidencePastMiss(card) && prevAttempts === 0) {
			const pct = Math.round((clampConfidence(card.confidence) ?? 0) * 100);
			feedbackTitle = "Correct this time";
			feedbackDetail = `You missed this at ${pct}% confidence in the lesson. Next review in ${formatDurationCompact(nextInterval)}.`;
		} else {
			feedbackTitle = "Correct";
			feedbackDetail = `Clean recall. Next review in ${formatDurationCompact(nextInterval)}.`;
		}
	} else if (revealed) {
		feedbackTitle = "Answer shown";
		feedbackDetail = correctNorm.length > 1
			? `Correct options: ${formatOptionLetters(correctNorm)}.${shouldRetry ? " You'll retry this in a moment." : ""}`
			: `Correct answer: ${formatOptionLetters(correctNorm)}.${shouldRetry ? " You'll retry this in a moment." : ""}`;
	} else {
		const isMulti = correctNorm.length > 1;
		if (isMulti && matchedCorrect.length > 0) {
			feedbackTitle = wrongSelected.length ? matchedCorrect.length + " right, " + wrongSelected.length + " extra"
				: "Partially right (" + matchedCorrect.length + "/" + correctNorm.length + ")";
			const parts: string[] = [`Caught ${formatOptionLetters(matchedCorrect)}`];
			if (missedCorrect.length > 0) parts.push(`missed ${formatOptionLetters(missedCorrect)}`);
			if (wrongSelected.length > 0) parts.push(`${formatOptionLetters(wrongSelected)} ${wrongSelected.length === 1 ? "isn't" : "aren't"} correct`);
			feedbackDetail = `${parts.join("; ")}.${shouldRetry ? " Retrying shortly." : ""}`;
		} else {
			feedbackTitle = "Not quite";
			const picked = selectedNorm.length > 0 ? `You picked ${formatOptionLetters(selectedNorm)}. ` : "";
			const expected = correctNorm.length > 1
				? `Correct options are ${formatOptionLetters(correctNorm)}.`
				: `Correct answer is ${formatOptionLetters(correctNorm)}.`;
			feedbackDetail = `${picked}${expected}${shouldRetry ? " You'll get another shot shortly." : ""}`;
		}
	}

	return {
		outcome,
		isCorrect,
		isRecovery: !!isRetry,
		record,
		points,
		basePoints,
		bonusPoints,
		bonusReason,
		missedCorrect,
		wrongSelected,
		matchedCorrect,
		feedbackTitle,
		feedbackDetail,
		shouldRetry,
	};
}

function stableHash(input: string): number {
	let hash = 2166136261;
	for (let i = 0; i < input.length; i++) {
		hash ^= input.charCodeAt(i);
		hash = Math.imul(hash, 16777619);
	}
	return hash >>> 0;
}

/**
 * Generates a progressive, zero-spoiler hint without ever exposing the answer
 * or leaking the card's explanation. Only eliminates a wrong distractor when
 * at least 2 uneliminated wrong options remain (so 2-choice cards never leak).
 */
export function buildSafeHint(
	card: ReviewCard,
	alreadyEliminated: readonly number[],
	currentlySelected: readonly number[],
	hintsUsed: number,
): HintResult {
	const optionCount = card.options.length;
	const correctSet = new Set(normalizeOptionIndices(card.correct, optionCount));
	const eliminatedSet = new Set(normalizeOptionIndices(alreadyEliminated, optionCount));
	const selectedSet = new Set(normalizeOptionIndices(currentlySelected, optionCount));

	const remainingWrong: number[] = [];
	for (let i = 0; i < optionCount; i++) {
		if (!correctSet.has(i) && !eliminatedSet.has(i)) {
			remainingWrong.push(i);
		}
	}

	// Never eliminate the final remaining distractor — that would expose the answer.
	if (remainingWrong.length >= 2) {
		const unselectedWrong = remainingWrong.filter((idx) => !selectedSet.has(idx));
		const pool = unselectedWrong.length > 0 ? unselectedWrong : remainingWrong;
		const pickIndex = stableHash(`${card.id}:${hintsUsed}`) % pool.length;
		const eliminatedIndex = pool[pickIndex]!;
		const remainingAfter = remainingWrong.length - 1;
		const multiCue = correctSet.size > 1 ? ` Pick ${correctSet.size} options.` : "";
		return {
			eliminatedIndex,
			message: card.modelGenerated
				? `The model excludes ${optionLetter(eliminatedIndex)}.${multiCue}`
				: `Ruled out ${optionLetter(eliminatedIndex)}.${multiCue}`,
			exhausted: remainingAfter < 2 && hintsUsed >= 1,
		};
	}

	if (hintsUsed === 0) {
		const parts: string[] = [];
		if (card.lesson.trim()) parts.push(`Think back to ${card.lesson.trim()}.`);
		if (correctSet.size === optionCount) {
			parts.push("Check each option independently against the question.");
		} else if (correctSet.size > 1) {
			parts.push(card.modelGenerated ? `The model chose ${correctSet.size} options.` : `Exactly ${correctSet.size} options are correct.`);
		} else {
			parts.push("Compare the remaining choices carefully — ruling one out would reveal the answer.");
		}
		return {
			eliminatedIndex: null,
			message: parts.join(" "),
			exhausted: true,
		};
	}

	return {
		eliminatedIndex: null,
		message: "No more safe hints without giving away the answer. Take your best shot or say \"show answer\".",
		exhausted: true,
	};
}

/**
 * Insert a missed card back into the remaining round queue a few cards later
 * (spaced within the round rather than immediately back-to-back when other cards remain).
 */
export function insertRetryIntoQueue<T>(remainingQueue: readonly T[], item: T, spacing = RETRY_SPACING): T[] {
	const next = [...remainingQueue];
	const offset = Math.min(Math.max(1, spacing), next.length);
	next.splice(offset, 0, item);
	return next;
}

// ─── Zero-click voice command parsing ────────────────────────────────────────

const ORDINALS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const RANKS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

const BARE_HOMOPHONES: Record<string, number> = {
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

const PREFIXED_HOMOPHONES: Record<string, number> = {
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

type ParseTokenOpts = {
	prefixed: boolean;
	allowNumbers: boolean;
	allowSpaceList: "none" | "letters-only" | "any";
};

function cleanToken(raw: string): string {
	return raw.trim().replace(/^['"“”‘’]+|['"“”‘’]+$/g, "").replace(/\.$/, "").trim();
}

function parseSingleChoiceToken(raw: string, opts: ParseTokenOpts): number | undefined {
	const tok = cleanToken(raw);
	if (!tok) return undefined;
	if (/^[a-z]$/.test(tok)) return tok.charCodeAt(0) - 97;
	if (Object.hasOwn(BARE_HOMOPHONES, tok)) return BARE_HOMOPHONES[tok];
	if (opts.prefixed && Object.hasOwn(PREFIXED_HOMOPHONES, tok)) return PREFIXED_HOMOPHONES[tok];
	if (opts.allowNumbers) {
		if (/^\d+$/.test(tok)) {
			const n = Number(tok);
			return n >= 1 ? n - 1 : -1;
		}
		const ord = ORDINALS.indexOf(tok);
		if (ord >= 0) return ord;
		const rank = RANKS.indexOf(tok);
		if (rank >= 0) return rank;
	}
	return undefined;
}

function parseChoiceIndices(raw: string, opts: ParseTokenOpts): number[] | undefined {
	const normalized = raw
		.trim()
		.toLowerCase()
		.replace(/[’‘]/g, "'")
		.replace(/[“”"]/g, "")
		.replace(/\bdouble[- ]?(?:u|you)\b/g, "__w__")
		.replace(/\s+/g, " ")
		.trim();
	if (!normalized || /\bor\b/.test(normalized)) return undefined;
	if (/^(?:,|&|and\b)|(?:,|&|\band)$/.test(normalized)) return undefined;
	if (/(?:,\s*,|&\s*&|\band\s+and\b|,\s*&|&\s*,|\band\s*,|&\s+and\b|\band\s*&)/.test(normalized)) return undefined;

	const parts = normalized.split(/\s*(?:,\s*and\b|\band\b|,|&)\s*/);
	if (parts.some((p) => !p.trim())) return undefined;

	const out: number[] = [];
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
				const cleaned = cleanToken(tok);
				if (opts.allowSpaceList === "letters-only" && !/^(?:[a-z]|\d+)$/.test(cleaned)) {
					return undefined;
				}
				const idx = parseSingleChoiceToken(tok, opts);
				if (idx === undefined) return undefined;
				out.push(idx);
			}
		} else {
			const idx = parseSingleChoiceToken(item, opts);
			if (idx === undefined) return undefined;
			out.push(idx);
		}
	}

	const unique: number[] = [];
	for (const idx of out) {
		if (!unique.includes(idx)) unique.push(idx);
	}
	return unique.length > 0 ? unique : undefined;
}

function parseOrdinalChoiceList(raw: string): number[] | undefined {
	const normalized = raw.trim().toLowerCase().replace(/\s+/g, " ");
	if (!normalized || /\bor\b/.test(normalized)) return undefined;
	const parts = normalized.split(/\s*(?:,\s*and\b|\band\b|,|&)\s*/);
	if (parts.some((p) => !p.trim())) return undefined;
	const out: number[] = [];
	for (const part of parts) {
		const item = cleanToken(part.replace(/^the\s+/, ""));
		const idx = RANKS.indexOf(item);
		if (idx < 0) return undefined;
		if (!out.includes(idx)) out.push(idx);
	}
	return out.length > 0 ? out : undefined;
}

function validateIndices(
	indices: number[],
	optionCount: number,
	raw: string,
	build: (valid: number[]) => ReviewCommandAction,
): ReviewCommandAction {
	if (optionCount <= 0 || indices.some((i) => i < 0 || i >= optionCount)) {
		return {
			type: "invalidOption",
			raw,
			maxLetter: optionCount > 0 ? optionLetter(optionCount - 1) : "A",
		};
	}
	return build(indices);
}

/**
 * Parse a finalized voice or text command for the spaced retrieval game.
 * Supports: 'C', 'answer C', 'submit answer C', multi options ('A and C',
 * 'answer A, C', 'submit answer A and C', 'A C'), 'select'/'deselect',
 * 'submit', 'next card', 'hint', 'show answer', and 'next round'.
 */
export function parseReviewCommand(
	rawText: string,
	optionCount: number,
	isMulti: boolean,
): ReviewCommandAction {
	const raw = rawText.trim();
	if (!raw || raw.includes("?")) return { type: "unrecognized", raw: rawText };

	const cleaned = raw.replace(/[.?!,;:。]+$/, "").trim();
	const lowered = cleaned
		.toLowerCase()
		.replace(/[’‘]/g, "'")
		.replace(/\s+/g, " ")
		.trim()
		.replace(/^(submit|send)[,:.]+\s+(?=(?:(?:my|the) )?(?:answers?|choices?|options?)\b)/, "$1 ")
		.replace(/^((?:submit|send) (?:(?:my|the) )?(?:answers?|choices?|options?))\.\s+/, "$1 ")
		.replace(/^(submit|send) (.+?)[, ]+please$/, "$1 $2");
	const words = lowered.replace(/[,:]/g, " ").replace(/\s+/g, " ").trim();

	// Navigation / round control
	if (/^(?:next round|new round|another round|play again|start (?:next|new|another) round|practice (?:again|early)|bonus (?:round|practice)|more cards)$/.test(words)) {
		return { type: "newRound" };
	}
	if (/^(?:next card|next|next question|next problem|continue|keep going|move on|go on|save and (?:continue|finish))$/.test(words)) {
		return { type: "next" };
	}
	if (/^skip (?:this )?(?:card|question)$/.test(words)) return { type: "skip" };

	// Hint
	if (/^(?:hint|a hint|give(?: me)? a hint|show(?: a| me a)? hint|another hint|need a hint|clue)$/.test(words)) {
		return { type: "hint" };
	}

	// Show / reveal answer (grades as 0 pts before exposing)
	if (/^(?:show(?: the)? answer|reveal(?: the)? answer|reveal|give up|i don't know|i do not know|tell me(?: the)? answer)$/.test(words)) {
		return { type: "reveal" };
	}

	// Clear staged selection
	if (/^(?:clear|clear selection|clear answer|reset selection)$/.test(words)) {
		return { type: "clear" };
	}

	// Submit staged selection (no choices named)
	if (/^(?:submit|submit (?:my |the )?(?:answer|answers|choices?|options?)|check|check (?:my |the )?answer|grade|grade it|lock in|done)$/.test(words)) {
		return { type: "submit" };
	}

	// Explicit submit with choices: "submit answer C", "submit answer A and C", "submit C", "submit first and third options"
	const submitRank = lowered.match(/^(?:submit|send) (?:my |the )?(.+?) (?:answers?|options?|choices?)(?:[.,]?\s+confirm)?$/);
	if (submitRank) {
		const indices = parseOrdinalChoiceList(submitRank[1]!);
		if (indices) {
			return validateIndices(indices, optionCount, raw, (valid) => ({
				type: "answer",
				indices: valid,
				autoSubmit: true,
			}));
		}
	}

	const submitNamed = lowered.match(/^(?:submit|send) (?:my |the )?(?:answers?|choices?|options?)(?: (?:as|is|are))?[:,]?\s+(.+?)(?:[.,]?\s+confirm)?$/);
	if (submitNamed) {
		const indices = parseChoiceIndices(submitNamed[1]!, {
			prefixed: true,
			allowNumbers: true,
			allowSpaceList: "any",
		});
		if (indices) {
			return validateIndices(indices, optionCount, raw, (valid) => ({
				type: "answer",
				indices: valid,
				autoSubmit: true,
			}));
		}
	}

	const submitDirect = lowered.match(/^submit[:,]?\s+(?:letter[:,]?\s+)?(.+?)(?:[.,]?\s+confirm)?$/);
	if (submitDirect) {
		const indices = parseChoiceIndices(submitDirect[1]!, {
			prefixed: true,
			allowNumbers: true,
			allowSpaceList: "letters-only",
		});
		if (indices) {
			return validateIndices(indices, optionCount, raw, (valid) => ({
				type: "answer",
				indices: valid,
				autoSubmit: true,
			}));
		}
	}

	// Explicit toggle/remove verbs (useful for building multi-select answers incrementally)
	const toggleVerb = lowered.match(/^(toggle|select|unselect|deselect|remove|add)(?: (?:the )?(answers?|options?|choices?|letters?))?[:,]?\s+(.+)$/);
	if (toggleVerb) {
		const remove = /^(?:unselect|deselect|remove)$/.test(toggleVerb[1]!);
		const indices = parseChoiceIndices(toggleVerb[3]!, {
			prefixed: true,
			allowNumbers: true,
			allowSpaceList: "letters-only",
		});
		if (indices) {
			return validateIndices(indices, optionCount, raw, (valid) => ({
				type: "toggle",
				indices: valid,
				remove,
			}));
		}
	}

	// "answer C", "answer A and C", "option C", "choice A, B", "my answer is C", "choose C", "pick A and C"
	const namedAnswer = lowered.match(/^(?:(?:my |the )?(?:answers?|choices?|options?) (?:is|are)|(?:answers?|choices?|options?|letters?|choose|pick))[:,]?\s+(.+)$/);
	if (namedAnswer) {
		const indices = parseChoiceIndices(namedAnswer[1]!, {
			prefixed: true,
			allowNumbers: true,
			allowSpaceList: "letters-only",
		});
		if (indices) {
			return validateIndices(indices, optionCount, raw, (valid) => ({
				type: "answer",
				indices: valid,
				// Single-select auto-submits immediately; multi-select auto-submits when
				// multiple options are spoken together, or stages when only one is spoken.
				autoSubmit: !isMulti || valid.length > 1,
			}));
		}
	}

	// Ordinal phrased answer: "the third option", "first and third answers"
	const ordinalAnswer = lowered.match(/^(?:the )?(.+?) (?:answers?|options?|choices?)$/);
	if (ordinalAnswer) {
		const indices = parseOrdinalChoiceList(ordinalAnswer[1]!);
		if (indices) {
			return validateIndices(indices, optionCount, raw, (valid) => ({
				type: "answer",
				indices: valid,
				autoSubmit: !isMulti || valid.length > 1,
			}));
		}
	}

	// Conversational declarations: "I pick C", "I'll go with A and C", "it's C"
	const declaration = lowered.match(/^(?:so[, ]+)?(?:i (?:choose|pick|select|will go with)|i'll go with|go with|i (?:think|believe) (?:the answer is|it is|it's)|it (?:has to be|is|looks like)|it's)[,:]?\s+(?:(?:the )?(?:answer|answered|option|choice|letter)[,:]?\s+)?(.+)$/);
	if (declaration) {
		const indices = parseChoiceIndices(declaration[1]!, {
			prefixed: true,
			allowNumbers: true,
			allowSpaceList: "letters-only",
		});
		if (indices) {
			return validateIndices(indices, optionCount, raw, (valid) => ({
				type: "answer",
				indices: valid,
				autoSubmit: !isMulti || valid.length > 1,
			}));
		}
	}

	// Bare option(s): "C", "A and C", "A, C", "A C", "see"
	const bare = parseChoiceIndices(lowered, {
		prefixed: false,
		allowNumbers: false,
		allowSpaceList: "letters-only",
	});
	if (bare) {
		return validateIndices(bare, optionCount, raw, (valid) => ({
			type: "answer",
			indices: valid,
			autoSubmit: !isMulti || valid.length > 1,
		}));
	}

	return { type: "unrecognized", raw };
}
