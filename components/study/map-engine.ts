import { readContentSpans } from "@/src/core";
import {
	dueCards, hasConfirmedRecall, hasPastPerformance, isHighConfidencePastMiss, isValidReviewCard,
	nextDueTimestamp, type ReviewCard, type ReviewRecord,
} from "./review-engine";

export const stages = ["Revisit", "Pending", "Reviewed", "Repeated"] as const;
export type Stage = typeof stages[number] | "Limited";

function calibration(cards: ReviewCard[]) {
	let count = 0, correct = 0, sum = 0;
	for (const card of cards) {
		// Pair the original prediction with its own outcome, even after
		// recovery. A zero prediction is different from no prediction.
		const p = card.confidence;
		if (p === undefined || !Number.isFinite(p) || p < 0 || p > 1 || !card.selected.length) continue;
		count++;
		sum += p;
		if (card.correctBefore) correct++;
	}
	if (!count) return null;
	return { count, correct, confidence: Math.round(100 * sum / count), accuracy: Math.round(100 * correct / count) };
}

function promptKey(question: string) {
	const text = question.normalize().replace(/\p{Cf}/gu, "").trim().replace(/[?.]+$/, "").trimEnd().replace(/\s+/g, " ");
	const operators = (s: string) => s.replace(/\\(?:times|cdot)\b|×/g, "*").replace(/\\div\b|÷/g, "/").replace(/−/g, "-");
	const plain = (s: string) => operators(s.toLowerCase()).replace(/\s*([+*/=^-])\s*/g, "$1");
	if (!/[$\\]/.test(text)) return plain(text);
	// TeX ignores inter-token spaces in math mode. Preserve control word
	// boundaries (\sin x and \sinx differ) and literal spaces in text.
	return readContentSpans(text).map(span => {
		if (span.kind !== "math") return plain(span.raw);
		const arithmetic = operators(span.body.replace(/\\(?:[,;:!]|quad\b|qquad\b)/g," "));
		if (/^[\d\s.+*/=^()-]+$/.test(arithmetic)) return plain(arithmetic.trim());
		return "$" + JSON.stringify(span.body.match(/\\(?:text\w*|mbox|operatorname)\s*\{[^{}]*\}|\\[a-zA-Z]+|\\.|[^\s]/gu)) + "$";
	}).join("");
}

function summarize(id: string, cards: ReviewCard[], records: Record<string, ReviewRecord>, now: number) {
	const questions = new Set<string>();
	const due = dueCards(cards, records, now);
	const ready = new Set(due.map(card => card.id));
	let misses = 0, dueMisses = 0, reviewed = 0, reviewHits = 0, confirmed = 0, lessonHits = 0;
	let confidentMiss = 0;
	for (const card of cards) {
		questions.add(promptKey(card.question));
		if (card.correctBefore) lessonHits++;
		const record = records[card.id];
		const hasReview = record && record.attempts > 0;
		if (hasReview) {
			reviewed++;
			if (record.streak > 0) reviewHits++;
			if (hasConfirmedRecall(card, record, now)) confirmed++;
		}
		if (hasReview ? record.streak === 0 : !card.correctBefore) {
			misses++;
			if (ready.has(card.id)) dueMisses++;
			if (isHighConfidencePastMiss(card)) confidentMiss = Math.max(confidentMiss, card.confidence!);
		}
	}
	// Replaying one prompt can never establish breadth. Each card supplies
	// just one current result, irrespective of retries or accumulated XP.
	const stage: Stage = questions.size < 2 ? "Limited" :
		misses ? "Revisit" : reviewed < cards.length ? "Pending" :
		confirmed < cards.length ? "Reviewed" : "Repeated";
	const first = cards[0]!;
	return {
		id, label: first.topic || first.lesson || "Untitled lesson", lesson: first.topic ? first.lesson : undefined,
		cards, stage, lessonHits, reviewed, reviewHits, misses, dueMisses, confidentMiss, confirmed,
		due: due.length, nextDue: nextDueTimestamp(cards, records, now), calibration: calibration(cards),
	};
}

type Summary = ReturnType<typeof summarize>;

function priority(topic: Summary) {
	if (topic.dueMisses) return 0;
	if (topic.misses) return 1;
	if (topic.due) return 2;
	return 3;
}

export function learningMap(deck: ReviewCard[], records: Record<string, ReviewRecord>, now: number) {
	const unique = new Map<string, ReviewCard>();
	const groups = new Map<string, ReviewCard[]>();
	for (const card of deck) {
		if (!isValidReviewCard(card) || !hasPastPerformance(card) || unique.has(card.id)) continue;
		unique.set(card.id, card);
		// Older decks have only the lesson title. Never group on a clipped
		// plan label or mix unrelated, anonymous cards.
		const id = card.topicId ?? (card.lesson.trim() || card.id);
		const group = groups.get(id) ?? [];
		group.push(card);
		groups.set(id, group);
	}
	const topics = Array.from(groups, ([id, cards]) => summarize(id, cards, records, now));
	topics.sort((a, b) =>
		priority(a) - priority(b) ||
		b.confidentMiss - a.confidentMiss ||
		b.misses / b.cards.length - a.misses / a.cards.length ||
		b.dueMisses - a.dueMisses ||
		a.confirmed / a.cards.length - b.confirmed / b.cards.length ||
		b.due - a.due ||
		(a.nextDue ?? Infinity) - (b.nextDue ?? Infinity) ||
		a.id.localeCompare(b.id));
	return {
		topics: topics.map((topic, index) => ({ ...topic, number: index + 1 })),
		attempts: unique.size,
		calibration: calibration([...unique.values()]),
	};
}

export type MapTopic = ReturnType<typeof learningMap>["topics"][number];

/** Time alone may change readiness, but cannot reassign a spoken number. */
export function refreshTopics(topics: MapTopic[], records: Record<string, ReviewRecord>, now: number) {
	return topics.map(topic => topic.nextDue !== null && topic.nextDue <= now
		? { ...summarize(topic.id, topic.cards, records, now), number: topic.number }
		: topic);
}
