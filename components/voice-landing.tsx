"use client";

import { useId } from "react";
import { ArrowRight, ArrowUpRight, BookOpen, Dumbbell, RotateCcw } from "lucide-react";
import { LessonSkyline } from "./lesson-skyline";
import { WavingChimp } from "./waving-chimp";
import { SampleBookmark, sampleSession } from "./sample-session";
import type { recentLessons } from "./voice-lessons";

export type LessonMode = "teach" | "practice";

export function LessonModeSwitch({ mode, onChange, disabled }: {
	mode: LessonMode;
	onChange: (mode: LessonMode) => void;
	disabled: boolean;
}) {
	return <div role="group" aria-label="Lesson mode" className="cl-mode" data-testid="home-mode-switch">
		{(["teach", "practice"] as const).map(item => {
			const Icon = item === "teach" ? BookOpen : Dumbbell;
			return <button type="button" key={item} aria-pressed={item === mode} disabled={disabled}
				data-testid={`home-mode-${item}`} onClick={() => onChange(item)}>
				<Icon size={15} aria-hidden/>{item === "teach" ? "Learn" : "Practice"}
			</button>;
		})}
	</div>;
}

export function VoiceMasthead({ draft }: { draft?: LessonMode }) {
	const arc = useId();
	if (draft) return <div className="cl-draft-heading">
		<div className="cl-draft-scene"><LessonSkyline/><WavingChimp/></div>
		<div>
			<h1>{draft === "practice" ? "New practice session" : "New lesson"}</h1>
			<p>{draft === "practice" ? "Pick nodes from your knowledge graph, describe what you want to practice, or bring your own problem." :
				"Tell the tutor what you want to learn. You can attach your notes or a question."}</p>
		</div>
	</div>;
	return <div className="cl-masthead">
		<LessonSkyline/>
		<div className="voice-eyebrow">
			<WavingChimp/>
			<span>Chimplearn</span>
			<svg className="cl-wordmark" viewBox="0 0 600 150" aria-hidden="true">
				<defs><path id={arc} d="M 30 125 Q 300 0 570 125"/></defs>
				<text><textPath href={`#${arc}`} startOffset="50%" textAnchor="middle">chimplearn</textPath></text>
			</svg>
		</div>
		<h1 className="font-title">
			<svg className="cl-swoop" viewBox="0 0 91 49" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
				<path d="M 86 42 C 65 47 40 37 44 25 C 48 12 68 32 51 36 C 33 41 17 22 7 7 M 7 20 L 6 5 L 21 10"/>
			</svg>
			Think out loud.
		</h1>
	</div>;
}

// The numbers are the same ranks used by “open lesson two”. The worked
// sample stays outside that list, including when saved sessions fail to load.
export function LessonBookmarks({ lessons, status, onOpen, onRetry, showSample }: {
	lessons: Awaited<ReturnType<typeof recentLessons>>;
	status: "loading" | "ready" | "failed";
	onOpen: (id: string) => void;
	onRetry: () => void;
	showSample: boolean;
}) {
	if (status === "loading") return null;
	if (!lessons.length && status === "ready") {
		return showSample && <button type="button" data-testid="open-sample" className="cl-worked"
			onClick={() => onOpen(sampleSession.id)}>
			<SampleBookmark/>
			<span><strong>{sampleSession.title}</strong>
				<span>Explore a worked lesson and try the experiment. No account needed.</span>
			</span>
			<ArrowRight size={19} aria-hidden/>
		</button>;
	}
	return <>
		{status === "failed" ? <div className="voice-recent" role="status">
			<button type="button" data-testid="retry-recent" onClick={onRetry}>
				<span className="voice-lesson-name">Couldn’t load recent lessons</span><RotateCcw size={15} aria-hidden/>Retry
			</button>
		</div> : <nav className="voice-recent" aria-label="Recent lessons">
			{lessons.slice(0, 3).map(({ id, title, updatedAt }, i) =>
				<button type="button" key={id} title={title} onClick={() => onOpen(id)}>
					<span className="voice-lesson-number">{i + 1}</span>
					<span className="voice-lesson-name">
						{i === 0 && <span className="cl-resume">Resume</span>}
						<span>{title.trim() || "Untitled lesson"}</span>
					</span>
					{Number.isFinite(Date.parse(updatedAt)) && <time dateTime={updatedAt}>
						{new Date(updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
					</time>}
					{i === 0 ? <ArrowRight size={19} aria-hidden/> : <ArrowUpRight size={16} aria-hidden/>}
				</button>)}
		</nav>}
		{showSample && <button type="button" className="cl-example-link" data-testid="open-sample"
			onClick={() => onOpen(sampleSession.id)}><BookOpen size={15} aria-hidden/>Open sample lesson</button>}
	</>;
}
