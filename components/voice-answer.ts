import { useEffect, useRef, type RefObject } from "react";
import {
	buildAnswer, CONFIDENCE_STOPS, displayedOptionLetter, emptyDockSelection, optionLetterAt,
	toggleOption, toolQuestionKind, type AnswerRequest, type DockSelection, type QuestionData, type SelectMode,
} from "@/src/core";
import { finishDictation, isDictationActive } from "./dictation";
import { nearestConfidenceIndex } from "./confidence-rail";
import { isInteractionScopeEligible } from "./plugin-input-focus";
import { useOptionalInteractionLayers } from "./interaction-layers";
import type { QuestionDockProps } from "./question-dock";
import type { useLearnerImageClipboard } from "./learner-image-clipboard";
import type { VoiceAction } from "./voice-commands";

type Inputs = Pick<QuestionDockProps, "toolName" | "active" | "dictationClaim" | "compactionRunning" |
	"preparing" | "hasPendingInput" | "onSubmit" | "onPrepareSubmission" | "onSaveDraft"> & {
	qd: QuestionData;
	rootRef: RefObject<HTMLElement | null>;
	edit: { waiting: RefObject<boolean> };
	clipboard: ReturnType<typeof useLearnerImageClipboard>;
	thinkingTextRef: RefObject<string>;
	answerTextRef: RefObject<string>;
	sel: DockSelection;
	other: string;
	confidence: number;
	selectMode: SelectMode;
	setSel: (selection: DockSelection) => void;
	setOther: (text: string) => void;
	setConfidence: (value: number) => void;
	setScrollRequest: (request: { target: number | "confidence" }) => void;
	setKbdIdx: (index: number | null) => void;
};

// Voice commands and native controls share a ref-first draft, including while
// final speech and attachment preparation outlive the initiating render.
export function useVoiceAnswer({
	qd, toolName, active, dictationClaim, compactionRunning, preparing, hasPendingInput,
	onSubmit, onPrepareSubmission, onSaveDraft, rootRef, edit, clipboard, thinkingTextRef,
	answerTextRef, sel, other, confidence, selectMode, setSel, setOther, setConfidence, setScrollRequest, setKbdIdx,
}: Inputs) {
	const controller = useOptionalInteractionLayers();
	const kind = toolQuestionKind(toolName);
	const formValues = useRef({ sel, other, confidence });
	const applySelection = (updater: DockSelection | ((prev: DockSelection) => DockSelection)): DockSelection => {
		const next = typeof updater === "function" ? updater(formValues.current.sel) : updater;
		formValues.current = { ...formValues.current, sel: next };
		setSel(next);
		return next;
	};
	const applyConfidence = (percent: number) => {
		formValues.current = { ...formValues.current, confidence: percent };
		setConfidence(percent);
	};
	const confidenceError = (percent: number) => {
		if (kind !== "quiz") return "This question doesn’t take a confidence rating.";
		if (!Number.isInteger(percent) || percent < 0 || percent > 100) return "Say a whole percentage from 0 to 100.";
	};
	const applyOther = (value: string) => {
		formValues.current = { ...formValues.current, other: value };
		setOther(value);
	};
	const optionLetter = (index: number) =>
		displayedOptionLetter(qd.optionOrder, index + 1) ??
		(qd.options.length <= 26 ? optionLetterAt(index + 1) : undefined);
	const isValidSelectQuestion = qd.mode !== "text" && qd.options.length > 0;

	const currentQuestion = useRef(qd); currentQuestion.current = qd;
	const mounted = useRef(true);
	useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
	const choiceSubmitPendingRef = useRef(false);
	const latestProps = useRef({
		active,
		dictationClaim,
		compactionRunning,
		preparing,
		hasPendingInput,
		onSubmit,
		onPrepareSubmission,
		onSaveDraft,
	});
	latestProps.current = {
		active,
		dictationClaim,
		compactionRunning,
		preparing,
		hasPendingInput,
		onSubmit,
		onPrepareSubmission,
		onSaveDraft,
	};
	const canSubmitSelection = (selection: DockSelection, otherValue: string): boolean =>
		qd.mode === "text"
			? answerTextRef.current.trim().length > 0 || clipboard.images.length > 0
			: selection.dontKnow || (selection.otherSelected && otherValue.trim().length > 0) || selection.selected.size > 0;
	const canSubmitNow = (): boolean =>
		canSubmitSelection(formValues.current.sel, formValues.current.other) ||
		latestProps.current.hasPendingInput?.(currentQuestion.current) === true;
	type VoiceSelection = { sel: DockSelection; confidence: number };
	const captureRequest = (override?: VoiceSelection): AnswerRequest => {
		const { sel: chosen, confidence: percent } = override ?? formValues.current;
		const { other: liveOther } = formValues.current;
		const orderedIndices = [...chosen.selected].sort((a, b) => a - b);
		const req: AnswerRequest = {
			dontKnow: chosen.dontKnow,
			values: orderedIndices.map((i) => qd.options[i]!.value),
			other: chosen.otherSelected ? liveOther : undefined,
			text: qd.mode === "text" ? answerTextRef.current : undefined,
			thinking: qd.mode !== "text" ? thinkingTextRef.current.trim() || undefined : undefined,
			// Always sent on quiz answers (owner: 50 must mean 50, never
			// "untouched"); buildAnswer drops it on "I don't know".
			confidence: kind === "quiz" ? percent : undefined,
		};
		// Snapshot before optimistic submission unmounts the form. Ref values
		// include the dictation finals that just landed, unlike stale closures.
		latestProps.current.onSaveDraft?.({
			selection: { ...chosen, selected: new Set(chosen.selected) },
			thinking: thinkingTextRef.current,
			other: liveOther,
			text: answerTextRef.current,
			confidenceIndex: nearestConfidenceIndex(percent),
			...(!CONFIDENCE_STOPS.includes(percent) ? { confidencePercent: percent } : {}),
		});
		return req;
	};
	const doSubmit = (selOverride?: VoiceSelection) => {
		const { compactionRunning: compacting, preparing: prep, onSubmit: deliver } = latestProps.current;
		if (!mounted.current || currentQuestion.current !== qd || compacting || prep || edit.waiting.current) return;
		if (selOverride) {
			if (!canSubmitSelection(selOverride.sel, formValues.current.other)) return;
		} else if (!canSubmitNow()) {
			return;
		}
		deliver(buildAnswer(qd, captureRequest(selOverride), toolName));
	};
	const submitNow = (selOverride?: VoiceSelection) => {
		const { compactionRunning: compacting, preparing: prep, onPrepareSubmission: prepare } = latestProps.current;
		if (compacting || prep || edit.waiting.current) return;
		if (selOverride) {
			if (!canSubmitSelection(selOverride.sel, formValues.current.other)) return;
		} else if (!canSubmitNow()) {
			return;
		}
		if (prepare) {
			let usedOverride = false;
			prepare({
				question: qd,
				isCurrent: () => !edit.waiting.current && mounted.current && currentQuestion.current === qd && isInteractionScopeEligible(rootRef.current, controller),
				capture: () => {
					const override = !usedOverride ? selOverride : undefined;
					usedOverride = true;
					return captureRequest(override);
				},
				captureImages: clipboard.capture,
			});
			return;
		}
		/* FINISH DICTATION FIRST (owner, 2026-10-01): Enter may arrive while
		 * a run is live with reasoning still in Deepgram's hands. Stop the
		 * run, let the last finals land in the target field, and only then
		 * build the answer — the spoken reasoning is never lost to a
		 * forgotten stop. The field values below come from the REF mirrors
		 * because the flush lands via setState after an await. */
		if (!isDictationActive()) {
			doSubmit(selOverride);
			return;
		}
		// The recorder already displays the failure. Keep the answer editable.
		void finishDictation().then(() => doSubmit(selOverride), () => {});
	};
	const submit = () => {
		if (choiceSubmitPendingRef.current) return;
		submitNow();
	};
	const submitChoice = (indices: number[] | undefined, percent?: number): string | undefined => {
		if (!mounted.current || currentQuestion.current !== qd || !isValidSelectQuestion) {
			return "Choice submission isn’t available for this question.";
		}
		const { active: isActive, dictationClaim: claimed, compactionRunning: compacting, preparing: prep } = latestProps.current;
		if (isActive === false) return "Open the question before submitting.";
		if (!claimed) return "Choice submission isn’t available right now.";
		if (compacting) return "Wait for compaction to finish before submitting.";
		if (prep || choiceSubmitPendingRef.current) return "Submission is already in progress.";
		if (edit.waiting.current) return "Wait for the edit or say “cancel” first.";
		if (!isInteractionScopeEligible(rootRef.current, controller)) return "This question isn’t active right now.";
		if (percent !== undefined) {
			const error = confidenceError(percent);
			if (error) return error;
			if (indices === undefined) indices = [...formValues.current.sel.selected];
		}
		if (!Array.isArray(indices) || indices.length === 0) return "Choose an option first.";
		const unique: number[] = [];
		for (const idx of indices) {
			if (!Number.isInteger(idx) || idx < 0 || idx >= qd.options.length || !qd.options[idx]) {
				return "That option isn’t on this question.";
			}
			if (!unique.includes(idx)) unique.push(idx);
		}
		if (selectMode === "single-select" && unique.length !== 1) {
			return "This question only accepts one option.";
		}
		const nextSel: DockSelection = {
			selected: new Set(unique),
			otherSelected: false,
			dontKnow: false,
		};
		// Validate both fields before mutating either. Keep them together
		// through mic shutdown, plugin preparation and the draft snapshot.
		if (percent !== undefined) applyConfidence(percent);
		applySelection(nextSel);
		setScrollRequest({ target: unique[unique.length - 1]! });
		const selection = { sel: nextSel, confidence: formValues.current.confidence };
		choiceSubmitPendingRef.current = true;
		// VoiceField cancels capture synchronously right after an accepted
		// return, so defer the native submit to a microtask where dictation is
		// already closed and no trailing speech can ride along.
		queueMicrotask(() => {
			choiceSubmitPendingRef.current = false;
			const { active: stillActive, dictationClaim: stillClaimed, compactionRunning: stillCompacting, preparing: stillPrep } = latestProps.current;
			if (
				!mounted.current ||
				currentQuestion.current !== qd ||
				stillActive === false ||
				!stillClaimed ||
				stillCompacting ||
				stillPrep ||
				!isInteractionScopeEligible(rootRef.current, controller)
			) {
				return;
			}
			submitNow(selection);
		});
		return undefined;
	};

	const onAction = (action: VoiceAction) => {
		if (qd.mode === "text") return;
		if (action.type === "choose") {
			const targets = action.indices?.length ? action.indices : [action.index];
			if (targets.some((idx) => !Number.isInteger(idx) || idx < 0 || !qd.options[idx])) {
				return "That option isn’t on this question.";
			}
			if (!action.remove && selectMode === "single-select" && targets.length > 1) {
				return "This question only accepts one option.";
			}
			if (action.confidence !== undefined) {
				const error = confidenceError(action.confidence);
				if (error) return error;
				applyConfidence(action.confidence);
			}
			applySelection(prev => {
				let next = prev;
				for (const idx of targets) {
					if (next.selected.has(idx) !== action.remove) continue;
					if (action.remove && selectMode === "single-select") next = emptyDockSelection();
					else next = toggleOption(selectMode, next, idx);
				}
				return next;
			});
			const index = targets[targets.length - 1]!;
			setKbdIdx(index);
			setScrollRequest({ target: index });
			const labels = targets.map((idx) => optionLetter(idx) ?? String(idx + 1)).join(", ");
			return (action.remove ? "Removed " : "Selected ") + labels +
				(action.confidence === undefined ? "" : " · Confidence " + action.confidence + "%");
		}
		if (kind !== "quiz") return;
		if (action.type === "unknown") {
			applySelection({ ...emptyDockSelection(), dontKnow: true });
			setKbdIdx(null);
			setScrollRequest({ target: qd.options.length });
			return "Selected “I don’t know”.";
		}
		if (action.type === "confidence") {
			if (formValues.current.sel.dontKnow) return "Choose an option before setting confidence.";
			const error = confidenceError(action.percent);
			if (error) return error;
			applyConfidence(action.percent);
			setScrollRequest({ target: "confidence" });
			return "Confidence " + action.percent + "%";
		}
	};
	return { formValues, applySelection, applyConfidence, applyOther, optionLetter,
		isValidSelectQuestion, canSubmitNow, submit, submitChoice, onAction };
}
