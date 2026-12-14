import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
	buildSafeHint,
	DAY_MS,
	dueCards,
	gradeReviewAttempt,
	HOUR_MS,
	insertRetryIntoQueue,
	MAX_RETRIES_PER_CARD,
	MINUTE_MS,
	parseReviewCommand,
	type ReviewCard,
	type ReviewRecord,
} from "../components/study/review-engine.ts";

const NOW = Date.UTC(2026, 11, 12, 12, 0, 0);

function makeCard(overrides: Partial<ReviewCard> & { id: string }): ReviewCard {
	return {
		lesson: "Calculus 1",
		question: "What is $\\frac{d}{dx}(x^2)$?",
		options: ["$x$", "$2x$", "$x^2$", "$2$"],
		correct: [1],
		selected: [],
		explanation: "By the power rule, $\\frac{d}{dx}(x^2) = 2x$.",
		correctBefore: false,
		attemptedAt: NOW - 2 * DAY_MS,
		...overrides,
	};
}

describe("dueCards prioritization and filtering", () => {
	test("prioritizes high-confidence past misses ahead of lower-confidence misses, new cards, scheduled due cards, and past-correct cards", () => {
		const pastCorrectHigh = makeCard({
			id: "past-correct-high",
			correctBefore: true,
			confidence: 0.95,
			attemptedAt: NOW - DAY_MS,
		});
		const pastCorrectLow = makeCard({
			id: "past-correct-low",
			correctBefore: true,
			confidence: 0.3,
			attemptedAt: NOW - DAY_MS,
		});
		const scheduledDue = makeCard({
			id: "scheduled-due",
			correctBefore: true,
			attemptedAt: NOW - 5 * DAY_MS,
		});
		const newlyGenerated = makeCard({
			id: "new-card",
			correctBefore: false,
			confidence: 0.95, // must be ignored because attemptedAt === 0
			attemptedAt: 0,
		});
		const lowConfMiss = makeCard({
			id: "low-conf-miss",
			correctBefore: false,
			confidence: 0.35,
			attemptedAt: NOW - DAY_MS,
		});
		const midConfMiss = makeCard({
			id: "mid-conf-miss",
			correctBefore: false,
			confidence: 0.72,
			attemptedAt: NOW - DAY_MS,
		});
		const highConfMiss = makeCard({
			id: "high-conf-miss",
			correctBefore: false,
			confidence: 0.94,
			attemptedAt: NOW - DAY_MS,
		});
		const notDueYet = makeCard({
			id: "future-card",
			correctBefore: false,
			confidence: 1,
			attemptedAt: NOW - 3 * DAY_MS,
		});

		const cards = [
			pastCorrectHigh,
			notDueYet,
			pastCorrectLow,
			scheduledDue,
			newlyGenerated,
			lowConfMiss,
			midConfMiss,
			highConfMiss,
		];
		const records: Record<string, ReviewRecord> = {
			"scheduled-due": { due: NOW - HOUR_MS, interval: DAY_MS, attempts: 2, streak: 2, last: NOW - DAY_MS - HOUR_MS },
			"future-card": { due: NOW + 4 * HOUR_MS, interval: DAY_MS, attempts: 1, streak: 1, last: NOW - 20 * HOUR_MS },
		};

		const snapshotCards = [...cards];
		const result = dueCards(cards, records, NOW);

		assert.deepEqual(
			result.map((c) => c.id),
			[
				"high-conf-miss",
				"mid-conf-miss",
				"low-conf-miss",
				"new-card",
				"scheduled-due",
				"past-correct-low",
				"past-correct-high",
			],
		);
		// Pure: input array is untouched.
		assert.deepEqual(cards, snapshotCards);
	});

	test("includes cards due at exact timestamp now and excludes cards due in the future", () => {
		const exact = makeCard({ id: "exact" });
		const future = makeCard({ id: "future" });
		const records: Record<string, ReviewRecord> = {
			exact: { due: NOW, interval: DAY_MS, attempts: 1, streak: 1, last: NOW - DAY_MS },
			future: { due: NOW + 1, interval: DAY_MS, attempts: 1, streak: 1, last: NOW - DAY_MS },
		};
		const due = dueCards([exact, future], records, NOW);
		assert.deepEqual(due.map((c) => c.id), ["exact"]);
	});

	test("treats attemptedAt 0 cards as newly generated and ready for initial attempts without past-miss priority", () => {
		const generated = makeCard({ id: "gen-1", attemptedAt: 0, correctBefore: false, confidence: 0.99 });
		const realMiss = makeCard({ id: "real-miss", attemptedAt: NOW - HOUR_MS, correctBefore: false, confidence: 0.4 });
		const due = dueCards([generated, realMiss], {}, NOW);
		assert.deepEqual(due.map((c) => c.id), ["real-miss", "gen-1"]);
	});
});

describe("gradeReviewAttempt scheduling and honest scoring", () => {
	test("immediate replay never grows a successful schedule or farms XP, regardless of deck", () => {
		for (const card of [makeCard({id:"lesson"}),makeCard({id:"local",attemptedAt:0}),makeCard({id:"model",attemptedAt:0,modelGenerated:true})]) {
			const first = gradeReviewAttempt({card,now:NOW,selected:[1]});
			let previousRecord = first.record;
			for (let i=1;i<=6;i++) {
				const next = gradeReviewAttempt({card,now:NOW+i*1000,selected:[1],previousRecord,roundStreakBefore:6});
				assert.equal(next.record.due,first.record.due);
				assert.equal(next.record.interval,first.record.interval);
				assert.equal(next.record.streak,1);
				assert.equal(next.points,0);
				previousRecord = next.record;
			}
			const helped = gradeReviewAttempt({card,now:first.record.due-1,selected:[1],previousRecord,usedHint:true});
			assert.equal(helped.record.due,first.record.due);
			assert.equal(helped.points,0);
			const reveal = gradeReviewAttempt({card,now:NOW,selected:[],revealed:true});
			const earlyRetry = gradeReviewAttempt({card,now:NOW+1,selected:[1],previousRecord:reveal.record});
			assert.equal(earlyRetry.isRecovery,true);
			assert.equal(earlyRetry.points,0);
			const retryInEarlyRound = gradeReviewAttempt({card,now:NOW+1,selected:[1],isRetry:true,earlyRound:true,previousRecord:reveal.record});
			assert.equal(retryInEarlyRound.points,0);
			assert.equal(earlyRetry.record.interval,8*HOUR_MS);
		}
	});

	test("rewards overturning a high-confidence past miss and grows intervals across clean streaks", () => {
		const card = makeCard({ id: "hc", correctBefore: false, confidence: 0.9, attemptedAt: NOW - DAY_MS });
		const first = gradeReviewAttempt({ card, selected: [1], now: NOW });
		assert.equal(first.isCorrect, true);
		assert.equal(first.feedbackTitle, "Correct this time");
		assert.match(first.feedbackDetail, /90%/);
		assert.equal(first.points, 15); // 10 base + 5 hypercorrection redemption
		assert.equal(first.record.attempts, 1);
		assert.equal(first.record.streak, 1);
		assert.equal(first.record.interval, 12 * HOUR_MS);
		assert.equal(first.record.due, NOW + 12 * HOUR_MS);

		const second = gradeReviewAttempt({
			card,
			previousRecord: first.record,
			selected: [1],
			now: NOW + 12 * HOUR_MS,
		});
		assert.equal(second.points, 10);
		assert.equal(second.record.streak, 2);
		assert.equal(second.record.interval, 3 * DAY_MS);

		const third = gradeReviewAttempt({
			card,
			previousRecord: second.record,
			selected: [1],
			now: NOW + 4 * DAY_MS,
		});
		assert.equal(third.record.streak, 3);
		assert.ok(third.record.interval > 3 * DAY_MS);
	});

	test("does not grant hypercorrection bonus on newly generated attemptedAt 0 cards", () => {
		const card = makeCard({ id: "gen", attemptedAt: 0, correctBefore: false, confidence: 0.95 });
		const res = gradeReviewAttempt({ card, selected: [1], now: NOW });
		assert.equal(res.isCorrect, true);
		assert.equal(res.points, 10);
		assert.equal(res.bonusPoints, 0);
		assert.equal(res.record.interval, DAY_MS);
	});

	test("scores misses, partial multi-selects, and reveals honestly at 0 points and queues retry", () => {
		const multiCard = makeCard({
			id: "multi",
			options: ["A", "B", "C", "D"],
			correct: [0, 2],
		});

		const partial = gradeReviewAttempt({ card: multiCard, selected: [0], now: NOW });
		assert.equal(partial.isCorrect, false);
		assert.equal(partial.points, 0);
		assert.equal(partial.record.streak, 0);
		assert.equal(partial.record.interval, 10 * MINUTE_MS);
		assert.equal(partial.shouldRetry, true);
		assert.match(partial.feedbackTitle, /Partially right/i);
		assert.match(partial.feedbackDetail, /Caught A.*missed C/i);

		const revealed = gradeReviewAttempt({ card: multiCard, selected: [], revealed: true, now: NOW });
		assert.equal(revealed.outcome, "revealed");
		assert.equal(revealed.points, 0);
		assert.equal(revealed.record.streak, 0);
		assert.equal(revealed.shouldRetry, true);

		const capped = gradeReviewAttempt({
			card: multiCard,
			selected: [1],
			now: NOW,
			retriesUsed: MAX_RETRIES_PER_CARD,
		});
		assert.equal(capped.shouldRetry, false);
	});

	test("reduces points and interval when hint or retry was needed", () => {
		const card = makeCard({ id: "c1", attemptedAt: 0 });
		const hinted = gradeReviewAttempt({ card, selected: [1], usedHint: true, now: NOW });
		assert.equal(hinted.points, 6);
		assert.equal(hinted.record.interval, 6 * HOUR_MS);

		const retryWin = gradeReviewAttempt({ card, selected: [1], isRetry: true, now: NOW });
		assert.equal(retryWin.points, 5);
		assert.equal(retryWin.record.interval, 8 * HOUR_MS);
	});
});

describe("buildSafeHint zero answer exposure", () => {
	test("a model hint attributes its exclusions and never states that all options are keyed", () => {
		const card = makeCard({id:"generated",attemptedAt:0,modelGenerated:true});
		assert.match(buildSafeHint(card,[],[],0).message,/model excludes/i);
		assert.doesNotMatch(buildSafeHint({...card,correct:[0,1,2,3]},[],[],0).message,/4 options|every option is correct/i);
	});
	test("eliminates a wrong distractor on 4-option cards without ever eliminating correct options or leaking explanation", () => {
		const card = makeCard({
			id: "h4",
			options: ["Alpha", "Beta", "Gamma", "Delta"],
			correct: [2],
			explanation: "SECRET_EXPLANATION_TOKEN",
		});

		const h1 = buildSafeHint(card, [], [], 0);
		assert.notEqual(h1.eliminatedIndex, null);
		assert.notEqual(h1.eliminatedIndex, 2);
		assert.ok(!h1.message.includes("SECRET_EXPLANATION_TOKEN"));

		const h2 = buildSafeHint(card, [h1.eliminatedIndex!], [], 1);
		assert.notEqual(h2.eliminatedIndex, null);
		assert.notEqual(h2.eliminatedIndex, 2);
		assert.notEqual(h2.eliminatedIndex, h1.eliminatedIndex);

		// Now only 1 wrong + 1 correct remain: must NOT eliminate the last distractor.
		const h3 = buildSafeHint(card, [h1.eliminatedIndex!, h2.eliminatedIndex!], [], 2);
		assert.equal(h3.eliminatedIndex, null);
		assert.equal(h3.exhausted, true);
		assert.ok(!h3.message.includes("SECRET_EXPLANATION_TOKEN"));
	});

	test("never eliminates any option on a 2-option card", () => {
		const card = makeCard({
			id: "tf",
			options: ["True", "False"],
			correct: [0],
			explanation: "Because of conservation of energy.",
		});
		const hint = buildSafeHint(card, [], [], 0);
		assert.equal(hint.eliminatedIndex, null);
		assert.ok(!hint.message.includes("conservation of energy"));
	});
});

describe("insertRetryIntoQueue", () => {
	test("spaces a retried card after upcoming cards instead of immediate back-to-back", () => {
		const q = insertRetryIntoQueue(["b", "c", "d"], "a-retry", 2);
		assert.deepEqual(q, ["b", "c", "a-retry", "d"]);
		assert.deepEqual(insertRetryIntoQueue([], "a-retry", 2), ["a-retry"]);
	});
});

describe("parseReviewCommand voice grammar", () => {
	test("parses single-option zero-click answers including homophones", () => {
		assert.deepEqual(parseReviewCommand("C", 4, false), { type: "answer", indices: [2], autoSubmit: true });
		assert.deepEqual(parseReviewCommand("answer C.", 4, false), { type: "answer", indices: [2], autoSubmit: true });
		assert.deepEqual(parseReviewCommand("submit answer C", 4, false), { type: "answer", indices: [2], autoSubmit: true });
		assert.deepEqual(parseReviewCommand("see", 4, false), { type: "answer", indices: [2], autoSubmit: true });
		assert.deepEqual(parseReviewCommand("the second option", 4, false), { type: "answer", indices: [1], autoSubmit: true });
	});

	test("parses multi-option answers, staged toggles, and explicit submits", () => {
		assert.deepEqual(parseReviewCommand("A and C", 4, true), { type: "answer", indices: [0, 2], autoSubmit: true });
		assert.deepEqual(parseReviewCommand("answer A, B, and D", 4, true), { type: "answer", indices: [0, 1, 3], autoSubmit: true });
		assert.deepEqual(parseReviewCommand("submit answer A and C", 4, true), { type: "answer", indices: [0, 2], autoSubmit: true });
		assert.deepEqual(parseReviewCommand("A C", 4, true), { type: "answer", indices: [0, 2], autoSubmit: true });
		// Single option on multi-select stages rather than failing immediately.
		assert.deepEqual(parseReviewCommand("C", 4, true), { type: "answer", indices: [2], autoSubmit: false });
		// Explicit submit with single option still submits immediately.
		assert.deepEqual(parseReviewCommand("submit answer C", 4, true), { type: "answer", indices: [2], autoSubmit: true });
		assert.deepEqual(parseReviewCommand("remove B", 4, true), { type: "toggle", indices: [1], remove: true });
		assert.deepEqual(parseReviewCommand("submit", 4, true), { type: "submit" });
	});

	test("parses navigation, hint, show answer, and out-of-range options", () => {
		assert.deepEqual(parseReviewCommand("next card", 4, false), { type: "next" });
		assert.deepEqual(parseReviewCommand("hint", 4, false), { type: "hint" });
		assert.deepEqual(parseReviewCommand("show answer", 4, false), { type: "reveal" });
		assert.deepEqual(parseReviewCommand("next round", 4, false), { type: "newRound" });
		assert.deepEqual(parseReviewCommand("F", 4, false), { type: "invalidOption", raw: "F", maxLetter: "D" });
	});
});
