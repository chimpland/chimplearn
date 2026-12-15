"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import type { StudyCommand } from "./navigation";
import type { RecallCard } from "./page-work";

export type Round = {
	cards:RecallCard[];
	source:{text:string; number:number}[];
	mode:"local"|"model"|"fallback";
};

// Self-checks stay in memory. A missed card returns once after the others.
export function PageQuiz({round, command, leave}:{round:Round; command:StudyCommand|null; leave:()=>void}) {
	const {cards,source,mode} = round;
	const [queue,setQueue] = useState(cards);
	const [revealed,setRevealed] = useState(false);
	const [recalled,setRecalled] = useState(0);
	const [attempt,setAttempt] = useState(0);
	const panel = useRef<HTMLElement>(null);
	const last = useRef(0);
	const card = queue[0];
	const line = card && source[card.line-1];
	const retry = attempt >= cards.length;

	function mark(gotIt:boolean) {
		if (!card || !revealed) return;
		if (gotIt) setRecalled(n=>n+1);
		setQueue(!gotIt && !retry ? [...queue.slice(1),card] : queue.slice(1));
		setAttempt(n=>n+1);
		setRevealed(false);
	}
	function restart() {
		setQueue(cards); setRecalled(0); setAttempt(0); setRevealed(false);
	}
	useEffect(()=>{
		if (!command || command.id === last.current) return;
		last.current = command.id;
		const words = command.text.trim().toLowerCase().replace(/[.!?]+$/,"").replace(/\s+/g," ");
		if (/^(?:back to (?:the |my )?(?:page|paper)|end (?:page )?quiz|cancel(?: quiz)?)$/.test(words)) return leave();
		if (!card) {
			if (/^(?:play again|another round|restart quiz)$/.test(words)) restart();
		} else if (/^(?:reveal(?: answer)?|show (?:the )?answer|check answer)$/.test(words)) setRevealed(true);
		else if (/^(?:got it|i got it|correct)$/.test(words)) mark(true);
		else if (/^(?:again|try again|missed it|next card)$/.test(words)) mark(false);
	},[command]);
	useLayoutEffect(()=>{
		// A reveal or self-rating replaces its button. Keep keyboard focus
		// with the current card unless the learner is using another control.
		if (document.activeElement === document.body)
			panel.current?.querySelector<HTMLButtonElement>(".study-primary")?.focus({preventScroll:true});
		panel.current?.scrollIntoView?.({block:"start"});
		if (revealed) panel.current?.querySelector(".study-row")?.scrollIntoView?.({block:"nearest"});
	},[attempt,revealed]);

	return <section className="desk-round" ref={panel} aria-label="Page quiz">
		<div className="study-quest-head">
			<span>Camera off · {mode === "model" ? "Strong quiz" : "Local quiz"}</span>
			<button type="button" onClick={leave}>Back to page</button>
		</div>
		{mode === "fallback" && <p className="study-note" role="status">Strong couldn’t make a quiz. Playing locally.</p>}
		{card && line ? <>
			<div className="desk-progress" aria-hidden>{cards.map((_,i)=><i key={i} data-done={i<attempt}/>)}</div>
			<p className="study-note">{retry ? "Second try" : "Card " + (attempt+1) + " of " + cards.length} · Line {line.number}</p>
			<h2 className="study-title">{mode === "model" ? "Think it through" : "What’s missing?"}</h2>
			<p className="desk-question" aria-live="polite">{card.question}</p>
			{revealed ? <>
				<div className="study-cue" aria-live="polite">
					{mode === "model" && <p>Model suggestion · Check against the source line</p>}
					<strong>{card.answer}</strong>
					<p>Line {line.number} · {line.text}</p>
				</div>
				<div className="study-row">
					<button type="button" className="study-primary" onClick={()=>mark(true)}><Check size={15}/>Got it</button>
					<button type="button" className="study-secondary" onClick={()=>mark(false)}><RotateCcw size={15}/>{retry ? "Missed it" : "Try again"}</button>
				</div>
				<p className="study-note">Check against your paper. {retry ? "This is the last try for this card." : "“Try again” brings this card back once."}</p>
			</> : <>
				<button type="button" className="study-primary" onClick={()=>setRevealed(true)}>Show answer</button>
				<p className="study-note">Recall the answer, then say “show answer”. You score yourself. Your answer stays out of the lesson.</p>
			</>}
		</> : <>
			<h2 className="study-title" role="status">Recalled {recalled} of {cards.length}</h2>
			<p>Self-scored · {attempt-cards.length} second tries · {cards.length-recalled} to revisit</p>
			<button type="button" className="study-primary" onClick={restart}>Play again</button>
		</>}
		<p className="study-note">Only for this round. Nothing goes into your progress history. {mode === "model" && "Check model answers against the source."}</p>
	</section>;
}
