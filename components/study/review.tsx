"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FieldNote, Illustration, Lake } from "./study-art";
import { balloonLesson, BalloonWork } from "./balloon-lesson";
import {
	ArrowRight,
	Check,
	CheckCircle2,
	Eye,
	Flame,
	Lightbulb,
	RotateCcw,
	Sparkles,
	XCircle,
} from "lucide-react";
import { PathText } from "@/components/file-path-chip";
import { ambiguousSpokenNumber } from "../voice-choice-number";
import {
	buildSafeHint,
	clampConfidence,
	classifyCardOrigin,
	DEFAULT_ROUND_SIZE,
	dueCards,
	earlyPracticeCards,
	formatDurationCompact,
	formatOptionLetters,
	gradeReviewAttempt,
	hasPastPerformance,
	insertRetryIntoQueue,
	isValidReviewCard,
	nextDueTimestamp,
	normalizeOptionIndices,
	optionLetter,
	parseReviewCommand,
	type GradeEvaluation,
	type ReviewCard,
	type ReviewRecord,
} from "./review-engine";

export interface ReviewProps {
	cards: ReviewCard[];
	/** Selecting a topic explicitly opts in to practice even if nothing is due. */
	practiceEarly?: boolean;
	records: Record<string, ReviewRecord>;
	onGrade: (id: string, record: ReviewRecord, points: number) => void;
	command: { id: number; text: string } | null;
}

type QueueEntry = {
	card: ReviewCard;
	isRetry: boolean;
	slotIndex: number;
};

type SlotOutcome = "pending" | "clean" | "hint" | "missed" | "repaired" | "skipped";

type CardRoundSummary = {
	card: ReviewCard;
	firstTryCorrect: boolean;
	usedHintOnFirstTry: boolean;
	repaired: boolean;
	attemptsInRound: number;
	pointsEarned: number;
	latestDue: number;
};

type RoundState = {
	phase: "empty" | "caught-up" | "active" | "summary";
	roundNumber: number;
	isBonusRound: boolean;
	initialCount: number;
	queue: QueueEntry[];
	slotOutcomes: SlotOutcome[];
	retriesByCardId: Record<string, number>;
	summaries: Record<string, CardRoundSummary>;
	summaryOrder: string[];
	selected: number[];
	eliminated: number[];
	hintsUsed: number;
	hintMessage: string | null;
	hintExhausted: boolean;
	graded: GradeEvaluation | null;
	gradedSelected: number[];
	pointsTotal: number;
	currentStreak: number;
	bestStreak: number;
	notice: string | null;
};

function mergeRecords(
	propRecords: Record<string, ReviewRecord>,
	localRecords: Record<string, ReviewRecord>,
): Record<string, ReviewRecord> {
	const merged: Record<string, ReviewRecord> = { ...propRecords };
	for (const [id, local] of Object.entries(localRecords)) {
		const prop = propRecords[id];
		if (!prop || local.attempts > prop.attempts) {
			merged[id] = local;
		}
	}
	return merged;
}

function buildRoundState(
	cards: ReviewCard[],
	records: Record<string, ReviewRecord>,
	now: number,
	roundNumber: number,
	allowEarlyPractice = false,
): RoundState {
	const validCards = cards.filter(isValidReviewCard);
	if (validCards.length === 0) {
		return {
			phase: "empty",
			roundNumber,
			isBonusRound: false,
			initialCount: 0,
			queue: [],
			slotOutcomes: [],
			retriesByCardId: {},
			summaries: {},
			summaryOrder: [],
			selected: [],
			eliminated: [],
			hintsUsed: 0,
			hintMessage: null,
			hintExhausted: false,
			graded: null,
			gradedSelected: [],
			pointsTotal: 0,
			currentStreak: 0,
			bestStreak: 0,
			notice: null,
		};
	}

	const due = dueCards(validCards, records, now);
	const isBonusRound = due.length === 0 && allowEarlyPractice;
	const picked = due.length > 0
		? due.slice(0, DEFAULT_ROUND_SIZE)
		: allowEarlyPractice
			? earlyPracticeCards(validCards, records, DEFAULT_ROUND_SIZE)
			: [];

	if (picked.length === 0) {
		return {
			phase: "caught-up",
			roundNumber,
			isBonusRound: false,
			initialCount: 0,
			queue: [],
			slotOutcomes: [],
			retriesByCardId: {},
			summaries: {},
			summaryOrder: [],
			selected: [],
			eliminated: [],
			hintsUsed: 0,
			hintMessage: null,
			hintExhausted: false,
			graded: null,
			gradedSelected: [],
			pointsTotal: 0,
			currentStreak: 0,
			bestStreak: 0,
			notice: null,
		};
	}

	return {
		phase: "active",
		roundNumber,
		isBonusRound,
		initialCount: picked.length,
		queue: picked.map((card, slotIndex) => ({
			card,
			isRetry: false,
			slotIndex,
		})),
		slotOutcomes: picked.map(() => "pending"),
		retriesByCardId: {},
		summaries: {},
		summaryOrder: picked.map((c) => c.id),
		selected: [],
		eliminated: [],
		hintsUsed: 0,
		hintMessage: null,
		hintExhausted: false,
		graded: null,
		gradedSelected: [],
		pointsTotal: 0,
		currentStreak: 0,
		bestStreak: 0,
		notice: null,
	};
}

function originBadgeForCard(
	card: ReviewCard,
	record: ReviewRecord | undefined,
	isRetry: boolean,
): { label: string; tone: "new" | "warn" | "accent" | "muted" } {
	if (isRetry) {
		return { label: "Retry", tone: "warn" };
	}

	// Never show past performance for newly generated cards (attemptedAt === 0).
	if (!hasPastPerformance(card)) {
		if (record && record.attempts > 0) {
			return record.streak > 0
				? { label: `Due · ${record.streak}x`, tone: "accent" }
				: { label: "Due again", tone: "warn" };
		}
		return { label: "New", tone: "new" };
	}

	const origin = classifyCardOrigin(card, record);
	const pct = clampConfidence(card.confidence);
	if (origin === "past-miss" && !card.selected.length && pct === undefined) return {label:"Skipped in lesson",tone:"muted"};
	if (pct === .5 && origin === "past-miss") return {label:"Missed · 50% recorded",tone:"warn"};

	if (origin === "high-confidence-miss") {
		return {
			label: pct !== undefined ? `Missed · ${Math.round(pct * 100)}% sure` : "High-confidence miss",
			tone: "warn",
		};
	}
	if (origin === "past-miss") {
		return {
			label: pct !== undefined ? `Missed · ${Math.round(pct * 100)}% sure` : "Missed before",
			tone: "warn",
		};
	}
	if (origin === "lapsed") {
		return { label: "Needs repair", tone: "warn" };
	}
	if (origin === "due-review" && record) {
		return { label: `Due · ${record.streak}x`, tone: "accent" };
	}
	if (pct === .5) return {label:"Check · 50% recorded",tone:"muted"};
	if (pct !== undefined && pct < 0.6) {
		return { label: `Check · ${Math.round(pct * 100)}% sure`, tone: "muted" };
	}
	return { label: "Review", tone: "muted" };
}

function CardIntroduction({card}: {card:ReviewCard}) {
	const flight = balloonLesson(card);
	if (flight) return <div className="study-flight">
		<Lake/>
		<Illustration kind="offline"/>
		<div><h3>{flight.title}</h3><p>{flight.cue}</p></div>
	</div>;
	if (card.modelGenerated) return <FieldNote kind="quest" title="Check the reasoning">
		Compare your work with the suggested key. Skip a card if the model got it wrong.
	</FieldNote>;
	return <FieldNote kind="review" title="Recall before you look">
		Explain the first step to yourself, then choose. Say “hint” if you get stuck.
	</FieldNote>;
}

export function Review({ cards, records, onGrade, command, practiceEarly = false }: ReviewProps) {
	const localRecordsRef = useRef<Record<string, ReviewRecord>>({});
	const [state, renderState] = useState<RoundState>(() =>
		buildRoundState(cards, records, Date.now(), 1, practiceEarly),
	);

	const stateRef = useRef(state);
	// A hint, grade and next-card command can all arrive before a paint.
	const setState = useCallback((next: RoundState) => {
		stateRef.current = next;
		renderState(next);
	}, []);
	// A double activation can arrive before React paints the next card.
	// Retries have their own queue entries, even when the card id repeats.
	const consumed = useRef<QueueEntry | null>(null);
	// A skipped model preview writes nothing to the ledger. Remember aid
	// within this activity so immediately recycling the key is practice.
	const previewed = useRef(new Map<string,{through:number; revealed:boolean}>());

	const cardsRef = useRef(cards);
	cardsRef.current = cards;

	const recordsRef = useRef(records);
	recordsRef.current = records;

	const onGradeRef = useRef(onGrade);
	onGradeRef.current = onGrade;

	const lastCommandIdRef = useRef<number | null>(null);

	// Sync only when cards become available from empty, clear out completely,
	// or switch to an entirely disjoint card deck — never clobber an active round
	// when parent updates `records` after `onGrade`.
	useEffect(() => {
		const current = stateRef.current;
		const validIds = new Set(cards.filter(isValidReviewCard).map((c) => c.id));
		if (validIds.size === 0) {
			if (current.phase !== "empty") {
				setState(buildRoundState([], recordsRef.current, Date.now(), current.roundNumber, false));
			}
			return;
		}
		if (current.phase === "empty") {
			const merged = mergeRecords(recordsRef.current, localRecordsRef.current);
			setState(buildRoundState(cards, merged, Date.now(), current.roundNumber, false));
			return;
		}
		if (current.phase === "active") {
			const overlaps = current.summaryOrder.some((id) => validIds.has(id));
			if (!overlaps) {
				const merged = mergeRecords(recordsRef.current, localRecordsRef.current);
				setState(buildRoundState(cards, merged, Date.now(), 1, false));
			}
		}
	}, [cards]);

	useEffect(() => {
		if (state.phase !== "caught-up" && state.phase !== "summary") return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const refresh = () => {
			clearTimeout(timer);
			const current = stateRef.current;
			if (current.phase !== "caught-up" && current.phase !== "summary") return;
			const now = Date.now();
			const merged = mergeRecords(records, localRecordsRef.current);
			const next = current.phase === "summary" ? { ...current } :
				buildRoundState(cards, merged, now, current.roundNumber, false);
			setState(next);
			const due = nextDueTimestamp(cards, merged, now);
			if (next.phase !== "active" && due !== null) {
				timer = setTimeout(refresh, Math.max(1, Math.min(60_000, due - now)));
			}
		};
		refresh();
		document.addEventListener("visibilitychange", refresh);
		window.addEventListener("pageshow", refresh);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", refresh);
			window.removeEventListener("pageshow", refresh);
		};
	}, [cards, records, state.phase]);

	const currentEntry = state.phase === "active" ? state.queue[0] ?? null : null;
	const currentCard = currentEntry?.card ?? null;
	const panel = useRef<HTMLElement>(null);
	useLayoutEffect(() => {
		const viewport = panel.current?.closest(".study-body");
		if (viewport) viewport.scrollTop = 0;
		if (viewport && (document.activeElement === document.body || panel.current?.contains(document.activeElement) ||
			document.activeElement === viewport.parentElement?.querySelector("header h2"))) {
			panel.current?.focus({preventScroll:true});
		}
	}, [currentEntry, state.phase]);
	useLayoutEffect(() => {
		const root = panel.current;
		if (!state.graded || !root) return;
		const next = root.querySelector<HTMLButtonElement>('[data-testid="review-next-btn"]');
		const feedback = root.querySelector<HTMLElement>(".study-review-feedback");
		const viewport = root.closest(".study-body");
		if (!feedback || !next) return;
		// Keep the explanation and its action together. When the explanation
		// alone fills the view, start there and let Tab move to the action.
		const long = viewport && next.getBoundingClientRect().bottom - feedback.getBoundingClientRect().top > viewport.clientHeight - 8;
		const target = long ? feedback : next;
		if (document.activeElement === document.body || root.contains(document.activeElement)) target.focus?.({preventScroll:true});
		target.scrollIntoView?.({block:long ? "start" : "nearest"});
	}, [state.graded]);
	const currentCorrectNorm = useMemo(
		() => (currentCard ? normalizeOptionIndices(currentCard.correct, currentCard.options.length) : []),
		[currentCard],
	);
	const isMulti = currentCorrectNorm.length > 1;

	const startNewRound = useCallback((allowEarlyPractice = false) => {
		const merged = mergeRecords(recordsRef.current, localRecordsRef.current);
		const nextRoundNumber = stateRef.current.phase === "caught-up"
			? stateRef.current.roundNumber
			: stateRef.current.roundNumber + 1;
		setState(buildRoundState(cardsRef.current, merged, Date.now(), nextRoundNumber, allowEarlyPractice));
	}, []);

	const saveGrade = useCallback((cur: RoundState, entry: QueueEntry, evaluation: GradeEvaluation): RoundState => {
		const card = entry.card;
		previewed.current.delete(card.id);
		const retriesUsed = cur.retriesByCardId[card.id] ?? 0;
		localRecordsRef.current = {
			...localRecordsRef.current,
			[card.id]: evaluation.record,
		};

		const restQueue = cur.queue.slice(1);
		const nextQueue = evaluation.shouldRetry
			? [
				entry,
				...insertRetryIntoQueue(restQueue, {
					card,
					isRetry: true,
					slotIndex: entry.slotIndex,
				}),
			]
			: cur.queue;

		const nextRetries = evaluation.shouldRetry
			? { ...cur.retriesByCardId, [card.id]: retriesUsed + 1 }
			: cur.retriesByCardId;

		const nextSlotOutcomes = [...cur.slotOutcomes];
		if (evaluation.isRecovery && evaluation.isCorrect) {
			nextSlotOutcomes[entry.slotIndex] = "repaired";
		} else if (!entry.isRetry) {
			nextSlotOutcomes[entry.slotIndex] = evaluation.isCorrect
				? (cur.hintsUsed > 0 ? "hint" : "clean")
				: "missed";
		}

		const prevSummary = cur.summaries[card.id];
		const nextSummary: CardRoundSummary = prevSummary
			? {
				...prevSummary,
				repaired: prevSummary.repaired || (entry.isRetry && evaluation.isCorrect),
				attemptsInRound: prevSummary.attemptsInRound + 1,
				pointsEarned: prevSummary.pointsEarned + evaluation.points,
				latestDue: evaluation.record.due,
			}
			: {
				card,
				firstTryCorrect: evaluation.isCorrect && !evaluation.isRecovery,
				usedHintOnFirstTry: cur.hintsUsed > 0,
				repaired: evaluation.isRecovery && evaluation.isCorrect,
				attemptsInRound: 1,
				pointsEarned: evaluation.points,
				latestDue: evaluation.record.due,
			};

		const cleanFirstTry = evaluation.isCorrect && !entry.isRetry && !evaluation.isRecovery && !cur.hintsUsed;
		const nextStreak = cleanFirstTry ? cur.currentStreak + 1 : 0;
		const nextBestStreak = Math.max(cur.bestStreak, nextStreak);

		onGradeRef.current(card.id, evaluation.record, evaluation.points);
		return {
			...cur,
			queue: nextQueue,
			slotOutcomes: nextSlotOutcomes,
			retriesByCardId: nextRetries,
			summaries: { ...cur.summaries, [card.id]: nextSummary },
			pointsTotal: cur.pointsTotal + evaluation.points,
			currentStreak: nextStreak,
			bestStreak: nextBestStreak,
			notice: null,
		};
	}, []);

	const commitGrade = useCallback((selectedIndices: number[], revealed: boolean) => {
		const cur = stateRef.current;
		const entry = cur.queue[0];
		if (cur.phase !== "active" || cur.graded || !entry) return;
		const card = entry.card;
		const aid = previewed.current.get(card.id);
		const now = Date.now();
		const assisted = !!aid && aid.through > now;
		const seenKey = assisted && aid.revealed;
		const hintsUsed = assisted && !seenKey ? Math.max(1,cur.hintsUsed) : cur.hintsUsed;
		const evaluation = gradeReviewAttempt({
			card, previousRecord: mergeRecords(recordsRef.current, localRecordsRef.current)[card.id],
			selected: selectedIndices, now, revealed,
			usedHint: hintsUsed > 0, isRetry: entry.isRetry || seenKey, earlyRound: cur.isBonusRound || seenKey,
			retriesUsed: cur.retriesByCardId[card.id] ?? 0, roundStreakBefore: cur.currentStreak,
		});
		const preview = {
			...cur, hintsUsed, graded: evaluation, notice: seenKey ? "You saw this key recently. This retry is for practice." : null,
			gradedSelected: revealed ? [] : normalizeOptionIndices(selectedIndices, card.options.length),
		};
		// The model key is a suggestion. Show the reasoning before committing
		// any points, schedule changes, retries or streaks for these cards.
		stateRef.current = preview;
		setState(card.modelGenerated ? preview : saveGrade(preview, entry, evaluation));
	}, [saveGrade]);

	const advanceCard = useCallback((skip = false, expected?: QueueEntry) => {
		let cur = stateRef.current;
		if (cur.phase === "summary") return;
		if (cur.phase === "caught-up") {
			startNewRound(true);
			return;
		}
		const entry = cur.queue[0];
		if (cur.phase !== "active" || !entry || consumed.current === entry || (expected && expected !== entry)) return;
		if (skip && entry.card.modelGenerated) {
			consumed.current = entry;
			if (cur.graded || cur.hintsUsed) {
				const seen = previewed.current.get(entry.card.id);
				previewed.current.set(entry.card.id, {
					through:Date.now()+10*60_000,
					revealed:!!cur.graded || !!(seen?.revealed && seen.through > Date.now()),
				});
			}
			const slotOutcomes = [...cur.slotOutcomes];
			if (!entry.isRetry) slotOutcomes[entry.slotIndex] = "skipped";
			cur = { ...cur, slotOutcomes, currentStreak: 0 };
		} else if (!cur.graded) {
			setState({
				...cur,
				notice: "Answer this card first, or say \"show answer\".",
			});
			return;
		} else {
			consumed.current = entry;
			if (entry.card.modelGenerated) cur = saveGrade(cur,entry,cur.graded);
		}

		const remaining = cur.queue.slice(1);
		setState({
			...cur,
			phase: remaining.length ? "active" : "summary",
			queue: remaining,
			selected: [],
			eliminated: [],
			hintsUsed: 0,
			hintMessage: null,
			hintExhausted: false,
			graded: null,
			gradedSelected: [],
			notice: null,
		});
	}, [startNewRound, saveGrade]);

	const requestHint = useCallback(() => {
		const cur = stateRef.current;
		if (cur.phase !== "active") return;
		const entry = cur.queue[0];
		if (!entry) return;
		if (cur.graded) {
			setState({
				...cur,
				notice: "Already graded — say \"next card\" to continue.",
			});
			return;
		}

		const hint = buildSafeHint(entry.card, cur.eliminated, cur.selected, cur.hintsUsed);
		const nextEliminated = hint.eliminatedIndex !== null && !cur.eliminated.includes(hint.eliminatedIndex)
			? [...cur.eliminated, hint.eliminatedIndex]
			: cur.eliminated;
		const nextSelected = hint.eliminatedIndex !== null
			? cur.selected.filter((idx) => idx !== hint.eliminatedIndex)
			: cur.selected;

		setState({
			...cur,
			eliminated: nextEliminated,
			selected: nextSelected,
			hintsUsed: cur.hintsUsed + 1,
			hintMessage: hint.message,
			hintExhausted: hint.exhausted,
			notice: null,
		});
	}, []);

	const revealAnswer = useCallback(() => {
		const cur = stateRef.current;
		if (cur.phase !== "active") return;
		if (cur.graded) {
			setState({
				...cur,
				notice: "Answer already shown — say \"next card\" to continue.",
			});
			return;
		}
		commitGrade([], true);
	}, [commitGrade]);

	const handleOptionClick = useCallback((index: number) => {
		const cur = stateRef.current;
		if (cur.phase !== "active" || cur.graded) return;
		const entry = cur.queue[0];
		if (!entry) return;
		if (cur.eliminated.includes(index)) return;

		const multi = normalizeOptionIndices(entry.card.correct, entry.card.options.length).length > 1;
		if (!multi) {
			commitGrade([index], false);
			return;
		}

		const exists = cur.selected.includes(index);
		const nextSelected = exists
			? cur.selected.filter((i) => i !== index)
			: normalizeOptionIndices([...cur.selected, index], entry.card.options.length);
		setState({
			...cur,
			selected: nextSelected,
			notice: null,
		});
	}, [commitGrade]);

	const submitStaged = useCallback(() => {
		const cur = stateRef.current;
		if (cur.phase !== "active" || cur.graded) return;
		if (cur.selected.length === 0) {
			setState({
				...cur,
				notice: "Pick an option first.",
			});
			return;
		}
		commitGrade(cur.selected, false);
	}, [commitGrade]);

	const handleCommand = useCallback((text: string) => {
		const cur = stateRef.current;
		const entry = cur.phase === "active" ? cur.queue[0] ?? null : null;
		const optionCount = entry?.card.options.length ?? 0;
		const multi = entry
			? normalizeOptionIndices(entry.card.correct, entry.card.options.length).length > 1
			: false;

		const action = parseReviewCommand(text, optionCount, multi);

		if (cur.phase === "summary" || cur.phase === "caught-up") {
			if (action.type === "newRound" || action.type === "next") {
				startNewRound(cur.phase === "caught-up" || dueCards(cardsRef.current, mergeRecords(recordsRef.current, localRecordsRef.current), Date.now()).length === 0);
			}
			return;
		}

		if (cur.phase !== "active" || !entry) return;

		if (!cur.graded && (action.type === "answer" || action.type === "toggle") &&
			ambiguousSpokenNumber(text,entry.card.options,action.indices)) {
			setState({...cur,notice:"That could be a value or an option number. Say the letter, or say “option four”."});
			return;
		}
		if (!cur.graded && !multi && (action.type === "answer" || action.type === "toggle") && action.indices.length > 1) {
			setState({ ...cur, notice: "This card has one answer — choose a single option." });
			return;
		}
		if (!cur.graded && (action.type === "answer" || (action.type === "toggle" && !action.remove)) &&
			action.indices.some(index => cur.eliminated.includes(index))) {
			setState({ ...cur, notice: "That choice was crossed out by the hint. Choose a remaining option." });
			return;
		}

		switch (action.type) {
			case "skip": {
				if (entry.card.modelGenerated) advanceCard(true);
				else setState({ ...cur, notice: "Skip is available in model quests." });
				return;
			}
			case "next": {
				advanceCard();
				return;
			}
			case "newRound": {
				setState({...cur,notice:"Finish this round first. Say “next card” after each answer."});
				return;
			}
			case "hint": {
				requestHint();
				return;
			}
			case "reveal": {
				revealAnswer();
				return;
			}
			case "clear": {
				if (cur.graded) return;
				setState({ ...cur, selected: [], notice: "Cleared selection." });
				return;
			}
			case "submit": {
				if (cur.graded) {
					if (entry.card.modelGenerated) {
						setState({ ...cur, notice: "Say “next card” to save or “skip card” to discard." });
					} else advanceCard();
					return;
				}
				submitStaged();
				return;
			}
			case "toggle": {
				if (cur.graded) {
					setState({ ...cur, notice: "Already graded — say \"next card\" to continue." });
					return;
				}
				if (!multi && !action.remove) {
					commitGrade(action.indices, false);
					return;
				}
				const nextSet = new Set(cur.selected);
				for (const idx of action.indices) {
					if (action.remove) nextSet.delete(idx);
					else nextSet.add(idx);
				}
				const nextSelected = normalizeOptionIndices([...nextSet], optionCount);
				setState({
					...cur,
					selected: nextSelected,
					notice: nextSelected.length > 0
						? `Selected ${formatOptionLetters(nextSelected)} — say another option or "submit".`
						: "Selection cleared.",
				});
				return;
			}
			case "answer": {
				if (cur.graded) {
					setState({ ...cur, notice: "Already graded — say \"next card\" to continue." });
					return;
				}
				if (action.autoSubmit) {
					commitGrade(action.indices, false);
					return;
				}
				// Multi-select card with a single spoken letter: stage/toggle without premature grading.
				const nextSet = new Set(cur.selected);
				for (const idx of action.indices) {
					if (nextSet.has(idx)) nextSet.delete(idx);
					else nextSet.add(idx);
				}
				const nextSelected = normalizeOptionIndices([...nextSet], optionCount);
				setState({
					...cur,
					selected: nextSelected,
					notice: nextSelected.length > 0
						? `Selected ${formatOptionLetters(nextSelected)} — say another option or "submit".`
						: "Selection cleared.",
				});
				return;
			}
			case "invalidOption": {
				setState({
					...cur,
					notice: `Only options A–${action.maxLetter} are available.`,
				});
				return;
			}
			case "unrecognized": {
				setState({
					...cur,
					notice: cur.graded
						? "Say \"next card\" to continue."
						: multi
							? "Say options like \"A and C\", \"submit answer A and C\", \"hint\", or \"show answer\"."
							: "Say a letter like \"C\", \"answer C\", \"hint\", or \"show answer\".",
				});
			}
		}
	}, [advanceCard, commitGrade, requestHint, revealAnswer, startNewRound, submitStaged]);

	useEffect(() => {
		if (!command) return;
		if (command.id === lastCommandIdRef.current) return;
		lastCommandIdRef.current = command.id;
		handleCommand(command.text);
	}, [command, handleCommand]);

	// Scoped keyboard support when focus is inside the review sidecar (never global window).
	const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLElement>) => {
		if (event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing || event.repeat) return;
		const target = event.target as HTMLElement | null;
		if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
			return;
		}
		const key = event.key.toLowerCase();
		const cur = stateRef.current;
		if (key === "enter" && target?.closest("button, a, select, summary")) return;

		if (cur.phase === "summary" || cur.phase === "caught-up") {
			if (key === "enter") {
				event.preventDefault();
				startNewRound(true);
			}
			return;
		}

		if (cur.phase !== "active") return;
		const entry = cur.queue[0];
		if (!entry) return;

		if (key === "enter") {
			if (cur.graded) {
				event.preventDefault();
				advanceCard();
			} else if (cur.selected.length > 0) {
				event.preventDefault();
				submitStaged();
			}
			return;
		}

		if (cur.graded) return;

		if (key === "h" && entry.card.options.length < 8) {
			event.preventDefault();
			requestHint();
			return;
		}
		if (key === "r" && entry.card.options.length < 18) {
			event.preventDefault();
			revealAnswer();
			return;
		}

		let idx = -1;
		if (/^[a-z]$/.test(key)) {
			idx = key.charCodeAt(0) - 97;
		} else if (/^[1-9]$/.test(key)) {
			idx = Number(key) - 1;
		}
		if (idx >= 0 && idx < entry.card.options.length && !cur.eliminated.includes(idx)) {
			event.preventDefault();
			handleOptionClick(idx);
		}
	}, [advanceCard, handleOptionClick, requestHint, revealAnswer, startNewRound, submitStaged]);

	const mergedRecords = mergeRecords(records, localRecordsRef.current);

	// ─── Empty state ─────────────────────────────────────────────────────────
	if (state.phase === "empty") {
		return (
			<section className="study-review" data-testid="study-review" data-phase="empty">
				<div className="study-review-card study-review-state">
					<Sparkles aria-hidden="true" className="study-review-state-icon" />
					<h2 className="study-review-state-title">No review cards yet</h2>
					<p className="study-review-state-copy">
						Answer questions in a lesson or generate practice cards to start spaced retrieval.
					</p>
				</div>
			</section>
		);
	}

	// ─── Caught-up state ─────────────────────────────────────────────────────
	if (state.phase === "caught-up") {
		const now = Date.now();
		const nextDue = nextDueTimestamp(cards, mergedRecords, now);
		const validCount = cards.filter(isValidReviewCard).length;
		return (
			<section
				ref={panel}
				className="study-review"
				data-testid="study-review"
				data-phase="caught-up"
				tabIndex={-1}
				onKeyDown={handleKeyDown}
			>
				<div className="study-review-card study-review-state">
					<Illustration kind="review"/>
					<h2 className="study-review-state-title">All caught up</h2>
					<p className="study-review-state-copy">
						{validCount} {validCount === 1 ? "card" : "cards"} scheduled.
						{nextDue !== null ? ` Next due in ${formatDurationCompact(nextDue - now)}.` : ""}
					</p>
					<button
						type="button"
						className="study-review-btn study-review-btn-primary"
						onClick={() => startNewRound(true)}
					>
						<RotateCcw aria-hidden="true" className="study-review-btn-icon" />
						Practice early
					</button>
					<p className="study-review-voice-cue">Say “next round” to practice early. Early rounds earn no extra XP.</p>
				</div>
			</section>
		);
	}

	// ─── Round complete summary ──────────────────────────────────────────────
	if (state.phase === "summary") {
		const now = Date.now();
		const orderedSummaries = state.summaryOrder
			.map((id) => state.summaries[id])
			.filter((s): s is CardRoundSummary => Boolean(s));
		const totalUnique = orderedSummaries.length;
		const modelQuest = cards.some(card => card.modelGenerated);
		const skipped = state.slotOutcomes.filter(slot => slot === "skipped").length;
		const firstTryHits = orderedSummaries.filter((s) => s.firstTryCorrect).length;
		const hinted = orderedSummaries.filter((s) => s.firstTryCorrect && s.usedHintOnFirstTry).length;
		const firstTryPct = totalUnique > 0 ? Math.round((firstTryHits / totalUnique) * 100) : 0;
		const missedCount = orderedSummaries.filter((s) => !s.firstTryCorrect).length;
		const repairedCount = orderedSummaries.filter((s) => !s.firstTryCorrect && s.repaired).length;
		const remainingDue = dueCards(cards, mergedRecords, now).length;
		const nextDue = nextDueTimestamp(cards, mergedRecords, now);

		return (
			<section
				ref={panel}
				className="study-review"
				data-testid="study-review"
				data-phase="summary"
				tabIndex={-1}
				onKeyDown={handleKeyDown}
			>
				<div className="study-review-card study-review-summary">
					<Illustration kind={modelQuest ? "quest" : balloonLesson(cards[0]) ? "offline" : "review"}/>
					<div className="study-review-summary-head">
						<span className="study-review-pill study-review-pill-accent">
							{state.isBonusRound ? "Early practice complete" : `Round ${state.roundNumber} complete`}
						</span>
						<span className="study-review-score-total" data-testid="review-round-points">
							+{state.pointsTotal} pts
						</span>
					</div>

					<div className="study-review-metrics" role="list" aria-label="Round results">
						<div className="study-review-metric" role="listitem">
							<span className="study-review-metric-val" data-testid="review-accuracy">
								{totalUnique ? firstTryHits + "/" + totalUnique : "—"}
							</span>
							<span className="study-review-metric-label">{modelQuest ? "Model matches" : "First-try"}{totalUnique > 0 && " (" + firstTryPct + "%)"}</span>
						</div>
						<div className="study-review-metric" role="listitem">
							<span className="study-review-metric-val">{state.bestStreak}</span>
							<span className="study-review-metric-label">Best streak</span>
						</div>
						<div className="study-review-metric" role="listitem">
							<span className="study-review-metric-val">
								{missedCount > 0 ? `${repairedCount}/${missedCount}` : "0"}
							</span>
							<span className="study-review-metric-label">{modelQuest ? "Retry matches" : "Right on retry"}</span>
						</div>
					</div>

					{hinted > 0 && <p className="study-review-caught-note">First attempts include {hinted} with a hint.</p>}
					{skipped > 0 && <p className="study-review-caught-note">{skipped} skipped this round. No score saved for those cards.</p>}
					<ul className="study-review-recap" aria-label="Card breakdown">
						{orderedSummaries.map((item) => {
							const statusClass = item.firstTryCorrect
								? (item.usedHintOnFirstTry ? "hint" : "clean")
								: item.repaired
									? "repaired"
									: "missed";
							const labels = item.card.modelGenerated
								? {hint:"Match with hint", clean:"Match", repaired:"Retry match", missed:"Review again"}
								: {hint:"Hint", clean:"Clean", repaired:"Right on retry", missed:"Review again"};
							return (
								<li key={item.card.id} className="study-review-recap-row">
									<span className={`study-review-dot study-review-dot-${statusClass}`} aria-hidden="true" />
									<span className="study-review-recap-lesson">{balloonLesson(item.card)?.title || item.card.topic || item.card.lesson || "Review card"}</span>
									<span className="study-review-recap-meta">
										{labels[statusClass]} · {item.latestDue > now ? "in " + formatDurationCompact(item.latestDue - now) : "Due now"}
									</span>
								</li>
							);
						})}
					</ul>

					<div className="study-review-summary-actions">
						{remainingDue > 0 ? (
							<button
								type="button"
								className="study-review-btn study-review-btn-primary"
								onClick={() => startNewRound(false)}
							>
								Next round ({remainingDue} due)
								<ArrowRight aria-hidden="true" className="study-review-btn-icon" />
							</button>
						) : (
							<>
								<p className="study-review-caught-note">
									All due cards reviewed.
									{nextDue !== null ? ` Next due in ${formatDurationCompact(nextDue - now)}.` : ""}
								</p>
								<button
									type="button"
									className="study-review-btn study-review-btn-secondary"
									onClick={() => startNewRound(true)}
								>
									<RotateCcw aria-hidden="true" className="study-review-btn-icon" />
									Practice early
								</button>
							</>
						)}
					</div>

					<p className="study-review-voice-cue">
						{remainingDue > 0
							? "Say \"next round\" or \"next card\" to keep going"
							: "Say “next round” to practice early without extra XP"}
					</p>
				</div>
			</section>
		);
	}

	// ─── Active card view ────────────────────────────────────────────────────
	if (!currentEntry || !currentCard) return null;

	const cardRecord = mergedRecords[currentCard.id];
	const originBadge = state.isBonusRound && !currentEntry.isRetry
		? { label: "Early practice", tone: "muted" }
		: originBadgeForCard(currentCard, cardRecord, currentEntry.isRetry);
	const isGraded = state.graded !== null;
	const modelQuest = currentCard.modelGenerated;
	const flight = balloonLesson(currentCard);
	const firstPicked = state.gradedSelected[0];
	const correctSet = new Set(currentCorrectNorm);
	const gradedSelectedSet = new Set(state.gradedSelected);
	const retriesRemaining = state.queue.filter((q) => q.isRetry).length;
	const completedSlots = state.slotOutcomes.filter((o) => o !== "pending").length;
	const displayCardNum = currentEntry.isRetry
		? state.initialCount
		: Math.min(state.initialCount, completedSlots + (isGraded && !modelQuest ? 0 : 1));

	return (
		<section
			ref={panel}
			className="study-review"
			data-testid="study-review"
			data-phase="active"
			data-graded={isGraded ? "true" : "false"}
			tabIndex={-1}
			onKeyDown={handleKeyDown}
		>
			<CardIntroduction card={currentCard}/>
			<div className="study-review-hud" aria-label="Round progress">
				<div className="study-review-pips" role="list" aria-label="Round cards">
					{state.slotOutcomes.map((outcome, i) => {
						const isCurrent = i === currentEntry.slotIndex;
						return (
							<span
								key={i}
								role="listitem"
								className={`study-review-pip study-review-pip-${outcome}${isCurrent ? " study-review-pip-current" : ""}`}
								aria-label={`Card ${i + 1}: ${outcome}`}
							/>
						);
					})}
				</div>
				<div className="study-review-hud-stats">
					<span className="study-review-counter" data-testid="review-counter">
						{currentEntry.isRetry ? "Retry" : `${displayCardNum}/${state.initialCount}`}
					</span>
					{retriesRemaining > 0 && !currentEntry.isRetry && (
						<span className="study-review-retry-count" title="Missed cards queued for retry">
							+{retriesRemaining}
						</span>
					)}
					{state.currentStreak >= 2 && (
						<span className="study-review-streak" data-testid="review-streak" title="Clean first-try streak">
							<Flame aria-hidden="true" className="study-review-streak-icon" />
							{state.currentStreak}
						</span>
					)}
					<span className="study-review-points" data-testid="review-points">
						{state.pointsTotal} pts
					</span>
				</div>
			</div>

			{/* Active question card */}
			<article className="study-review-card" data-testid="review-card" data-card-id={currentCard.id}>
				<div className="study-review-meta">
					<span className="study-review-lesson" title={currentCard.lesson}>
						{currentCard.lesson || "Review"}
					</span>
					{!isGraded && <span
						className={`study-review-pill study-review-pill-${originBadge.tone}`}
						data-testid="review-origin-badge"
					>
						{originBadge.label}
					</span>}
				</div>

				<div className="study-review-question" data-testid="review-question">
					<PathText text={currentCard.question} />
				</div>

				{isMulti && (
					<div className="study-review-multi-cue">
						Select all that apply
					</div>
				)}

				<div
					className="study-review-options"
					role="group"
					aria-label="Answer choices"
				>
					{currentCard.options.map((optionText, index) => {
						const letter = optionLetter(index);
						const isEliminated = !isGraded && state.eliminated.includes(index);
						const isPickedBeforeGrade = !isGraded && state.selected.includes(index);

						let optionState: "idle" | "selected" | "eliminated" | "correct-picked" | "correct-missed" | "wrong-picked" | "neutral" = "idle";
						if (modelQuest && isGraded) {
							optionState = correctSet.has(index) ? "selected" : gradedSelectedSet.has(index) ? "idle" : "neutral";
						} else if (isGraded) {
							const isCorrectOpt = correctSet.has(index);
							const wasPicked = gradedSelectedSet.has(index);
							if (isCorrectOpt && wasPicked) optionState = "correct-picked";
							else if (isCorrectOpt) optionState = "correct-missed";
							else if (wasPicked) optionState = "wrong-picked";
							else optionState = "neutral";
						} else if (isEliminated) {
							optionState = "eliminated";
						} else if (isPickedBeforeGrade) {
							optionState = "selected";
						}

						return (
							<button
								key={index}
								type="button"
								disabled={isGraded || isEliminated}
								aria-pressed={isMulti && !isGraded ? isPickedBeforeGrade : undefined}
								className={`study-review-option study-review-option-${optionState}`}
								data-testid={`review-option-${letter}`}
								data-option-state={optionState}
								onClick={() => handleOptionClick(index)}
							>
								<span
									className={`study-review-keycap${isMulti ? " study-review-keycap-multi" : ""}`}
									aria-hidden="true"
								>
									{optionState === "correct-picked" || optionState === "correct-missed" ? (
										<Check className="study-review-keycap-icon" />
									) : optionState === "wrong-picked" ? (
										<XCircle className="study-review-keycap-icon" />
									) : (
										letter
									)}
								</span>
								<span className="study-review-option-body">
									<PathText text={optionText} />
								</span>
								{modelQuest && isGraded && (correctSet.has(index) || gradedSelectedSet.has(index)) && (
									<span className="study-review-option-tag">
										{correctSet.has(index) ? (gradedSelectedSet.has(index) ? "Both" : "Model") : "You"}
									</span>
								)}
								{optionState === "eliminated" && (
									<span className="study-review-option-tag">Ruled out</span>
								)}
								{optionState === "correct-missed" && (
									<span className="study-review-option-tag study-review-option-tag-ok">Correct</span>
								)}
								{optionState === "wrong-picked" && (
									<span className="study-review-option-tag study-review-option-tag-err">Picked</span>
								)}
							</button>
						);
					})}
				</div>

				{/* Progressive zero-spoiler hint banner (only before grading) */}
				{!isGraded && state.hintMessage && (
					<div className="study-review-hint-box" data-testid="review-hint" role="note">
						<Lightbulb aria-hidden="true" className="study-review-hint-icon" />
						<span>{state.hintMessage}</span>
					</div>
				)}

				{/* Graded feedback + explanation (strictly never rendered before grading) */}
				{isGraded && state.graded && (
					<div
						className={modelQuest ? "study-review-feedback" : `study-review-feedback study-review-feedback-${state.graded.outcome}`}
						data-testid="review-feedback"
						tabIndex={-1}
						role="status"
						aria-live="polite"
					>
						<div className="study-review-feedback-head">
							<span className="study-review-feedback-title">
								{modelQuest ? (
									<Sparkles aria-hidden="true" className="study-review-feedback-icon" />
								) : state.graded.isCorrect ? (
									<CheckCircle2 aria-hidden="true" className="study-review-feedback-icon" />
								) : state.graded.outcome === "revealed" ? (
									<Eye aria-hidden="true" className="study-review-feedback-icon" />
								) : (
									<XCircle aria-hidden="true" className="study-review-feedback-icon" />
								)}
								{state.graded.feedbackTitle}
							</span>
							<span className="study-review-feedback-pts" data-testid="review-feedback-points">
								{modelQuest && "Preview "}
								{state.graded.points > 0 ? `+${state.graded.points} pts` : "0 pts"}
							</span>
						</div>

						{state.graded.bonusReason && state.graded.bonusPoints > 0 && (
							<div className="study-review-bonus">
								+{state.graded.bonusPoints} bonus · {state.graded.bonusReason}
							</div>
						)}

						<p className="study-review-feedback-detail">{state.graded.feedbackDetail}</p>
						{hasPastPerformance(currentCard) && <p className="study-review-source">Scored against the saved lesson key.</p>}

						{currentCard.explanation.trim().length > 0 && (
							<div className="study-review-explanation" data-testid="review-explanation">
								{flight && <BalloonWork lesson={flight} picked={firstPicked === undefined ? undefined : currentCard.options[firstPicked]}/>}
								<PathText text={currentCard.explanation} />
							</div>
						)}
					</div>
				)}

				{/* Actions */}
				<div className="study-review-actions">
					{!isGraded ? (
						<>
							{isMulti && (
								<button
									type="button"
									className="study-review-btn study-review-btn-primary"
									disabled={state.selected.length === 0}
									data-testid="review-submit"
									onClick={submitStaged}
								>
									{state.selected.length > 0
										? `Check ${formatOptionLetters(state.selected)}`
										: "Check answer"}
								</button>
							)}
							<div className="study-review-actions-secondary">
								<button
									type="button"
									className="study-review-btn study-review-btn-ghost"
									disabled={state.hintExhausted}
									data-testid="review-hint-btn"
									onClick={requestHint}
								>
									<Lightbulb aria-hidden="true" className="study-review-btn-icon" />
									{state.hintsUsed > 0 ? "Another hint" : "Hint"}
								</button>
								<button
									type="button"
									className="study-review-btn study-review-btn-ghost"
									data-testid="review-reveal-btn"
									onClick={revealAnswer}
								>
									<Eye aria-hidden="true" className="study-review-btn-icon" />
									Show answer
								</button>
							</div>
						</>
					) : (
						<button
							type="button"
							className="study-review-btn study-review-btn-primary"
							data-testid="review-next-btn"
							onClick={() => advanceCard(false, currentEntry)}
						>
							{modelQuest ? (state.queue.length > 1 || state.graded?.shouldRetry ? "Save and continue" : "Save and finish") :
								state.queue.length <= 1 ? "Finish round" : "Next card"}
							<ArrowRight aria-hidden="true" className="study-review-btn-icon" />
						</button>
					)}
					{modelQuest && <button type="button" className="study-review-btn study-review-btn-ghost"
						data-testid="review-skip-btn" onClick={() => advanceCard(true,currentEntry)}>Skip card</button>}
				</div>
			</article>

			{/* Live voice status / contextual command hint */}
			{state.notice && (
				<div className="study-review-notice" data-testid="review-notice" role="status" aria-live="polite">
					{state.notice}
				</div>
			)}

			<p className="study-review-voice-cue">
				{modelQuest && isGraded ? "Say “next card” to save or “skip card” to discard this attempt." : isGraded
					? "Say \"next card\""
					: isMulti
						? "Say \"A and C\", \"submit answer A and C\", \"hint\", or \"show answer\""
						: "Say \"C\", \"answer C\", \"hint\", or \"show answer\""}
			</p>
		</section>
	);
}
