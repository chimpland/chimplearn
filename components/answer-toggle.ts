import { actionForBinding, eventBinding } from "@/src/core";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { isDictationActive } from "./dictation-state";
import { useOptionalInteractionLayers } from "./interaction-layers";
import { isInteractionScopeEligible } from "./plugin-input-focus";
import { composingQuestionKey } from "./plugin-question-keys";
import { rightPanelOrigin } from "./right-panel-state";

function rememberFocus(shell: HTMLElement) {
	const field = document.activeElement;
	if (!(field instanceof HTMLElement) || !shell.contains(field)) return;
	const input = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field : null;
	const start = input?.selectionStart, end = input?.selectionEnd, direction = input?.selectionDirection;
	const selection = field.isContentEditable ? window.getSelection() : null;
	const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
	const math = field.tagName === "MATH-FIELD" ? field as HTMLElement & { selection: unknown } : null;
	const mathSelection = math?.selection;
	// MathLive can still consider itself focused after its host is hidden.
	// Restore the actual keyboard target before restoring the math selection.
	const keyboard = math?.shadowRoot?.activeElement;
	return () => {
		if (!shell.contains(field)) return;
		if (keyboard instanceof HTMLElement) keyboard.focus({ preventScroll: true });
		else field.focus({ preventScroll: true });
		if (input && start != null && end != null) input.setSelectionRange(start, end, direction ?? undefined);
		if (math && mathSelection) math.selection = mathSelection;
		if (range && selection && field.contains(range.commonAncestorContainer)) {
			selection.removeAllRanges();
			selection.addRange(range);
		}
	};
}

// Keep the same mounted editor. An explicit fold lasts until the learner
// opens this question again, even when reading at the very bottom.
export function useAnswerToggle(id: string | null, shell: RefObject<HTMLElement | null>,
	expanded: boolean, change: (open: boolean) => void) {
	const controller = useOptionalInteractionLayers();
	const hidden = useRef(false);
	const restore = useRef<ReturnType<typeof rememberFocus>>(undefined);
	const instant = useRef(false);
	const capture = () => {
		if (shell.current) restore.current = rememberFocus(shell.current);
	};
	useLayoutEffect(() => {
		hidden.current = instant.current = false;
		restore.current = undefined;
	}, [id]);
	useLayoutEffect(() => {
		if (!id) return;
		if (expanded && (hidden.current || restore.current)) {
			hidden.current = false;
			restore.current?.();
			restore.current = undefined;
		}
		const toggle = (event: KeyboardEvent) => {
			const shortcut = event.shiftKey ? event.code === "Period" : event.key === "/";
			if (!shortcut || event.metaKey === event.ctrlKey || event.altKey ||
				event.defaultPrevented || composingQuestionKey(event) || rightPanelOrigin(event.target) || isDictationActive()) return;
			const root = shell.current;
			if (!root || !isInteractionScopeEligible(root, controller) || actionForBinding(eventBinding(event))) return;
			event.preventDefault();
			event.stopPropagation();
			if (event.repeat) return;
			if (expanded) {
				capture();
				hidden.current = true;
			}
			instant.current = true;
			change(!expanded);
		};
		document.addEventListener("keydown", toggle, true);
		return () => document.removeEventListener("keydown", toggle, true);
	}, [id, shell, expanded, change, controller]);
	return { hidden, instant, capture };
}
