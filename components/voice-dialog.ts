import type { KeyboardEvent } from "react";

// The host reserves native Tab. Keep the active dialog (or its portaled
// menu) in charge of its own stops, including the narrow section picker.
export function walkPreferences(event: KeyboardEvent<HTMLElement>) {
	if (event.key !== "Tab" || event.altKey || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return;
	const frame = event.currentTarget;
	const focus = document.activeElement;
	if (!frame.contains(focus)) return;
	const stops = [...frame.querySelectorAll<HTMLElement>("button, input, textarea, select, a[href], summary, [tabindex], [contenteditable=true]")]
		.filter(node => node.tabIndex >= 0 && !node.matches(":disabled") && !node.closest("[inert],[hidden]") &&
			node.getClientRects().length && getComputedStyle(node).visibility === "visible");
	event.preventDefault();
	event.stopPropagation();
	if (!stops.length) return;
	const nav = focus?.closest('[data-testid="settings-nav"]');
	if (event.shiftKey) stops.reverse();
	const direction = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
	const next = stops.find(node => !nav?.contains(node) && focus && (focus.compareDocumentPosition(node) & direction));
	(next ?? stops[0])?.focus();
}

// Reflow after a window or font size change can hide a focused field
// without firing a focus event. Only move this dialog’s own scroll area.
export function watchPreferenceFrame(frame: HTMLDivElement | null) {
	if (!frame || typeof ResizeObserver === "undefined") return;
	const observer = new ResizeObserver(() => {
		const active = frame.ownerDocument.activeElement;
		if (!active || active === frame || !frame.contains(active)) return;
		const view = frame.getBoundingClientRect(), field = active.getBoundingClientRect();
		if (field.height > view.height) return;
		if (field.bottom > view.bottom) frame.scrollTop += field.bottom - view.bottom + 6;
		else if (field.top < view.top) frame.scrollTop -= view.top - field.top + 6;
	});
	observer.observe(frame);
	return () => observer.disconnect();
}
