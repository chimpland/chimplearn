"use client";

import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DOMAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Calculator, Sigma, ArrowUpRight, AudioLines, Check, CircleHelp, Keyboard, Mic, PencilLine, Redo2, Square, Undo2, X } from "lucide-react";
import { formatVoiceWork, joinVoiceMath } from "@/src/core";
import { WorkRows } from "./voice-rows";
import { PathText } from "./file-path-chip";
import { StudyContext, StudyLauncher } from "./study/context";
import { EquationPreview, MotionLink, NotebookExample, VoiceNotebook } from "./voice-notebook";
import { navigateAnswer, showPrompt } from "./answer-navigation";
import { OpeningSheet } from "./voice-draft";
import { LessonBookmarks, VoiceMasthead, type LessonMode } from "./voice-landing";
import { lessonRequest, recentLessons } from "./voice-lessons";
import { useOptionalInteractionLayers } from "./interaction-layers";
import { isInteractionScopeEligible } from "./plugin-input-focus";
import { choiceFinal, correctVoiceLines, freeResponsePart, notebookVariable, parseVoiceAction, spokenInteger, type VoiceAction } from "./voice-commands";
import { VoiceContext, continueVoiceInto } from "./voice-session";
import type { VoiceTarget } from "./voice-capture";
import { ambiguousSpokenNumber } from "./voice-choice-number";
import { cleanSpokenFinal, joinMathRestart, joinThought, spokenAngles } from "./voice-disfluencies";

type Kind = "topic" | "message" | "answer" | "choice" | "practice" | "reading";
type NativeInput = {
	value: string;
	onValueChange: (value: string) => void;
	placeholder?: string;
	"aria-label"?: string;
	"aria-describedby"?: string;
};
type Props = {
	kind: Kind;
	fieldLabel?: string;
	freeResponse?: boolean;
	questionText?: string;
	choiceLabels?: string[];
	value: string;
	onChange: (text: string) => void;
	onEditingChange?: (pending: boolean) => void;
	onSubmit?: (continueVoice: boolean) => void;
	/** No indices means submit the current selection with the spoken confidence. */
	onSubmitChoice?: (indices: number[] | undefined, confidence?: number) => string | undefined;
	onResume?: (path: string) => void;
	onAction?: (action: VoiceAction) => string | undefined;
	canSubmit?: boolean | (() => boolean);
	version?: string;
	enabled?: boolean;
	composerControls?: ReactNode;
	draftMode?: LessonMode;
	modeSwitch?: ReactNode;
	topicActions?: ReactNode;
	children: ReactNode | ((input: NativeInput) => ReactNode);
};

const secondsToConfirm = 15;
const equationQuietMs = 3000;

// The button needs React state. Enter and final speech can arrive before
// that render, and submission can wait for a second recorder flush.
export function useAnswerEdit() {
	const [pending, setPending] = useState(false);
	const [hint, setHint] = useState<string>();
	const focusedControl = useRef<Element | null>(null);
	useLayoutEffect(() => {
		// Removing a focused control (Dictate, Clear or Undo) may not fire
		// blur. Enter then belongs to the dock again.
		const control = focusedControl.current;
		if (control && control.ownerDocument.activeElement !== control) {
			focusedControl.current = null;
			setHint(undefined);
		}
	});
	const waiting = useRef(false);
	const change = useCallback((next: boolean) => {
		waiting.current = next;
		setPending(next);
	}, []);
	const controls: DOMAttributes<HTMLElement> = {
		onFocusCapture(event) {
			const target = event.target;
			focusedControl.current = target;
			setHint(target.closest(".cl-rows") ? "↵ equation · ⇧↵ reason"
				: target.matches(".voice-source") ? "↵ newline"
				: target.matches(".voice-keyboard input") ? "↵ applies command"
				: target.closest("[data-voice-field] button") ? "↵ activates" : undefined);
		},
		onBlurCapture() { focusedControl.current = null; setHint(undefined); },
		onKeyDown(event) {
			// Enter and Space activate the focused notebook control, even
			// after a keyboard or spoken selection on the opposite page.
			if ((event.key === "Enter" || event.key === " ") &&
				(event.target as HTMLElement).closest("[data-voice-field] button")) event.stopPropagation();
		},
	};
	return { pending, waiting, change, controls, hint };
}

export type Sheet = {
	original?: Sheet;
	notes?: ReadonlySet<number>;
	lines: string[];
	markdown: string;
	work?: ReturnType<typeof formatVoiceWork>;
	/** In-session attribution only. Never inject editorial notes into the answer. */
	modelLines?: ReadonlySet<number>;
};
function manual(text: string): Sheet {
	return { lines: text ? text.split("\n") : [], markdown: text };
}

export function makeVoiceSheet(lines: string[], composing = false, notes?: ReadonlySet<number>): Sheet {
	if (!lines.length) return manual("");
	try {
		const work = formatVoiceWork(lines, { joinAcrossLines: false, composing, notes });
		const markdown = work.steps.filter(step => !step.inferred).map(step => step.markdown).join("\n\n");
		if (markdown.trim()) return { lines, markdown, work };
	} catch { /* Malformed expressions always stay available as speech. */ }
	return manual(lines.join("\n"));
}

/** Keep the keyboard buffer independent of rendered LaTeX. Replacing the
 * contenteditable text on a match would move the caret on every keystroke. */
export function typedSheet(text: string, notes?: ReadonlySet<number>): Sheet {
	if (!text.trim() || text.length > 32_000 || !/[0-9=+*/×÷−^√²³°-]|\b[mvpk]_|\b(?:sub(?:script)?|equals?|squared|cubed|times|plus|minus|over|divided|root|sin|cos|tan|is)\b/i.test(text)
		|| /(^|\n)\s*(?:~~~|\x60{3})/m.test(text)) return manual(text);
	const lines = text.split("\n");
	if (lines.length > 500 || lines.some(line => line.length > 2000)) return manual(text);
	const sheet = makeVoiceSheet(lines, false, notes);
	const work = sheet.work;
	if (!work) return manual(text);
	return { lines, notes, work, markdown: formatTyped(lines, work.steps) };
}

function formatTyped(lines: string[], steps: NonNullable<Sheet["work"]>["steps"]) {
	const matched = new Set(steps.flatMap(step => step.line !== undefined && step.kind !== "text" &&
		!lines[step.line]!.includes("$") ? [step.line] : []));
	if (!matched.size) return lines.join("\n");
	const formatted = new Map<number, string[]>();
	let index = 0;
	for (const step of steps) {
		if (step.inferred) continue;
		if (step.line !== undefined) index = step.line;
		if (!matched.has(index)) continue;
		if (!formatted.has(index)) formatted.set(index, []);
		formatted.get(index)!.push(step.markdown);
	}
	const markdown = lines.map((line, i) => formatted.get(i)?.join("\n\n") ?? line).join("\n");
	return markdown;
}

// Keep the original for an explicit calculator request. Generated steps,
// derived variables and plots must not leak into the unaided answer.
export function unaided(sheet: Sheet): Sheet {
	const { work, lines } = sheet;
	if (!work || sheet.original) return sheet;
	const derived = new Set<number>();
	let line = 0;
	const steps: typeof work.steps = [];
	for (const step of work.steps) {
		if (step.line !== undefined) line = step.line;
		if (step.inferred) continue;
		// References like “distance equals this” can otherwise reveal a
		// previous hidden result through a seemingly ordinary assignment.
		const reference = derived.size && /\b(?:this|that|ans|previous result|last result)\b/i.test(lines[line] ?? "");
		if (step.kind !== "calculation" && !reference) {
			steps.push(step);
			continue;
		}
		derived.add(line);
		if (step.line !== undefined && steps.at(-1)?.line !== line) {
			steps.push({ kind: step.kind === "text" ? "text" : "math", line, markdown: lines[line] ?? "" });
		}
	}
	// A solved unknown can point back to the original equation, even when
	// its numeric value came from a calculation several lines later.
	const givens = new Map(steps.filter(step => step.kind === "math").map(step => [step.line, step.markdown]));
	const variables = work.variables.filter(v => !derived.has(v.line) && givens.get(v.line)?.includes(v.label + " = " + v.value));
	return { ...sheet, original: sheet, work: { steps, variables }, markdown: derived.size ? formatTyped(lines, steps) : sheet.markdown };
}

export function VoiceField(props: Props) {
	const voice = useContext(VoiceContext);
	const session = props.enabled === false ? null : voice;
	return <>
		{props.fieldLabel && <div className="px-2.5 pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
			{session ? "Your notebook" : props.fieldLabel}
		</div>}
		{session ? <VoiceEditor key={session.page} {...props} voice={session} /> : <>
			{props.modeSwitch}
			{props.topicActions}
			{typeof props.children === "function"
				? props.children({ value: props.value, onValueChange: props.onChange }) : props.children}
			{props.composerControls}
		</>}
	</>;
}

function VoiceEditor({ voice, kind, fieldLabel, freeResponse, questionText, choiceLabels, value, onChange, onEditingChange, onSubmit, onSubmitChoice, onResume, onAction, canSubmit, version, composerControls, draftMode, modeSwitch, topicActions, children }: Props & {
	voice: NonNullable<React.ContextType<typeof VoiceContext>>;
}) {
	const study = useContext(StudyContext);
	const { recorder, continued, setContinued, afterAnswer, page } = voice;
	const [saved, setSaved] = useState<string[]>([]);
	const savedRef = useRef<string[]>([]);
	const [saveError, setSaveError] = useState(false);
	useEffect(() => {
		let mounted = true;
		const before = savedRef.current;
		void window.lhVoice?.values?.(page).then(rows => {
			if (mounted && rows && savedRef.current === before) {
				savedRef.current = rows;
				setSaved(rows);
			}
		}).catch(() => { if (mounted) setSaveError(true); });
		return () => { mounted = false; };
	}, [page]);
	function remember(rows: string[]) {
		if (JSON.stringify(savedRef.current) === JSON.stringify(rows)) return;
		savedRef.current = rows;
		setSaved(rows);
		void window.lhVoice?.values?.(page, rows).then(result => {
			if (savedRef.current === rows) setSaveError(result === null);
		}).catch(() => { if (savedRef.current === rows) setSaveError(true); });
	}
	function restore() {
		if (!savedRef.current.length) return setNotice("No saved values on this page yet.");
		if (current.current.work?.variables.length) return setNotice("Your values are already on this page.");
		commit(makeVoiceSheet([...savedRef.current, ...current.current.lines]));
	}
	const controller = useOptionalInteractionLayers();
	const root = useRef<HTMLDivElement>(null);
	const [location, setLocation] = useState<{ line: number; end?: boolean }>();
	const [valuesClosed, setValuesClosed] = useState(false);
	const [lessons, setLessons] = useState<Awaited<ReturnType<typeof recentLessons>>>([]);
	const [lessonStatus, setLessonStatus] = useState<"loading"|"ready"|"failed">("loading");
	const [readAttempt, setReadAttempt] = useState(0);
	const canResume = !!onResume;
	useEffect(() => {
		if (!canResume) return;
		const controller = new AbortController();
		setLessonStatus("loading");
		void recentLessons(controller.signal).then(list => {
			if (controller.signal.aborted) return;
			setLessons(list);
			setLessonStatus("ready");
		}).catch(() => { if (!controller.signal.aborted) setLessonStatus("failed"); });
		return () => controller.abort();
	}, [canResume, readAttempt]);
	const calculator = useRef(false);
	// The parent submits Markdown. A return from the sample must restore
	// the editable original and its preview, including unsent math.
	const opening = useContext(OpeningSheet);
	const sourceSheet = kind === "topic" ? opening : null;
	const [sheet, setSheet] = useState(() =>
		sourceSheet?.current?.markdown === value ? sourceSheet.current : manual(value));
	useLayoutEffect(() => {
		// Preview and toolbar appearance can shrink the editable area after
		// the browser has already scrolled to a newly typed or pasted caret.
		const field = root.current;
		const editor = field?.ownerDocument.activeElement;
		if (!editor || !field?.contains(editor) || !editor.matches("[data-file-path-input]")) return;
		const selection = editor.ownerDocument.getSelection?.();
		if (!selection?.isCollapsed || !selection.rangeCount || !editor.contains(selection.focusNode)) return;
		const caret = selection.getRangeAt(0).getBoundingClientRect();
		if (!caret.height) return;
		const view = editor.getBoundingClientRect();
		if (caret.bottom > view.bottom) editor.scrollTop += caret.bottom - view.bottom + 4;
		else if (caret.top < view.top) editor.scrollTop -= view.top - caret.top + 4;
	}, [sheet]);
	const current = useRef(sheet);
	// Keep what was actually heard so "radians" in a later fragment can
	// still override a matching degree sign in the problem statement.
	const lastSpoken = useRef<{ sheet: Sheet; raw: string } | null>(null);
	const undo = useRef<Sheet[]>([]);
	const redo = useRef<Sheet[]>([]);
	const [partial, setPartial] = useState("");
	const [notice, setNotice] = useState("");
	const [expanded, setExpanded] = useState(false);
	const [help, setHelp] = useState(false);
	const [rows, setRows] = useState(false);
	const [source, setSource] = useState(false);
	const [keyboard, setKeyboard] = useState(false);
	const focusRequest = useRef<"source" | "command" | number | null>(null);
	const [request, setRequest] = useState("");
	const preview = useMemo(() => typedSheet(request), [request]);
	const [editing, showEditing] = useState(false);
	function setEditing(next: boolean) {
		showEditing(next);
		onEditingChange?.(next);
	}
	const model = useRef<AbortController | null>(null);
	const instructionNext = useRef(false);
	const paused = useRef(false);
	const [confirmation, setConfirmation] = useState(false);
	const confirmRef = useRef<{ sheet: Sheet; version?: string; until: number } | null>(null);
	const topic = kind === "topic";
	const instant = kind === "answer" || kind === "choice" || kind === "practice";
	const standalone = topic || kind === "message";
	const label = topic ? "Start session" : kind === "message" ? "Send" : "Submit answer";
	const command = topic ? "Start session" : kind === "message" ? "Send message" : "Submit answer";
	const capturing = recorder.active && recorder.destinationId === "main";
	const visible = expanded || capturing || !!notice || help || keyboard;
	const landing = topic && !visible;
	const [hasMac, setHasMac] = useState(false);
	useEffect(() => { setHasMac(!!window.lhVoice); }, []);
	function resumeLesson(id: string) {
		if (!onResume || !eligible()) return;
		const opening = current.current.markdown.trim();
		if (opening && !(current.current.work && /^(?:all right|alright|okay|ok|so)[.,!]?$/i.test(opening))) {
			return setNotice("Clear or start your draft before opening a lesson.");
		}
		const path = "/chat/" + id;
		if (capturing) {
			recorder.cancel();
			if (continued) continueVoiceInto(path);
		}
		onResume(path);
	}

	function disarm() {
		confirmRef.current = null;
		setConfirmation(false);
	}
	function cancelModel() {
		model.current?.abort();
		model.current = null;
		setEditing(false);
		instructionNext.current = false;
	}
	function commit(next: Sheet, history = true, open = true) {
		disarm();
		cancelModel();
		const old = current.current;
		if (!next.modelLines && old.modelLines?.size) {
			const retained = new Set([...old.modelLines].map(index=>old.lines[index]));
			next = {...next,modelLines:new Set(next.lines.flatMap((line,index)=>retained.has(line) ? [index] : []))};
		}
		if (instant) {
			next = calculator.current ? next.original ?? next : unaided(next);
		}
		const variables = next.work?.variables ?? [];
		if (JSON.stringify(variables) !== JSON.stringify(old.work?.variables ?? [])) {
			remember(variables.map(({ label, value }) => "$" + label + " = " + value + "$"));
		}
		if (history) {
			undo.current = [...undo.current.slice(-39), old.work?.steps.some(s => s.composing) ?
				{...makeVoiceSheet(old.lines),modelLines:old.modelLines} : old];
			redo.current = [];
		}
		current.current = next;
		setLocation(undefined);
		setSheet(next);
		setNotice("");
		setExpanded(open);
		if (sourceSheet) sourceSheet.current = next;
		onChange(next.markdown);
	}

	function setCalculator(enabled: boolean) {
		const before = current.current;
		calculator.current = enabled;
		commit(before.original ?? { ...before }, false, visible);
		if (lastSpoken.current?.sheet === before) lastSpoken.current.sheet = current.current;
	}

	function typeNative(raw: string) {
		lastSpoken.current = null;
		// The native editor has its own character-level undo history.
		undo.current = [];
		redo.current = [];
		commit(typedSheet(raw), false, false);
	}

	function clearWork() {
		lastSpoken.current = null;
		setRequest("");
		setPartial("");
		if (current.current.lines.length) commit(manual(""), true, visible);
	}

	// Render the formula immediately, but give the speaker room to breathe
	// before calculating or saving an intermediate result. A later operator
	// can still extend the same line even after a long thinking pause.
	function settleEquation() {
		const before = current.current;
		if (!before.work?.steps.some(s => s.composing)) return;
		commit(makeVoiceSheet(before.lines), false);
		if (lastSpoken.current?.sheet === before) lastSpoken.current.sheet = current.current;
	}
	const settle = useRef(settleEquation);
	useLayoutEffect(() => { settle.current = settleEquation; });
	useEffect(() => {
		if (!sheet.work?.steps.some(s => s.composing === "calculating")) return;
		const timer = setTimeout(() => {
			if (current.current === sheet) settle.current();
		}, equationQuietMs);
		return () => clearTimeout(timer);
	}, [sheet, partial]);

	// Native keyboard edits, accepted sends and restored drafts remain
	// authoritative. In-flight model replies can never overwrite them.
	useLayoutEffect(() => {
		if (value === current.current.markdown) return;
		cancelModel();
		disarm();
		setLocation(undefined);
		calculator.current = false;
		const next = sourceSheet?.current?.markdown === value ? sourceSheet.current : manual(value);
		current.current = next;
		setSheet(next);
		undo.current = [];
		redo.current = [];
		setNotice("");
		if (!value) { setRows(false); setExpanded(false); setSource(false); }
	}, [value, sourceSheet]);
	useLayoutEffect(() => {
		disarm();
		// The summary by Submit always reflects the current controls. Discard
		// a previous voice acknowledgement after changing the selection by hand.
		if (kind === "choice" && !paused.current && !instructionNext.current && !model.current) setNotice("");
	}, [version, kind]);
	// Entering by button must also retire a pending tutor confirmation or
	// "edit my work" instruction before the first game utterance.
	useLayoutEffect(() => {
		if (study?.view) {
			disarm();
			cancelModel();
			setHelp(false);
			setPartial("");
			if (!paused.current) setNotice("");
		}
	}, [study?.view]);
	useEffect(() => {
		if (!confirmation) return;
		const id = setTimeout(() => {
			disarm();
			setNotice("Confirmation expired. Your work is still here.");
		}, secondsToConfirm * 1000);
		return () => clearTimeout(id);
	}, [confirmation]);

	useLayoutEffect(() => () => {
		model.current?.abort();
		onEditingChange?.(false);
	}, [onEditingChange]);

	async function edit(instruction: string) {
		cancelModel();
		disarm();
		const before = current.current;
		if (!before.markdown.trim()) return setNotice("Speak a line first, then say how to change it.");
		if (!instruction) {
			instructionNext.current = true;
			setEditing(true);
			return setNotice("What should the model change? Say “cancel” to go back.");
		}
		const controller = new AbortController();
		model.current = controller;
		setEditing(true);
		setNotice("Editing with your Strong model… Say “cancel” to stop.");
		try {
			const res = await fetch("/api/voice/edit", {
				method: "POST", signal: controller.signal,
				headers: { "Content-Type": "application/json", "x-learnharness-voice-edit": "1" },
				body: JSON.stringify({ lines: before.lines, instruction }),
			});
			const data = await res.json() as { lines?: string[]; error?: string };
			if (model.current !== controller || current.current !== before || controller.signal.aborted) return;
			if (!res.ok || !Array.isArray(data.lines) || !data.lines.every(l => typeof l === "string" && !/[\n\r\0]/.test(l)) ||
				!data.lines.some(l => l.trim())) {
				setNotice(data.error || "Couldn’t apply the edit. Your work is unchanged.");
				return;
			}
			const unchanged = new Set(before.lines.filter((_,index)=>!before.modelLines?.has(index)));
			const modelLines = new Set(data.lines.flatMap((line,index)=>unchanged.has(line) ? [] : [index]));
			commit({...makeVoiceSheet(data.lines),modelLines});
			setSource(false);
			setNotice("Model edit applied. Say “undo” to restore the previous version.");
		} catch {
			if (!controller.signal.aborted) setNotice("Couldn’t reach the editor. Your work is unchanged.");
		} finally {
			if (model.current === controller) { model.current = null; setEditing(false); }
		}
	}

	const eligible = () => isInteractionScopeEligible(root.current, controller) && !document.hidden;

	function locate(line: number, end = false) {
		if (line < 0 || line >= current.current.lines.length) return setNotice("That line isn’t on this page.");
		setLocation({ line, end });
		setSource(false);
		setExpanded(true);
		setNotice("");
	}

	function editLine(line: number) {
		disarm();
		focusRequest.current = line;
		setSource(true);
		setKeyboard(false);
	}

	useLayoutEffect(() => {
		const request = focusRequest.current;
		if (request === null) return;
		focusRequest.current = null;
		const editor = root.current?.querySelector<HTMLTextAreaElement | HTMLInputElement>(
			request === "command" ? ".voice-keyboard input" : ".voice-source");
		if (!editor || !isInteractionScopeEligible(editor, controller)) return;
		const lines = current.current.lines;
		if (typeof request !== "number" || request >= lines.length) return editor.focus();
		// Focus scrolls the native textarea to the saved caret. Set it first,
		// so the selection is visible even among long, wrapped source lines.
		const start = lines.slice(0, request).reduce((sum, row)=>sum + row.length + 1, 0);
		editor.setSelectionRange(start, start);
		editor.focus();
		editor.setSelectionRange(start, start + lines[request]!.length);
	}, [source, keyboard, controller]);

	// Only final speech (or an explicit typed command) reaches this path.
	// Closing the run prevents a trailing final from riding into the next turn.
	function finishRun() {
		if (!capturing) return;
		recorder.cancel();
		afterAnswer();
	}

	function receive(raw: string, source: "speech" | "command" | "history" = "command") {
		const text = source === "speech" ? cleanSpokenFinal(raw) : raw.trim();
		setPartial("");
		if (source !== "history") study?.caption("");
		if (!text) return;
		if (source !== "history" && !paused.current && !study?.view && eligible()) {
			if (instant && /^calculator (on|off)[.!?]*$/i.test(text)) {
				if (!model.current && !instructionNext.current) setCalculator(/on[.!?]*$/i.test(text));
				return;
			}
			if (/^(?:include|add|use) (?:the |this )?(?:inferred )?calculation[!.]*$/i.test(text)) {
				if (model.current || instructionNext.current) return;
				disarm();
				const {work,lines} = current.current;
				const id = work?.steps.at(-1)?.inferred;
				if (!id) return setNotice("There’s no inferred calculation on this page.");
				// Recalculate from the sources. Never paste a rounded answer or
				// let the preview trigger a submission.
				const next = makeVoiceSheet([...lines,"Calculate " + id]);
				if (!next.work?.result || next.work.result !== work?.result || !next.work.steps.at(-1)?.calculated) {
					return setNotice("Name the quantity you want, like “calculate acceleration”.");
				}
				lastSpoken.current = null;
				commit(next);
				setSource(false);
				return;
			}
			const values = /^(show|hide|expand|collapse) (?:the )?(?:values|variables)[.!?]*$/i.exec(text);
			if (values) {
				if (model.current || instructionNext.current) return;
				disarm();
				if (!current.current.work?.variables.length) return setNotice("No values on this page yet.");
				setValuesClosed(/^(hide|collapse)$/i.test(values[1]!));
				setSource(false);
				setNotice("");
				setExpanded(true);
				return;
			}
			const moved = navigateAnswer(root.current, text);
			if (moved !== undefined) {
				disarm();
				if (!instructionNext.current && !model.current) setNotice(moved);
				return;
			}
			const address = text.toLowerCase().replace(/[.!?]+$/, "").trim().match(/^(?:go to|show|read) (?:the )?(?:line|step) (.+)$/);
			const number = address && spokenInteger(address[1]!);
			if (typeof number === "number") {
				disarm();
				if (!instructionNext.current && !model.current) locate(number - 1);
				return;
			}
		}
		if (voice.navigateLesson && source !== "history" && !paused.current &&
			!study?.view && eligible()) {
			const result = voice.navigateLesson(text);
			if (result !== undefined) {
				disarm();
				if (!instructionNext.current && !model.current) setNotice(result);
				return;
			}
		}
		const prior = lastSpoken.current;
		// In a quiz, a bare "B" completes "V sub ..." before it can
		// become a choice. An explicit "choose B" always stays a command.
		const subscript = kind === "choice" && source === "speech" && prior?.sheet === current.current &&
			/^[a-z][.!]?$/i.test(text)
			&& joinVoiceMath(prior.raw, text);
		const whole = parseVoiceAction(text, kind === "choice" && !subscript);
		const { action, reasoning } = kind === "choice" && !paused.current && !subscript
			? choiceFinal(text, whole) : { action: whole };
		// Keep the reference alive while a pause/stop settles the sheet.
		// Ignored background speech during a pause cannot break a line.
		const transport = action.type === "stop" || action.type === "pause" || action.type === "resume";
		if (!transport && !paused.current) lastSpoken.current = null;
		if (source !== "speech" || action.type !== "dictate" || study?.view) settleEquation();
		if (source === "speech" && action.type === "dictate" && !paused.current && !instructionNext.current && !study?.view &&
			/^(?:end (?:the )?(?:equation|line)|finish (?:the )?equation|new line|next line|new step)[.,!?]*$/i.test(text)) {
			settleEquation();
			return;
		}
		const cameraStop = /^(?:(?:stop|close) (?:the )?camera|turn (?:the )?camera off|turn off (?:the )?camera|camera off|stop watching|stop live hints|cancel (?:hint|sharing))[.!?]*$/i.test(text);
		// Claim a whole final before native letter splitting. The games can
		// see "submit answer C", but the lesson below them never sees it.
		if (source !== "history" && study && eligible() && action.type !== "stop" &&
			(cameraStop || !paused.current) && study.route(text, action.type)) {
			disarm(); cancelModel();
			if (!paused.current) setNotice("");
			return;
		}
		if ((instructionNext.current || model.current) &&
			(action.type === "submitChoice" || action.type === "submit" || action.type === "confirm" ||
				(action.type === "dictate" && /^(?:submit|send (?:my |the )?(?:answer|message))\b/i.test(text)))) {
			return setNotice("Say “cancel” to leave model editing before you submit.");
		}
		// A correction or a bare letter can also end a sentence pair. Never
		// reinterpret a send inside a rejected final as a shorter command.
		if (kind === "choice" && !paused.current && !instructionNext.current && !model.current &&
			!/\b(?:submit|send)\b/i.test(text) &&
			(action.type === "dictate" || action.type === "replace") && !/^literal(?:ly)?\b/i.test(text)) {
			const pair = text.match(/^(.+[.!?])\s+([^.!?]+[.!?]?)$/s);
			if (pair && parseVoiceAction(pair[2]!, true).type === "choose" && !joinVoiceMath(pair[1]!, pair[2]!)) {
				const first = parseVoiceAction(pair[1]!, true);
				if (first.type === "dictate" || first.type === "replace") {
					receive(pair[1]!);
					receive(pair[2]!);
					return;
				}
			}
		}
		if (action.type === "stop") { recorder.cancel(); return; }
		if (source === "speech" && paused.current && action.type !== "resume") return;
		const armed = confirmRef.current;
		disarm();
		if (kind === "choice" && source === "speech" && action.type === "dictate" &&
			/^(?:(?:so[, ]+)?(?:i )?(?:submit|send (?:my |the )?answer)\b|(?:i )?(?:choose|pick|select|my answer is)\b.*\b(?:submit|send)\b)/i.test(text)) {
			return setNotice("Nothing sent. Say one choice, like “submit answer C”. Start with “literal” to write the words.");
		}
		if (action.type === "cancel") {
			cancelModel();
			setNotice("Canceled. Your work is still here.");
			return;
		}
		if (action.type === "pause" || action.type === "resume") {
			paused.current = action.type === "pause";
			cancelModel();
			setNotice(paused.current ? "Paused · Mic stays on for “resume” or “stop listening”." : "");
			return;
		}
		if (instructionNext.current && !["undo", "redo"].includes(action.type)) {
			void edit(text);
			return;
		}
		if (reasoning) commit(makeVoiceSheet([...current.current.lines, reasoning]));
		if (choiceLabels && (action.type === "submitChoice" || action.type === "choose") &&
			ambiguousSpokenNumber(text, choiceLabels, action.indices ?? (action.type === "choose" ? [action.index] : []))) {
			return setNotice("Nothing sent. Say the option letter, or say “option four” to choose by position.");
		}
		const previous = current.current;
		if (freeResponse && action.type === "dictate" && !/^literal(?:ly)?\b/i.test(text)) {
			const part = freeResponsePart(text);
			const panes = root.current?.closest<HTMLElement>("[data-answer-workspace] [data-answer-panes]");
			if (part && panes) showPrompt(panes, part.heading.slice(5));
			if (part?.jump) {
				const n = previous.lines.findIndex(line => line === part.heading);
				return n < 0 ? setNotice("Say “" + part.heading + "” to start that part.") : locate(n);
			}
		}
		if (topic && onResume) {
			if (/^retry lessons[.!]?$/i.test(text.trim())) {
				setReadAttempt(n=>n+1);
				return setNotice("");
			}
			const lesson = lessonRequest(text, lessons);
			if (lesson === null && lessonStatus !== "ready") return setNotice(lessonStatus === "failed" ?
				"Couldn’t load lessons. Say “retry lessons”." : "Still loading lessons. Try again in a moment.");
			if (lesson === null) return setNotice("No matching lesson. Say “resume last lesson” or use its number.");
			if (lesson) return resumeLesson(lesson.id);
		}
		const ready = (typeof canSubmit === "function" ? canSubmit() : canSubmit ?? !!previous.markdown.trim()) && !!onSubmit;
		if (action.type === "retryChoice") {
			return setNotice("Nothing sent. Repeat the letter in one command, like “submit answer A” or “submit answer Alpha”.");
		}
		if (action.type === "retryConfidence") {
			return setNotice("Nothing sent. Say “submit answer C with 85 percent confidence” in one breath.");
		}
		if (action.type === "submitChoice" || (action.type === "submit" && action.confidence !== undefined)) {
			if (model.current) return setNotice("Wait for the edit or say “cancel” first.");
			if (kind !== "choice" || !onSubmitChoice) return setNotice(kind === "reading" ? "Say “show question” first." : "There are no answer choices here.");
			if (!eligible()) return;
			const error = onSubmitChoice(action.type === "submitChoice" ? action.indices : undefined, action.confidence);
			if (error !== undefined) return setNotice(error);
			finishRun();
			return;
		}
		if (action.type === "confirm") {
			if (!armed || armed.sheet !== previous || armed.version !== version || armed.until < Date.now() || !ready || !eligible()) {
				setNotice("Nothing pending. Say “" + command.toLowerCase() + "” first.");
				return;
			}
			finishRun();
			onSubmit?.(capturing && continued);
			return;
		}
		if (action.type === "submit") {
			if (!standalone && !/^submit\b/i.test(text)) return setNotice("Say “submit answer” to send this work.");
			if (model.current) return setNotice("Wait for the edit or say “cancel” first.");
			if (!ready) return setNotice(kind === "choice" ? "Choose an option first." : kind === "reading" ? "Say “show question” when you’re ready." : "Add your work first.");
			if (!eligible()) return;
			if (!standalone || (kind === "message" && /^submit\b/i.test(text))) {
				finishRun();
				onSubmit?.(capturing && continued);
				return;
			}
			confirmRef.current = { sheet: previous, version, until: Date.now() + secondsToConfirm * 1000 };
			setConfirmation(true);
			setSource(false);
			setNotice("");
			return;
		}
		if (action.type === "help" || action.type === "hideHelp") { setHelp(action.type === "help"); return; }
		if (action.type === "edit") { void edit(action.text); return; }
		if (/^(?:restore|use|bring back|load) (?:my |the )?(?:saved )?(?:values|variables)[.!?]*$/i.test(text)) return restore();
		if (/^(?:forget|clear) (?:my |the )?saved (?:values|variables)[.!?]*$/i.test(text)) {
			remember([]);
			setNotice("Saved values cleared. Your current work is unchanged.");
			return;
		}
		if (action.type === "clear") {
			clearWork();
			setNotice("Draft cleared. Say “undo” to restore it.");
			return;
		}
		if (action.type === "undo" || action.type === "redo") {
			const [from, to] = action.type === "undo" ? [undo, redo] : [redo, undo];
			const next = from.current.pop();
			if (!next) {
				if (!instructionNext.current && !model.current) setNotice("Nothing to " + action.type + ".");
				return;
			}
			to.current.push(previous);
			commit(next, false, visible);
			return;
		}
		if (action.type === "line" || action.type === "replace") {
			const lines = correctVoiceLines(previous.lines, action);
			if (!lines && action.type === "replace" && /^set /i.test(text) && formatVoiceWork([text]).steps[0]?.kind === "math") {
				commit(makeVoiceSheet([...previous.lines, text]));
				return;
			}
			if (!lines) return setNotice("No matching line. Try “change line two to…” or “edit my work…”");
			commit(makeVoiceSheet(lines));
			return;
		}
		const handled = onAction?.(action);
		if (handled !== undefined) {
			if ((action.type === "reveal" || action.type === "next") && !handled) finishRun();
			setNotice(handled);
			return;
		}
		if (action.type !== "dictate" && action.type !== "unknown") {
			setNotice("That command isn’t available here. Say “show commands”.");
			return;
		}
		const phrase = text.replace(/[.!?]+$/, "").toLowerCase().trim();
		if (/^(?:go to (?:the )?top|first line)$/.test(phrase)) return locate(0);
		if (/^(?:go to (?:the )?bottom|last line|back to work)$/.test(phrase)) return locate(previous.lines.length - 1, true);
		const recall = phrase.match(/^(?:show|recall|where is|what was) (?:my )?(.{1,80})$/);
		if (recall && previous.work?.variables.length) {
			const symbol = notebookVariable(recall[1]!, previous.work.variables);
			const found = previous.work.variables.find(variable => variable.id === symbol?.id);
			if (found) return locate(found.line);
		}
		const save = phrase.match(/^(?:save|remember|store) (?:this|that|it|(?:the )?(?:last )?(?:answer|result)) as (.{1,80})$/);
		const words = save ? save[1] + " equals this" : action.type === "dictate" ? action.text : text;
		let next = /^literal(?:ly)?\b/i.test(text) ? [words] : words.split(/\s*\b(?:new line|new step|next line)\b[,.!?]?\s*/i).filter(Boolean);
		if (freeResponse && !/^literal(?:ly)?\b/i.test(text)) {
			// A section label never acts as a quiz letter. Keep its following
			// expression separate so the calculator can still read the line.
			// A pause between parts is sometimes too short for a new final.
			// Split only at a sentence boundary followed by a labeled section.
			next = next.flatMap(line => line.split(/(?<=[.!?])\s+(?=(?:for )?(?:part [a-f1-6]|par ?day|car day|card [a-f])(?:[.,:!?]|$))/i)).flatMap(line => {
				const part = freeResponsePart(line);
				if (!part || part.jump) return [line];
				return part.rest ? [part.heading, part.rest] : [part.heading];
			});
		}
		if (!next.length) return;
		const dictated = source === "speech" && !save && !/^literal(?:ly)?\b/i.test(text);
		const explicitBreak = /^(?:new line|new step|next line)\b/i.test(words);
		const terminalBreak = /\b(?:new line|new step|next line)[.,!?]*$/i.test(words);
		const joined = dictated && !explicitBreak && prior?.sheet === previous
			? joinMathRestart(prior.raw, next[0]!) ?? joinVoiceMath(prior.raw, next[0]!) ?? joinThought(prior.raw, next[0]!) : undefined;
		if (joined) next[0] = joined;
		const last = next.at(-1)!;
		if (dictated) next = next.map(line => spokenAngles(line, questionText));
		const lines = [...(joined ? previous.lines.slice(0, -1) : previous.lines), ...next];
		const open = dictated && !terminalBreak;
		if (instant && /^(?:calculate|compute|solve for)\s/i.test(text)) calculator.current = true;
		commit(makeVoiceSheet(lines, open), !joined);
		if (open) lastSpoken.current = { sheet: current.current, raw: last };
	}

	// Keep the same listener for this occurrence across re-renders and
	// re-check visibility and ownership at delivery, including after modals.
	const phraseOwner = useRef<number | null>(null);
	const owner = () => study?.speechScope?.() ?? 0;
	function retirePhrase() {
		const crossed = phraseOwner.current !== null && phraseOwner.current !== owner();
		phraseOwner.current = null;
		if (crossed) { setPartial(""); study?.caption(""); disarm(); }
		return crossed;
	}
	const target: VoiceTarget = {
		eligible,
		final: text => {
			if (!eligible()) { recorder.cancel(); return; }
			if (retirePhrase()) return;
			receive(text, "speech");
		},
		partial: text => {
			if (text.trim()) phraseOwner.current ??= owner();
			if (phraseOwner.current !== null && phraseOwner.current !== owner()) return;
			if (!paused.current && !study?.caption(text)) setPartial(text);
		},
		// Stopping the microphone is not an instruction to end the equation.
		// The sheet identity check rejects continuations after any manual edit.
		end: interrupted => {
			const cutShort = !retirePhrase() && interrupted !== undefined && !paused.current && eligible() && !study?.view && !model.current && !instructionNext.current;
			// A confirmed fragment may still contain useful work. Keep ordinary
			// text as data, bypassing the entire command router on disconnect.
			if (cutShort && interrupted && !/\b(?:submit|send|confirm)\b/i.test(interrupted) &&
				parseVoiceAction(interrupted, kind === "choice").type === "dictate") {
				commit(makeVoiceSheet([...current.current.lines, interrupted]));
			}
			settleEquation(); setPartial(""); study?.caption(""); paused.current = false; disarm();
			if (!model.current) { cancelModel(); setNotice(cutShort ? "The last phrase was cut off. Check your work and repeat it." : ""); }
		},
	};
	// The lab and desk can only insert literal material into this editor.
	// Neither OCR nor a generated formula can execute a speech command.
	const [graphSource] = useState(()=>Symbol("notebook"));
	// The separate Study room graph is itself an explicit request.
	const motion = (sheet.original ?? sheet).work?.motion;
	useLayoutEffect(()=>{
		const report = study?.project;
		if (!report || !motion) return;
		report(graphSource,motion);
		return ()=>report(graphSource,undefined);
	},[graphSource,motion,study?.project]);
	const latestInsert = useRef<(text:string)=>boolean>(()=>false);
	useLayoutEffect(()=>{
		latestInsert.current = text => {
			if (!eligible()) return false;
			commit(makeVoiceSheet([...current.current.lines, ...text.split(/\r?\n/)]));
			return true;
		};
	});
	useLayoutEffect(()=>study?.register(text=>latestInsert.current(text)),[study?.register]);
	const latest = useRef(target);
	useLayoutEffect(() => { latest.current = target; });
	useLayoutEffect(() => recorder.claimVoice?.({
		eligible: () => latest.current.eligible(),
		final: text => latest.current.final(text),
		partial: text => latest.current.partial(text),
		end: interrupted => latest.current.end(interrupted),
	}), [recorder.claimVoice]);

	function sendTyped() {
		if (!request.trim()) return;
		receive(request);
		setRequest("");
	}

	const showNative = !visible || (!sheet.work && !capturing && !expanded);
	const live = capturing && recorder.phase === "recording";
	const playing = !!study?.view;
	const speechSource = recorder.speechSource === "mac" ? "Mac" : "Cloud";
	const micAction = capturing ? "Stop mic" : "Start mic";
	const micLabel = micAction + (speechSource === "Mac" ? " · On this Mac" : " · Deepgram cloud");
	const math = sheet.original?.work ?? sheet.work;
	const calcButton = instant && (calculator.current || math?.steps.some(s => s.kind !== "text" || s.composing) || math?.curves?.length || math?.motion)
		? <button type="button" className="cl-calc" aria-label="Calculator" aria-pressed={calculator.current}
			disabled={editing} title={calculator.current ? "Hide calculations and remove generated results" : "Calculate this draft and include results in your work"}
			onClick={() => setCalculator(!calculator.current)}>{visible ? <Calculator/> : calculator.current ? "Calculator on" : "Calculate"}</button> : null;
	const exampleId = useId();
	const example = instant && !playing && !value && !partial && !request && !saved.length && !notice && !help && !editing;
	const graphLink = study && study.view !== "motion" && sheet.work?.motion &&
		<MotionLink motion={sheet.work.motion} onOpen={() => study.open("motion")}/>;
	return <><div ref={root} className={"voice-field" + (topic ? " voice-topic" : "")} data-voice-field={kind}>
		{study?.view && study.speechSlot && createPortal(
			<button type="button" data-active={capturing} disabled={!capturing && (recorder.blocked || recorder.active)}
				title={micLabel} aria-label={micLabel}
				onKeyDown={event=>event.stopPropagation()}
				onClick={event=>{
					event.stopPropagation();
					if (capturing) recorder.cancel();
					else if (eligible()) recorder.toggle();
				}}>
				{capturing ? <Square size={10} fill="currentColor"/> : <Mic size={14}/>}
				<span>{micAction} · {speechSource}
					{capturing && paused.current && <small>Paused · Say “resume”</small>}
					{capturing && recorder.phase === "connecting" && <small>Connecting…</small>}
					{!capturing && recorder.error && <small>Mic unavailable</small>}
				</span>
			</button>, study.speechSlot)}
		{landing && <div className="voice-intro">
			<VoiceMasthead draft={draftMode}/>
			<div className="voice-entry">
				<button type="button" className="voice-launch" onClick={recorder.toggle} disabled={recorder.blocked}>
					<Mic size={19}/> Start talking
				</button>
			</div>
		</div>}
		{instant && !visible && <button type="button" className="cl-math-open" title="Show your work" aria-label="Open math notebook"
			onClick={() => { setExpanded(true); setRows(true); setSource(false); }}><Sigma size={16}/></button>}
		{instant && !visible && <button type="button" className="voice-start-answer"
			disabled={recorder.blocked || recorder.active} title={micLabel} aria-label={micLabel}
			onClick={() => { if (eligible()) recorder.toggle(); }}><Mic size={15} aria-hidden/><span>Dictate</span></button>}

		{visible && <div className="voice-pad" data-testid="voice-pad">
			<div className="voice-tools">
				<StudyLauncher compact/>
				<span className="voice-heading"><AudioLines size={16}/>{recorder.phase === "connecting" ? "Preparing speech…" : recorder.phase === "stopping" ? "Finishing…" : live ? paused.current ? "Paused" : "Listening" : "Notebook"}{capturing && " · " + speechSource}</span>
				<button type="button" title="Undo" aria-label="Undo" disabled={!undo.current.length} onClick={() => receive("undo", "history")}><Undo2 /></button>
				<button type="button" title="Redo" aria-label="Redo" disabled={!redo.current.length} onClick={() => receive("redo", "history")}><Redo2 /></button>
				<button type="button" className="voice-clear" disabled={!sheet.markdown && !request} onClick={clearWork}>Clear</button>
				{visible && calcButton}
				{instant && <button type="button" aria-label="Math notebook" aria-pressed={rows && !source} title="Math notebook"
					onClick={() => { setRows(!rows || source); setSource(false); }}><Sigma/></button>}
				<button type="button" aria-label="Edit spoken lines" aria-pressed={source} title="Edit spoken lines" onClick={() => {
					disarm();
					if (!source) focusRequest.current = "source";
					setSource(!source);
				}}><PencilLine /></button>
				<button type="button" aria-label="Type a voice command" aria-pressed={keyboard} title="Type a voice command" onClick={() => {
					if (!keyboard) focusRequest.current = "command";
					setKeyboard(!keyboard);
				}}><Keyboard /></button>
				<button type="button" aria-label="Voice commands" aria-expanded={help} title="Voice commands" onClick={() => setHelp(!help)}><CircleHelp /></button>
				{!recorder.active && <button type="button" aria-label="Return to typing" title="Return to typing" onClick={() => {
					disarm(); cancelModel();
					setHelp(false); setNotice(""); setRows(false); setExpanded(false); setKeyboard(false); setSource(false);
				}}><X /></button>}
			</div>

			{help && <div className="voice-help">
				<dl>
					<dt>Work</dt><dd>“Initial velocity is 5 meters per second.” Pause between steps.</dd>
					<dt>Study</dt><dd>“Open study room”, then “activity three” or “show commands”. Say “back to study room” to switch or “back to lesson” to return.</dd>
					<dt>Play</dt><dd>“Start review”, “start the offline quest”, “open forces lab” or “graph my motion”.</dd>
					<dt>Paper</dt><dd>“Watch my work”, then “add line mass equals five kilograms” and “quiz me on this page”. The camera starts off.</dd>
					<dt>Learning map</dt><dd>“Show my learning map”, “challenge my weakest topic”, “challenge topic two” or “back to map”.</dd>
					<dt>Teach back</dt><dd>“Teach the chimp about tides.” Explain in your own words, then say “your turn” for a local question.</dd>
					<dt>Calculate</dt><dd>{instant && "Say “calculator on” or “calculator off” for this answer. "}“5 times 32” or “Calculate acceleration.”</dd>
					<dt>Preview</dt><dd>“Include calculation” adds an inferred step to your answer. Say “undo” to take it back.</dd>
					<dt>Subscripts</dt><dd>Say “A’s mass times A’s initial x velocity” or “M sub A times V sub A x initial.” Say “V sub B y final” for the other component.</dd>
					<dt>Long equations</dt><dd>Pause as long as you need. Continue with “times”, “plus” or “minus”. Say “new line” to start a separate step.</dd>
					<dt>Define a function</dt><dd>“V of t equals t squared minus four” or “Velocity as a function of time is t squared minus four.”</dd>
					<dt>Evaluate a function</dt><dd>“Evaluate the velocity at three seconds” or “What is v of three?”</dd>
					<dt>Dictate</dt><dd>Brief repeats and hesitations are cleaned up automatically. Start with “literal” to keep repeated words.</dd>
					{freeResponse && <><dt>Free response</dt><dd>Say “part A” to mark a section, “show part A” to revisit your work, or “show question part A” to reread the prompt.</dd></>}
					{instant && <><dt>Move around</dt><dd>“Scroll question down”, “scroll notebook up”, “show line eleven”, or “back to work”.</dd></>}
					<dt>Keep a value</dt><dd>“Distance of one equals this” or “Save that as distance one.” Then try “distance one divided by four.”</dd>
					<dt>Saved values</dt><dd>“Use saved values” puts previous definitions on the page. “Forget saved values” clears that saved list.</dd>
					<dt>Look back</dt><dd>“Show distance one”, “go to line two” or “back to work.”</dd>
					{voice.navigateLesson && <><dt>Lesson</dt><dd>“Reading view”, “wide view”, “previous section”, “next section” or “go to section two”.</dd></>}
					<dt>Revise</dt><dd>“Change time to 2 seconds”, “delete line two”, “clear my work”, “undo” or “redo”.</dd>
					<dt>Ask AI</dt><dd>“Format my work” or “Edit my work, write the last equation as a fraction.” Sends your lines and instruction to your Strong model.</dd>
					{topic && <><dt>Mode</dt><dd>“Practice mode” or “teach mode.”</dd></>}
					<dt>Respond</dt><dd>“Show question”, “choose B”, “confidence 90 percent” or “next problem”.</dd>
					{kind === "choice" && <><dt>Choose</dt><dd>Say “C” to select. “Submit answer C” sends immediately. For tricky letters, use Alpha, Bravo, Charlie or Delta.</dd>
						<dt>Confidence</dt><dd>“Submit answer C with 85 percent confidence.” If you’ve already chosen, say “Submit my answer with 85 percent confidence.”</dd></>}
					{kind !== "reading" && <><dt>Send</dt><dd>{instant ? "“Submit answer” sends your work immediately." : "Say “" + command + "”, then “confirm” or “cancel”."}</dd></>}
					{onResume && <><dt>Resume</dt><dd>“Resume last lesson”, “resume physics” or “open lesson two.”</dd></>}
					<dt>Mic</dt><dd>“Pause” still listens for “resume”. “Stop listening” turns off the mic.</dd>
				</dl>
				<button type="button" onClick={() => setHelp(false)}>Close commands</button>
			</div>}

			{source ? <><textarea className="voice-source" aria-label="Spoken lines" value={sheet.lines.join("\n")}
				onKeyDown={event => { if (event.key === "Enter") event.stopPropagation(); }}
				onChange={event => commit(makeVoiceSheet(event.target.value.split("\n")))} />
				<EquationPreview sheet={sheet} bookmarks={instant}/></>
			: rows && !capturing ? <WorkRows calculator={calculator.current} question={questionText} {...sheet} change={(lines, notes, history) => {
				lastSpoken.current = null;
				commit({ ...typedSheet(lines.join("\n"), notes), lines, notes }, history);
			}}/>
			: <VoiceNotebook work={sheet.work} modelLines={sheet.modelLines} value={value} location={location} partial={partial} onLocate={locate}
				showExample={example}
				onInclude={editing || playing || partial || paused.current ? undefined : () => receive("Include calculation")}
				onEdit={editLine} valuesClosed={valuesClosed} onToggleValues={() => setValuesClosed(!valuesClosed)}
				empty={study?.view === "motion" ? "Dictate your motion values here, one line at a time." : playing ? "Voice is controlling the study room." : kind === "choice" ? "Think out loud or say a letter to select it." : kind === "reading" ? "Think out loud, then say “show question”." : freeResponse ? "Say “part A” and work aloud. Say “new line” to start another step." : "Take your time. Say “new line” to start another step."} />}

			{graphLink}
			{!sheet.work?.variables.length && saved.length > 0 && <div className="voice-saved">
				<button type="button" onClick={restore}>Use saved values</button>
				{saved.map((row, index) => <PathText key={index} text={row}/>)}
			</div>}
			{saveError && <div role="status" className="voice-error">Couldn’t save values on this Mac. Your work is still on the page.</div>}
			{keyboard && <div className="voice-keyboard">
				<input aria-label="Voice command or equation" placeholder="Try “calculate 12 divided by 4”" value={request}
					onChange={e => setRequest(e.target.value)} onKeyDown={e => {
						if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.stopPropagation(); e.preventDefault(); sendTyped(); }
					}}/>
				<button type="button" disabled={!request.trim()} onClick={sendTyped}>Apply</button>
			</div>}
			{keyboard && request && <EquationPreview sheet={instant && !calculator.current ? unaided(preview) : preview}/>}
			{notice && <div className="voice-notice" role="status">{notice}{editing && <button type="button" onClick={() => receive("cancel")}>Cancel</button>}</div>}

			<div className={instant ? "voice-transport" : undefined}>
			{confirmation ? <div role="alert" className="voice-confirm">
				<span>{label}? Say “confirm” or “cancel”.</span>
				<button type="button" onClick={() => receive("cancel")}>Cancel</button>
				<button type="button" onClick={() => receive("confirm")}><Check size={15}/> Confirm</button>
			</div> : <div className="voice-footer">
				{recorder.active ? <button type="button" disabled={recorder.phase === "stopping"} onClick={recorder.stop}><Square size={12} fill="currentColor"/> Stop</button>
					: <button type="button" disabled={recorder.blocked} onClick={recorder.toggle}><Mic size={15}/> Dictate</button>}
				<span>{playing ? "“Back to lesson” returns here" : kind === "reading" ? "Say “show question”" : kind === "choice" ? "“Submit answer” plus a letter sends it" : instant ? "“Submit answer” sends now" : "Say “" + command.toLowerCase() + "”"}</span>
				{standalone && !playing && <button type="button" className="voice-submit" disabled={editing || !value.trim() || canSubmit === false} onClick={() => receive(command)}>{label} <ArrowUpRight size={14} /></button>}
			</div>}
			{(recorder.active || help) && <label className="voice-auto"><input type="checkbox" checked={continued} onChange={e => setContinued(e.target.checked)}/> Resume the mic after tutor replies</label>}
			</div>
		</div>}

		{topic && <div className="cl-topic-tools">
			{modeSwitch}
			{landing && <div className="voice-source-picker">
				{hasMac ? <label><span>Speech</span> <select aria-label="Speech recognition" value={recorder.speechSource} disabled={recorder.active} onChange={e => recorder.setSpeechSource?.(e.target.value as "mac" | "deepgram")}>
					<option value="mac">On this Mac</option><option value="deepgram">Deepgram · Cloud</option>
				</select></label> : <span>Deepgram · Cloud speech</span>}
				<button type="button" aria-label="Type a command" title="Type a command" onClick={() => { focusRequest.current = "command"; setKeyboard(true); }}>
					<Keyboard size={16} aria-hidden/><span>Type a command</span>
				</button>
				<StudyLauncher/>
			</div>}
		</div>}
		{topicActions}
		{recorder.error && <p className="voice-error" role="alert">{recorder.error}</p>}
		<div hidden={!showNative} className="voice-native">
			{typeof children === "function" && !visible && <EquationPreview sheet={sheet} bookmarks={instant}/>}
			{typeof children === "function" ? children({
				value: sheet.markdown === value ? sheet.lines.join("\n") : value, onValueChange: typeNative,
				...(instant && {
					placeholder: kind === "choice" ? "Explain your choice in words or equations." : "Show your work.",
					"aria-label": fieldLabel,
					"aria-describedby": example && !visible ? exampleId : undefined,
				}),
			}) : children}
			{example && !visible && <NotebookExample id={exampleId}/>}
			{typeof children === "function" && !visible && (value || undo.current.length > 0 || redo.current.length > 0) &&
				<div className="voice-native-actions">
					{instant && graphLink}
					{undo.current.length > 0 && <button type="button" onClick={() => receive("undo", "history")}>Undo</button>}
					{redo.current.length > 0 && <button type="button" onClick={() => receive("redo", "history")}>Redo</button>}
					{calcButton}
					{value && <button type="button" onClick={clearWork}>Clear</button>}
				</div>}
		</div>
	</div>
	{composerControls}
	{landing && !draftMode && onResume && !value.trim() && <LessonBookmarks
		lessons={lessons} status={lessonStatus} onOpen={resumeLesson}
		onRetry={() => setReadAttempt(n => n + 1)} showSample={!playing}/>}
	</>;
}
