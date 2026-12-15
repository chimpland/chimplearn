"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpToLine, BookOpen, Columns2, MoveHorizontal } from "lucide-react";
import { freeResponsePart } from "./voice-commands";
import { scrollNearest } from "./dock-switch";

type Part = { name: string; node: HTMLElement };

// Index visible question blocks only. A reference to "(b)" in the middle
// of a paragraph, a formula, or a rubric is not a new question part.
export function promptParts(panes: HTMLElement): Part[] {
	const parts: Part[] = [];
	for (const node of panes.querySelectorAll<HTMLElement>("[data-prompt-text] :is(p, li, h2, h3, h4)")) {
		if (node.closest('[hidden], [aria-hidden="true"], details:not([open]), pre, table, blockquote')) continue;
		const start = node.textContent?.trimStart().slice(0, 48);
		const match = start?.match(/^(?:\(([a-f1-6])\)|part\s+([a-f1-6])[.:)]?|([a-f])\))(?=\s|$)/i);
		const name = (match?.[1] ?? match?.[2] ?? match?.[3])?.toUpperCase();
		if (name && !parts.some(part => part.name === name)) parts.push({name, node});
	}
	return parts;
}

// Never scroll the lesson transcript when reading inside its answer dock.
export function revealInAnswer(target: HTMLElement) {
	const editor = target.closest<HTMLElement>("[data-answer-editor]");
	for (let area = target.parentElement; area; area = area.parentElement) {
		if (area.matches("[data-answer-editor], .voice-field, .voice-pad, [data-dock-viewport]") && area.clientHeight > 0) {
			// Show the notebook controls with the requested line whenever
			// the entire editor will fit. The line itself takes priority.
			const whole = area.hasAttribute("data-dock-viewport") && editor && editor.offsetHeight + 4 <= area.clientHeight;
			scrollNearest(area, whole ? editor : target, 2);
		}
		if (area.matches("[data-dock-viewport], [data-session-surface]")) break;
	}
}

function promptScroller(panes: HTMLElement) {
	const prompt = panes.querySelector<HTMLElement>("[data-answer-prompt]");
	if (!prompt) return;
	for (let el: HTMLElement | null = prompt; el; el = el.parentElement) {
		if (el.clientHeight && el.scrollHeight > el.clientHeight && el.matches("[data-answer-prompt], [data-dock-scroll-area], [data-dock-viewport]")) return el;
		if (el.hasAttribute("data-dock-viewport")) break;
	}
	return prompt.clientHeight ? prompt : prompt.closest<HTMLElement>("[data-dock-scroll-area]") ?? prompt;
}

const highlights = new WeakMap<HTMLElement, Animation>();
const partJump = "chimplearn:prompt-jump";

export function showPrompt(panes: HTMLElement, name?: string) {
	const area = promptScroller(panes);
	const node = name ? promptParts(panes).find(part => part.name === name)?.node : undefined;
	if (!area || (name && !node)) return false;
	highlights.get(panes)?.cancel();
	highlights.delete(panes);
	if (node) {
		const bar = panes.querySelector<HTMLElement>("[data-prompt-title]");
		area.scrollTop += node.getBoundingClientRect().top - area.getBoundingClientRect().top - (bar?.offsetHeight ?? 0) - 10;
		const view = node.ownerDocument.defaultView;
		if (node.animate && !view?.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
			highlights.set(panes, node.animate([{backgroundColor:"var(--page-wash)"}, {backgroundColor:"transparent"}], 1100));
	} else area.scrollTop = 0;
	if (!area.hasAttribute("data-dock-viewport")) revealInAnswer(area);
	const Event = panes.ownerDocument.defaultView?.CustomEvent;
	if (Event) panes.dispatchEvent(new Event(partJump, { detail: name ?? "" }));
	return true;
}

export function PromptTitle({ children, question, className }: {
	children: ReactNode; question?: string; className: string;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const [names, setNames] = useState<string[]>([]);
	const [part, setPart] = useState("");
	const [wide, setWide] = useState(false);
	// Measure the actual wrapped question, including details. Extra lines in
	// the options shouldn't reserve space at the expense of a shorter stem.
	useLayoutEffect(() => {
		const stem = ref.current?.closest<HTMLElement>("[data-question-part]");
		const panes = stem?.closest<HTMLElement>("[data-answer-panes]");
		if (!panes || !stem || !panes.querySelector("[data-question-options]") || typeof ResizeObserver === "undefined") return;
		const measure = () => panes.style.setProperty("--stem-height", Math.ceil(stem.getBoundingClientRect().height) + "px");
		measure();
		const resize = new ResizeObserver(measure);
		resize.observe(stem);
		return () => {
			resize.disconnect();
			panes.style.removeProperty("--stem-height");
		};
	}, []);
	useLayoutEffect(() => {
		const title = ref.current;
		const panes = title?.closest<HTMLElement>("[data-answer-panes]");
		if (!title || !panes || names.length < 2) return;
		// Several parts may fit on the final screen. Keep the requested
		// part marked until an actual scroll changes the reading position.
		let destination: number | undefined;
		const choose = (event: Event) => {
			destination = promptScroller(panes)?.scrollTop;
			setPart((event as CustomEvent<string>).detail);
		};
		const dock = panes.closest<HTMLElement>("[data-dock-viewport]") ?? panes;
		const follow = (event: Event) => {
			if (event.target instanceof Element && event.target.closest("[data-answer-editor]")) return;
			const area = promptScroller(panes);
			if (!area || area !== event.target || area.scrollTop === destination) return;
			destination = undefined;
			const edge = title.getBoundingClientRect().bottom + 16;
			setPart(area.scrollTop < 1 ? "" : promptParts(panes).findLast(entry => entry.node.getBoundingClientRect().top < edge)?.name ?? "");
		};
		panes.addEventListener(partJump, choose);
		dock.addEventListener("scroll", follow, true);
		return () => {
			panes.removeEventListener(partJump, choose);
			dock.removeEventListener("scroll", follow, true);
		};
	}, [names]);
	useLayoutEffect(() => {
		const panes = ref.current?.closest<HTMLElement>("[data-answer-panes]");
		if (!panes || !question) return;
		const update = () => {
			const next = promptParts(panes).map(part => part.name);
			setNames(before => before.join() === next.join() ? before : next);
		};
		update();
		const body = panes.querySelector("[data-prompt-text]");
		if (!body || typeof MutationObserver === "undefined") return;
		const observer = new MutationObserver(update);
		observer.observe(body, { childList:true, subtree:true, characterData:true });
		return () => observer.disconnect();
	}, [question]);
	function go(name?: string) {
		const panes = ref.current?.closest<HTMLElement>("[data-answer-panes]");
		if (panes) showPrompt(panes, name);
	}
	return <div ref={ref} className={className} data-prompt-title="">
		<span><BookOpen size={16} aria-hidden/><span>{children}</span></span>
		{!question && <button type="button" className="cl-widen" aria-pressed={wide}
			title={wide ? "Restore notebook width" : "Give the question more room"}
			onClick={() => setWide(!wide)}>
			{wide ? <Columns2 size={15} aria-hidden/> : <MoveHorizontal size={15} aria-hidden/>}
			{wide ? "Restore split" : "Widen question"}
		</button>}
		{question && names.length >= 2 && <nav aria-label="Question parts"
			onKeyDown={e => { if (e.key === "Enter" || e.key === " ") e.stopPropagation(); }}>
			<button type="button" onClick={()=>go()} aria-label="Start of question" aria-current={!part ? "location" : undefined}><ArrowUpToLine size={17} aria-hidden/><span>Start</span></button>
			{names.map(name=><button key={name} type="button" data-prompt-jump={name}
				aria-label={"Show question part " + name} aria-current={part === name ? "location" : undefined} onClick={()=>go(name)}>{name}</button>)}
		</nav>}
	</div>;
}

export function navigateAnswer(field: HTMLElement | null, text: string): string | undefined {
	const panes = field?.closest<HTMLElement>("[data-answer-panes]");
	if (!panes) return;
	const words = text.toLowerCase().trim().replace(/[.,!?]+$/, "").replace(/\s+/g," ");
	const part = /^(?:go to|show|read) (?:the )?(?:(?:question|problem) (part \w+)|(part \w+) of (?:the )?(?:question|problem))$/.exec(words);
	if (part) {
		const name = freeResponsePart(part[1] ?? part[2]!)?.heading.slice(5);
		if (name) return showPrompt(panes,name) ? "" : "I couldn’t find that part in the question.";
	}
	if (/^(?:go to|show) (?:the )?(?:start|top) of (?:the )?(?:question|problem)$/.test(words)) {
		showPrompt(panes);
		return "";
	}
	const move = /^scroll (?:the )?(question|problem|choices|options|notebook|work|answer) (up|down|to the (?:top|bottom))$/.exec(
		words.replace(/^scroll (up|down) (?:in )?(?:the )?(\w+)$/, "scroll $2 $1"));
	if (!move) return;
	const what = move[1]!, way = move[2]!;
	const scroll = promptScroller(panes);
	const options = panes.querySelector<HTMLElement>("[data-question-options]");
	const area = /^(?:question|problem)$/.test(what) ? scroll :
		/^(?:choices|options)$/.test(what) ? (options && (options.clientHeight < options.scrollHeight ? options : scroll)) :
		field?.querySelector<HTMLElement>(".voice-work, .voice-source");
	if (!area) return "That section isn’t open.";
	const header = area === scroll ? panes.querySelector<HTMLElement>("[data-prompt-title]") : null;
	const obscured = header && area.contains(header) && header.ownerDocument.defaultView?.getComputedStyle?.(header)?.position === "sticky" ? header.offsetHeight : 0;
	const outer = area.closest<HTMLElement>("[data-dock-viewport]");
	const height = Math.min(area.clientHeight, outer?.clientHeight || area.clientHeight);
	const step = Math.max((height - obscured) * .72, 1);
	area.scrollTop = way === "to the top" ? 0 : way === "to the bottom" ? area.scrollHeight :
		area.scrollTop + (way === "up" ? -step : step);
	if (!area.hasAttribute("data-dock-viewport")) revealInAnswer(area);
	return "";
}
