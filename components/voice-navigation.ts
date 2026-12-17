import { useEffect, useRef, type RefObject } from "react";
import { type InteractionLayersController, useOptionalInteractionLayers } from "./interaction-layers";
import { isInteractionScopeEligible } from "./plugin-input-focus";
import { eventBinding, loadOverrides, resolvePluginShortcuts } from "@/src/core";
import { coreShortcutBindings, pluginShortcutCandidates } from "./plugin-shortcuts";
import { usePlugins } from "./plugins";
import { revealFocused } from "./dock-switch";

// Long sums usually wrap. Give indivisible terms and wide tables one stop
// only when the reader actually needs to pan them. Keep this out of the
// Markdown renderer, the copy source and the ordinary quiz focus order.
const scrollable = ".katex-display,.katex,.lh-nobreak,.voice-equation,[data-testid=md-table] > .overflow-x-auto";
function canPan(el: HTMLElement) {
	return el.matches(scrollable) && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 &&
		getComputedStyle(el).overflowX === "auto";
}

function focusControl(el: HTMLElement) {
	if (el === el.ownerDocument.activeElement) return;
	const wide = canPan(el);
	if (wide || el.matches("a[href],summary,.cl-example input[type=range]")) {
		const temporary = wide && !el.hasAttribute("tabindex");
		if (temporary) el.tabIndex = -1;
		const onKey = (event: KeyboardEvent) => {
			if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
			// These keys otherwise change the quiz selection, confidence or answer.
			if (event.key.startsWith("Arrow") || /^(Enter| |[1-9])$/.test(event.key)) event.stopPropagation();
			if (!wide || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
			event.preventDefault();
			el.scrollLeft += (event.key === "ArrowRight" ? 1 : -1) * Math.max(32, el.clientWidth / 3);
		};
		el.addEventListener("keydown", onKey);
		el.addEventListener("blur", () => {
			if (temporary) el.removeAttribute("tabindex");
			el.removeEventListener("keydown", onKey);
		}, { once: true });
	}
	el.focus();
}

// Host capture reserves Tab for the active workspace. The index, sample and
// lesson starters need a control walk of their own, including contenteditable
// topics and the sample's focusable chapter headings. Leave the live answer
// cycle, dialogs, chain picker and plugin surfaces to their existing owners.
export function walkNotebook(event: KeyboardEvent, layers: InteractionLayersController) {
	if (event.ctrlKey || event.altKey || event.metaKey || layers.getEventOwner(event)) return false;
	const focus = document.activeElement;
	const page = [...document.querySelectorAll<HTMLElement>("[data-notebook-page]")].find(el => el.getClientRects().length > 0);
	const sidebar = document.querySelector<HTMLElement>("aside.sidebar-motion:not([inert])");
	const drawer = sidebar?.closest("[data-sidebar-drawer]");
	if (!page && !sidebar?.contains(focus)) return false;
	if (focus && focus !== document.body && !sidebar?.contains(focus) && !page?.contains(focus)) return false;
	// Shift+Tab in the writer still changes thinking level.
	if (event.shiftKey && focus?.closest(".voice-field [role=textbox]")) return false;
	const controls = "a[href],button,input,select,textarea,[contenteditable=true],summary,[tabindex]," + scrollable;
	const roots = drawer ? [sidebar] : [sidebar, page];
	const all = roots.flatMap(root => root ? [...root.querySelectorAll<HTMLElement>(controls)] : []);
	if (event.shiftKey) all.reverse();
	const direction = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
	const usable = (el: HTMLElement) => (el.tabIndex >= 0 || el.matches("[contenteditable=true]:not([tabindex])") || canPan(el)) && el.getClientRects().length && isInteractionScopeEligible(el, layers);
	const next = focus && focus !== document.body && all.find(el => (focus.compareDocumentPosition(el) & direction) && usable(el));
	// From the end of a docked sidebar, let Tab enter the live lesson.
	if (!next && !page && !drawer) return false;
	const target = next || all.find(usable);
	if (!target) return false;
	focusControl(target);
	return true;
}


// When a picker closes, its focused controls disappear. Restore the trigger
// only if focus is unclaimed. Clearing the last pick can remove the trigger.
export function useTopicPickerReturn(open: boolean, writer: RefObject<HTMLElement | null>) {
	const trigger = useRef<HTMLButtonElement>(null);
	const wasOpen = useRef(false);
	const controller = useOptionalInteractionLayers();
	useEffect(() => {
		if (wasOpen.current && !open && document.activeElement === document.body) {
			const next = trigger.current ?? writer.current;
			if (next && isInteractionScopeEligible(next, controller)) next.focus();
		}
		wasOpen.current = open;
	}, [open, controller, writer]);
	return trigger;
}

// A floating question has its own writer and controls. The docked
// companion already belongs to the right panel's keyboard traversal.
export function walkSideQuestion(event: React.KeyboardEvent<HTMLElement>) {
	if (event.key !== "Tab" || event.metaKey || event.altKey || event.ctrlKey) return false;
	const controls = [...event.currentTarget.querySelectorAll<HTMLElement>("button,textarea,a[href]")]
		.filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length);
	if (!controls.length) return false;
	event.preventDefault();
	event.stopPropagation();
	const index = controls.indexOf(event.target as HTMLElement);
	controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
	return true;
}

// Plain Tab still moves between choices and the writer. F6 explicitly visits
// the extra controls on a lesson page. Never enter a modal or plugin view
// through this walk, or intercept keys owned by the companion panel.
const lessonGroups = [
	"header:has(.cl-reading-tools)",
	".lesson-outline",
	".lh-transcript-column",
	"[data-answer-prompt]",
	"[data-answer-editor]",
	'[data-testid="side-thread-popover"]',
];

export function useLessonControls(viewport: HTMLElement | null) {
	const controller = useOptionalInteractionLayers();
	const { manager } = usePlugins();
	useEffect(() => {
		const surface = viewport?.closest<HTMLElement>("[data-session-surface]");
		if (!surface || surface.hasAttribute("data-notebook-page")) return;
		const doc = surface.ownerDocument;
		let origin: HTMLElement | null = null;
		let caret: Range | undefined;
		const reset = () => { origin = null; caret = undefined; };
		const keydown = (event: KeyboardEvent) => {
			if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
			if (event.key !== "F6" && !(origin && (event.key === "Tab" || event.key === "Escape"))) return;
			if (event.key === "F6") {
				// An assigned shortcut wins. Only query bindings on this key,
				// never for each keystroke or streaming lesson update.
				const binding = eventBinding(event);
				const overrides = loadOverrides();
				const assigned = coreShortcutBindings(overrides);
				if (event.defaultPrevented || assigned.has(binding)) return reset();
				if (manager) {
					const candidates = pluginShortcutCandidates(manager.getSnapshot().plugins);
					if (resolvePluginShortcuts(candidates, overrides, assigned).some(row =>
						row.status === "active" && row.binding === binding)) return reset();
				}
			}
			const focus = doc.activeElement as HTMLElement | null;
			if (!focus || (focus !== doc.body && !surface.contains(focus)) || focus.closest("[data-right-panel-entry]")
				|| controller?.getEventOwner(event) || !isInteractionScopeEligible(surface, controller)) return reset();
			// Focus entering a text field via a button starts normal editing.
			if (origin && focus.matches('textarea, [contenteditable=true], input:not([type=checkbox],[type=range])')) {
				reset();
				if (event.key !== "F6") return;
			}
			if (event.key === "Escape") {
				if (!origin) return;
				event.preventDefault();
				event.stopPropagation();
				controller?.claimEscape(event);
				const target = origin;
				const range = caret;
				reset();
				if (!isInteractionScopeEligible(target, controller)) return;
				if (target === doc.body) focus.blur();
				else target.focus({ preventScroll: true });
				if (range && target.contains(range.commonAncestorContainer)) {
					const selection = doc.getSelection();
					selection?.removeAllRanges();
					selection?.addRange(range);
				}
				// The prompt and writer can be on different screens in a
				// stacked dock. Reveal the writer without scrolling the lesson.
				const dock = target.closest<HTMLElement>("[data-dock-viewport]");
				if (dock) revealFocused(dock);
				return;
			}
			const groups = lessonGroups.map(selector => {
				const candidates = surface.querySelectorAll<HTMLElement>(selector + " :is(button,select,input[type=checkbox],.cl-example input[type=range],a[href],summary," + scrollable + ")");
				return [...candidates].filter(el => !el.hasAttribute("data-kbdrow") && (el.tabIndex >= 0 || canPan(el)) &&
					el.getClientRects().length && isInteractionScopeEligible(el, controller));
			}).filter(group => group.length);
			if (!groups.length) return reset();
			const step = event.shiftKey ? -1 : 1;
			const items = groups.flat();
			let next: HTMLElement | undefined;
			if (event.key === "F6") {
				const current = groups.findIndex(group => group.includes(focus));
				const index = current < 0 ? (step < 0 ? groups.length - 1 : 0) : (current + step + groups.length) % groups.length;
				next = groups[index]?.[0];
			} else {
				const at = items.indexOf(focus);
				if (at < 0) return reset();
				next = items[(at + step + items.length) % items.length];
			}
			if (!next) return;
			if (!origin) {
				origin = focus;
				const selection = doc.getSelection();
				if (selection?.rangeCount && focus.contains(selection.focusNode)) caret = selection.getRangeAt(0).cloneRange();
			}
			event.preventDefault();
			event.stopPropagation();
			focusControl(next);
		};
		doc.addEventListener("keydown", keydown, true);
		doc.addEventListener("pointerdown", reset, true);
		return () => {
			doc.removeEventListener("keydown", keydown, true);
			doc.removeEventListener("pointerdown", reset, true);
		};
	}, [controller, viewport, manager]);
}
