"use client";

import { useLayoutEffect, useRef } from "react";
import { ChevronDown, ChevronRight, PencilLine, AlertCircle } from "lucide-react";
import type { formatVoiceWork } from "@/src/core";
import { PathText } from "./file-path-chip";
import { revealInAnswer } from "./answer-navigation";

type Work = ReturnType<typeof formatVoiceWork>;
type Location = { line: number; end?: boolean };

// A page annotation, never a draft line, live-region event or saved value.
export function NotebookExample({ id }: { id?: string }) {
	return <div className="notebook-example" id={id}>
		<span className="sr-only">For example, set x equal to five. On the next line, type or say “x times thirty-two” to calculate 160.</span>
		<span className="notebook-example-line" aria-hidden="true">
			<span>Try a variable</span>
			<span className="notebook-math"><var>x</var> = 5</span>
			<span className="notebook-next">Next line</span>
			<span className="notebook-math"><var>x</var> × 32 → <strong>160</strong></span>
		</span>
	</div>;
}

const atEnd = (el: HTMLElement, horizontal: boolean) => el.scrollHeight - el.scrollTop - el.clientHeight < 3 &&
	(!horizontal || el.scrollWidth - el.scrollLeft - el.clientWidth < 3);

// Keep the step being read through both keystrokes and speech updates.
// Resume following when the learner scrolls back to the end or asks for a line.
export function useNotebookScroll(content: unknown, { location, partial, horizontal = true }: {
	location?: Location; partial?: string; horizontal?: boolean;
}) {
	const node = useRef<HTMLDivElement>(null);
	const following = useRef(true);
	const view = useRef({ width: 0, height: 0 });
	const previous = useRef<Location | undefined>(undefined);
	useLayoutEffect(() => {
		const el = node.current;
		if (!el) {
			following.current = true;
			return;
		}
		const target = location?.end ? el.lastElementChild as HTMLElement | null :
			location && el.querySelector<HTMLElement>('[data-line="' + location.line + '"]');
		const jump = !!target && location !== previous.current;
		previous.current = location;
		function align(aim?: HTMLElement | null) {
			if (!el) return;
			el.scrollTop = aim ? aim.offsetTop - (el.clientHeight - aim.offsetHeight) / 2 : el.scrollHeight;
			if (horizontal && el.clientWidth < el.scrollWidth) {
				el.scrollLeft = aim ? aim.offsetLeft - 8 : el.scrollWidth;
			}
		}
		if (jump) {
			align(location?.end ? undefined : target);
			following.current = atEnd(el, horizontal);
		} else if (following.current) align();
		if (jump && target && el.classList.contains("voice-work")) revealInAnswer(target);
		view.current = { width: el.clientWidth, height: el.clientHeight };
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(() => {
			view.current = { width: el.clientWidth, height: el.clientHeight };
			if (following.current) align();
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, [content, partial, location, horizontal]);
	return {
		ref: node,
		onScroll() {
			const el = node.current;
			if (!el) return;
			// A resize can deliver a clamped scroll offset before the browser
			// reports the new box. Keep the reader's intent through that frame.
			if (el.clientWidth !== view.current.width || el.clientHeight !== view.current.height) return;
			following.current = atEnd(el, horizontal);
		},
	};
}

export function VoiceNotebook({ work, modelLines, value, partial, location, empty, showExample, onLocate, onEdit, onInclude, valuesClosed, onToggleValues }: {
	work?: Work;
	modelLines?: ReadonlySet<number>;
	value: string;
	partial: string;
	location?: Location;
	empty: string;
	showExample?: boolean;
	onLocate: (line: number) => void;
	onEdit: (line: number) => void;
	onInclude?: () => void;
	valuesClosed: boolean;
	onToggleValues: () => void;
}) {
	const page = useNotebookScroll(work ?? value, { location, partial });
	const margin = useNotebookScroll(valuesClosed ? undefined : work?.variables, { location });
	const rows: Work["steps"] = work?.steps ?? (value ? value.split("\n").map((markdown,line) => ({ markdown, line, kind: "text" })) : []);
	const variables = work?.variables ?? [];
	return <div className="voice-paper" data-values-closed={valuesClosed && !!variables.length || undefined}>
		<div {...page} className="voice-work" role="log" aria-label="Your formatted work">
			{rows.map((step, i) => {
				const line = step.line ?? (work ? undefined : i);
				const continuation = line === undefined || (i > 0 && line === rows[i - 1]?.line);
				const incomplete = step.warning === "Incomplete expression";
				const heading = step.kind === "text" && /^Part [A-F1-6]$/.test(step.markdown);
				return <div className="voice-step" key={i} data-kind={step.kind} data-line={line} data-part-heading={heading || undefined}
					data-located={line !== undefined && location?.line === line || undefined}>
					{continuation ? <span className="voice-index" aria-hidden>↳</span> :
						<button type="button" className="voice-index" aria-label={"Edit line " + (line + 1)}
							title={"Edit line " + (line + 1)} onClick={()=>onEdit(line)}>
							<span>{String(line + 1).padStart(2, "0")}</span><PencilLine size={13} aria-hidden/>
						</button>}
					<div><PathText text={step.preview ?? step.markdown}/>
						{(step.composing || incomplete) && <span className="voice-continuing" aria-label="Continue this equation"> …</span>}
						{step.assumedUnit && <small className="voice-assumption">Assumed {step.assumedUnit}</small>}
						{step.inferred && <small className="voice-origin">
							Inferred · preview only
							<button type="button" disabled={!onInclude} onClick={onInclude}
								title="Say “include calculation” or select this button to add the step">Include calculation</button>
						</small>}
						{line !== undefined && !continuation && modelLines?.has(line) && <small className="voice-origin">Model edit · check this line</small>}
						{step.kind === "calculation" && !step.inferred && (continuation || step.calculated) &&
							<small className="voice-origin">Calculated</small>}
						{step.warning && !incomplete && <small className="voice-check"><AlertCircle size={14} aria-hidden/>{step.warning}</small>}
					</div>
				</div>;
			})}
			{!rows.length && !partial && <div className="voice-empty">{empty}</div>}
			{partial && <div className="voice-partial" aria-live="off">{partial}</div>}
		</div>
		{showExample && !rows.length && !partial && <NotebookExample/>}
		{variables.length > 0 && <aside className="voice-values" aria-label="Saved variables">
			<h3><button type="button" className="voice-values-toggle" aria-expanded={!valuesClosed}
				title={valuesClosed ? "Show values" : "Hide values"} onClick={onToggleValues}>
				{valuesClosed ? <ChevronRight size={14} aria-hidden/> : <ChevronDown size={14} aria-hidden/>}
				Values <span>{variables.length}</span>
			</button></h3>
			<div {...margin} hidden={valuesClosed} className="voice-value-list">
			{variables.map(({ id, label, value, line }) =>
				<button type="button" data-line={line} key={id} onClick={() => onLocate(line)}
					title={"Go to line " + (line + 1)} data-located={location?.line === line || undefined}>
					<span className="voice-variable"><PathText text={"$" + label + " = " + value + "$"} /></span>
					<span className="voice-reference"><span className="sr-only">Go to line </span>{String(line + 1).padStart(2, "0")}</span>
				</button>)}
			</div>
		</aside>}
	</div>;
}
