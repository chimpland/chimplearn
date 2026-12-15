"use client";

import { BookOpen, ChevronDown, ListOrdered, Maximize2, MessageCircleQuestion } from "lucide-react";
import { Button } from "./ui/button";
import { createPortal } from "react-dom";
import { LessonSkyline } from "./lesson-skyline";
import { useLessonControls } from "./voice-navigation";
import { WavingChimp } from "./waving-chimp";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { scrollSessionTarget, type SessionScrollContext } from "./session-navigation";

const selector = ".lh-source-passage .lh-prose :is(h1,h2,h3,h4)";
type Section = { node: HTMLElement; title: string };
type ScrollContext = RefObject<SessionScrollContext | null>;
const sectionJump = "chimplearn:section-jump";
const destinations = new WeakMap<HTMLElement, { heading: HTMLElement; scrollTop: number }>();

// Build navigation from rendered tutor headings. Never summarize the lesson
// or index private tools, learner messages, question choices, or a draft.
export function lessonSections(viewport: HTMLElement): Section[] {
	const sections: Section[] = [];
	for (const node of viewport.querySelectorAll<HTMLElement>(selector)) {
		if (node.closest('[hidden], [aria-hidden="true"], [inert], details:not([open]), [data-testid="md-table"]')) continue;
		const label = node.cloneNode(true) as HTMLElement;
		for (const math of label.querySelectorAll(".katex[data-tex]")) math.replaceWith(math.getAttribute("data-tex") ?? "");
		for (const hidden of label.querySelectorAll('button, [aria-hidden="true"], [hidden], .katex-mathml')) hidden.remove();
		const title = label.textContent?.replace(/\s+/g, " ").trim();
		if (title) sections.push({ node, title });
	}
	return sections;
}

function currentIndex(viewport: HTMLElement, sections: Section[]) {
	// Near the end of a lesson several headings can share the same
	// maximum scroll position. Keep the actual target until the user scrolls.
	const chosen = destinations.get(viewport);
	if (chosen) {
		if (Math.abs(viewport.scrollTop - chosen.scrollTop) < 1) {
			const index = sections.findIndex(section => section.node === chosen.heading);
			if (index >= 0) return index;
		}
		destinations.delete(viewport);
	}
	const threshold = viewport.getBoundingClientRect().top + 24;
	let start = 0, end = sections.length;
	while (start < end) {
		const mid = Math.floor((start + end) / 2);
		if (sections[mid]!.node.getBoundingClientRect().top <= threshold) start = mid + 1;
		else end = mid;
	}
	return start - 1;
}

function jump(viewport: HTMLElement, section: Section, context: ScrollContext) {
	if (!viewport.contains(section.node)) return;
	scrollSessionTarget(section.node, viewport, context.current);
	destinations.set(viewport, { heading: section.node, scrollTop: viewport.scrollTop });
	const view = viewport.ownerDocument.defaultView;
	if (view) viewport.dispatchEvent(new view.Event(sectionJump));
	if (!view?.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
		section.node.animate?.([{backgroundColor:"var(--accent)"}, {backgroundColor:"transparent"}], 1050);
	}
}

const numbers = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
	"eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const tens = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

function sectionNumber(value: string) {
	if (/^\d{1,4}$/.test(value)) return Number(value);
	if (numbers.includes(value)) return numbers.indexOf(value);
	const [head, unit, extra] = value.split(/[ -]/);
	if (!head || extra !== undefined || !tens.includes(head)) return;
	const single = unit ? numbers.indexOf(unit) : 0;
	if (single >= 0 && single < 10) return 10 * (tens.indexOf(head) + 2) + single;
}
export function navigateSection(text: string, viewport: HTMLElement | null, context: ScrollContext,
	changeView: (on: boolean) => void): string | undefined {
	const words = text.toLowerCase().trim().replace(/[.,!?]+$/, "").trim().replace(/\s+/g, " ");
	const mode = words.match(/^(?:switch to |open )?(reading|wide) view$/);
	if (mode) {
		changeView(mode[1] === "reading");
		return "";
	}
	const step = words.match(/^(?:go to (?:the )?)?(next|previous) section$/);
	const direct = words.startsWith("go to section ") ? sectionNumber(words.slice("go to section ".length)) : undefined;
	if (!step && direct === undefined) return;
	if (!viewport) return "The lesson is still opening.";
	const sections = lessonSections(viewport);
	if (!sections.length) return "This lesson has no headings yet.";
	const index = direct !== undefined ? direct - 1 :
		currentIndex(viewport, sections) + (step?.[1] === "next" ? 1 : -1);
	const section = sections[index];
	if (!section) return direct !== undefined ? "Choose a section from 1 to " + sections.length + "." :
		index < 0 ? "No earlier section." : "No later section.";
	jump(viewport, section, context);
	return "";
}

// Keep a fixed transcript width chosen in Appearance. With no explicit
// width, open in reading view. The override lasts only for this chat.
export function useLessonReader(chatId: string, width: number | null, viewport: HTMLElement | null, context: ScrollContext) {
	useLessonControls(viewport);
	const [sectionSlot, setSectionSlot] = useState<HTMLSpanElement | null>(null);
	const [override, setOverride] = useState<{ id: string; width: number | null; on: boolean }>();
	const reading = override?.id === chatId && override.width === width ? override.on : width === null;
	const anchor = useRef<{ node: HTMLElement; top: number } | null>(null);
	function changeView(on: boolean) {
		if (reading === on) return;
		if (viewport && viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop > 4) {
			const rect = viewport.getBoundingClientRect();
			const atTop = viewport.ownerDocument.elementFromPoint?.(rect.left + rect.width / 2, rect.top + 24);
			const node = atTop?.closest<HTMLElement>("p, li, h1, h2, h3, h4, tr, .lh-source-passage, .is-user, .is-assistant");
			if (node && viewport.contains(node)) {
				context.current?.stopScroll();
				anchor.current = { node, top: node.getBoundingClientRect().top };
			}
		}
		setOverride({ id: chatId, width, on });
	}
	useLayoutEffect(() => {
		const previous = anchor.current;
		anchor.current = null;
		if (previous && viewport?.contains(previous.node)) {
			viewport.scrollTop += previous.node.getBoundingClientRect().top - previous.top;
		}
	}, [reading, viewport]);
	return {
		reading, sectionSlot, setSectionSlot, toggle: () => changeView(!reading),
		navigate: (text: string) => navigateSection(text, viewport, context, changeView),
	};
}

export function SideQuestionLink({ source, history, onOpen }: {
	source: string; history: boolean; onOpen: (anchor: HTMLButtonElement) => void;
}) {
	const label = history ? "Open side conversation" : "Ask a side question";
	return <div className="mt-1 flex justify-end">
		<Button type="button" variant="ghost" size="icon-xs" data-testid="side-conversation-button" data-side-segment-id={source}
			data-has-history={history} aria-label={label} title={label}
			className={history ? "border border-border/60 text-muted-foreground" : "text-muted-foreground hover:text-foreground"}
			onClick={event => onOpen(event.currentTarget)}>
			<MessageCircleQuestion aria-hidden className="size-3.5" fill="currentColor" fillOpacity={history ? .12 : 0}/>
			<span className="cl-side-label">{history ? "Side conversation" : label}</span>
		</Button>
	</div>;
}

export function ReadingSwitch({ reading, toggle, setSectionSlot }: {
	reading: boolean; toggle: () => void; setSectionSlot?: (slot: HTMLSpanElement | null) => void;
}) {
	const Icon = reading ? BookOpen : Maximize2;
	return <div className="cl-reading-tools">
		{setSectionSlot && <span ref={setSectionSlot} className="cl-section-slot"/>}
		<button type="button" className="lh-no-drag lesson-reading-switch" onClick={toggle}
			aria-pressed={reading} aria-label="Reading view" title={reading ? "Use transcript width" : "Use reading view"}>
			<Icon size={17} aria-hidden/><span>{reading ? "Reading" : "Wide"}</span>
		</button>
	</div>;
}

// Use only real space beside the reading column. React owns the index,
// while the transcript, search anchors and editable work remain untouched.
export function LessonOutline({ viewport, context, bottom, sectionSlot, reading }: {
	viewport: HTMLElement | null; context: ScrollContext; bottom: number; sectionSlot: HTMLSpanElement | null; reading: boolean;
}) {
	const [sections, setSections] = useState<Section[]>([]);
	const [active, setActive] = useState(-1);
	const [width, setWidth] = useState(0);
	const list = useRef<HTMLElement>(null);
	useEffect(() => {
		const column = viewport?.querySelector<HTMLElement>(".lh-transcript-column");
		if (!viewport || !column || typeof ResizeObserver === "undefined") return;
		const measure = () => {
			const rem = parseFloat(getComputedStyle(viewport.ownerDocument.documentElement).fontSize);
			const margin = (viewport.clientWidth - column.offsetWidth) / 2 - 1.75 * rem;
			setWidth(!reading || margin < 10.4 * rem || viewport.clientHeight - bottom < 14 * rem
				? 0 : Math.min(Math.floor(margin), 15 * rem));
		};
		measure();
		const resize = new ResizeObserver(measure);
		resize.observe(viewport);
		resize.observe(column);
		return () => resize.disconnect();
	}, [viewport, bottom, reading]);

	useEffect(() => {
		if (!viewport) return;
		let pending = 0;
		const update = () => {
			pending = 0;
			const next = lessonSections(viewport);
			setSections(next);
			setActive(currentIndex(viewport, next));
		};
		update();
		// Text streaming in ordinary paragraphs never rebuilds the index.
		const observer = new MutationObserver(changes => {
			if (pending) return;
			for (const change of changes) {
				const parent = change.target instanceof Element ? change.target : change.target.parentElement;
				if (parent?.closest(selector) || [...change.addedNodes, ...change.removedNodes].some(node =>
					node instanceof Element && (node.matches("h1,h2,h3,h4") || node.querySelector("h1,h2,h3,h4")))) {
					pending = requestAnimationFrame(update);
					return;
				}
			}
		});
		observer.observe(viewport, { childList: true, subtree: true, characterData: true });
		return () => { observer.disconnect(); if (pending) cancelAnimationFrame(pending); };
	}, [viewport]);
	useEffect(() => {
		if (!viewport || !sections.length) return;
		const onScroll = () => setActive(currentIndex(viewport, sections));
		viewport.addEventListener("scroll", onScroll, { passive: true });
		viewport.addEventListener(sectionJump, onScroll);
		return () => {
			viewport.removeEventListener("scroll", onScroll);
			viewport.removeEventListener(sectionJump, onScroll);
		};
	}, [viewport, sections]);
	useEffect(() => {
		const nav = list.current;
		const target = nav?.querySelector<HTMLElement>('[aria-current="location"]');
		if (!nav || !target) return;
		if (target.offsetTop < nav.scrollTop || target.offsetTop + target.offsetHeight > nav.scrollTop + nav.clientHeight) {
			nav.scrollTop = target.offsetTop - nav.clientHeight / 3;
		}
	}, [active, sections, width]);
	if (!viewport || sections.length < 2) return null;
	// On a narrow page, use the same live index in the title bar. The
	// transcript keeps every pixel and no overlay covers the answer dock.
	if (!width) {
		if (!sectionSlot) return null;
		return createPortal(<label className="cl-sections lh-no-drag" title={sections[active]?.title ?? "Lesson sections"}>
			<ListOrdered size={17} aria-hidden/><span>Sections</span><ChevronDown size={13} aria-hidden/>
			<select aria-label="Lesson sections" value={active}
				onKeyDown={event => {
					if (event.key === "Tab" || event.key === "Escape" || event.metaKey || event.ctrlKey) return;
					event.stopPropagation();
					// The Mac native popup opens on an arrow. Give an already
					// focused index a direct previous/next path, keeping Space for the list.
					if (!event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
						event.preventDefault();
						const target = sections[active + (event.key === "ArrowDown" ? 1 : -1)];
						if (target) jump(viewport, target, context);
					}
				}}
				onChange={event => {
					const target = sections[Number(event.target.value)];
					if (target) jump(viewport, target, context);
				}}>
				{active < 0 && <option value="-1" disabled>Go to section</option>}
				{sections.map((section, i) => <option key={i} value={i}>{i + 1}. {section.title}</option>)}
			</select>
		</label>, sectionSlot);
	}
	return <nav className="lesson-outline" aria-label="Lesson sections" style={{ width, bottom: bottom + 12 }} ref={list}>
		<div className="cl-lesson-sketch" aria-hidden><LessonSkyline/><WavingChimp/></div>
		<h2>In this lesson</h2>
		{sections.map((section, i) =>
			<button key={i} type="button" aria-current={active === i ? "location" : undefined}
				title={section.title} onClick={() => jump(viewport, section, context)}>
				<span>{String(i + 1).padStart(2, "0")}</span><span>{section.title}</span>
			</button>)}
	</nav>;
}
