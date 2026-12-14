"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { FieldNote, Illustration } from "./study-art";
import { askGuide, starter } from "./data";
import { Review, type ReviewProps } from "./review";
import type { ReviewCard } from "./review-engine";

export function Quest({topic, local, ...review}:Omit<ReviewProps,"cards"> & {topic?:string;local?:boolean}) {
	const [input,setInput] = useState(topic ?? "");
	const [cards,setCards] = useState<ReviewCard[]>(local ? starter : []);
	const [error,setError] = useState("");
	const [pending,setPending] = useState(false);
	const run = useRef<AbortController|null>(null);
	const scheduled = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const last = useRef(0);
	function interrupt() {
		clearTimeout(scheduled.current);
		scheduled.current = undefined;
		run.current?.abort();
		run.current = null;
	}
	function cancel() {
		interrupt();
		setPending(false);
	}
	function offline() {
		cancel(); setCards(starter); setError("");
	}
	function updateTopic(text: string) {
		if (text.length > 600) return setError("That part would exceed 600 characters. Shorten the topic or say “clear topic”.");
		setInput(text); setError("");
	}
	async function create(text:string) {
		if (run.current || document.hidden || !text.trim()) return;
		if (text.length > 600) return setError("Choose a shorter topic, up to 600 characters.");
		const abort = new AbortController();
		run.current = abort;
		setError(""); setPending(true);
		try {
			const result = await askGuide({kind:"quest",text},abort.signal);
			if (abort.signal.aborted || document.hidden) return;
			if (!result.cards?.length) throw Error("The tutor couldn’t make a quest. Try another topic.");
			setCards(result.cards);
		} catch (error) {
			if (!abort.signal.aborted) setError(error instanceof Error ? error.message : "Couldn’t connect to the tutor.");
		} finally { if (run.current === abort) cancel(); }
	}
	useLayoutEffect(()=>{
		// The deferred request belongs to this screen. A queued "cancel" or
		// hide must retire it even before the first request has been made.
		if (topic && !document.hidden) scheduled.current = setTimeout(()=>{
			scheduled.current = undefined;
			void create(topic);
		},0);
		const hide = () => { if (document.hidden) cancel(); };
		document.addEventListener("visibilitychange",hide);
		window.addEventListener("pagehide",cancel);
		return () => {
			interrupt();
			document.removeEventListener("visibilitychange",hide);
			window.removeEventListener("pagehide",cancel);
		};
	},[topic]);
	useEffect(()=>{
		const command = review.command;
		if (!command || last.current === command.id || cards.length) return;
		last.current = command.id;
		const phrase = command.text.replace(/[.!?]+$/,"").trim();
		if (/^(?:cancel|cancel quest|stop generating)$/.test(phrase.toLowerCase())) return cancel();
		if (pending || scheduled.current !== undefined) return;
		if (/[?？]/.test(command.text) && /^(?:make it|build it|make quest|generate|start challenge|(?:clear|reset) (?:the )?topic)$/i.test(phrase)) return;
		if (/^(?:make it|build it|make quest|generate|start challenge)$/i.test(phrase)) void create(input);
		else if (/^(?:clear|reset) (?:the )?topic$/i.test(phrase)) updateTopic("");
		else if (!/^(?:submit|confirm|send)\b/i.test(phrase)) updateTopic([input.trimEnd(),phrase].filter(Boolean).join(" "));
	}, [review.command]);

	if (cards.length) return <>
		<div className="study-quest-head">
			<span>{cards === starter ? "Offline mission" : "Model quest · Answers may be wrong"}</span>
			<button type="button" onClick={()=>{setInput("");setCards([]);}}>New quest</button>
		</div>
		<Review {...review} cards={cards}/>
	</>;
	return <div className="study-quest">
		<FieldNote kind="quest" title="What should we play?">Pick one idea to explore in three questions. Pause as often as you need.</FieldNote>
		<form onSubmit={e=>{ e.preventDefault(); void create(input); }}>
			<label htmlFor="study-topic">Say a topic, then “build it”</label>
			<textarea id="study-topic" rows={3} maxLength={600} disabled={pending} value={input} onChange={e=>updateTopic(e.target.value)}
				placeholder="Why does a skater spin faster with arms tucked in?"/>
			<div className="study-row">
				<button type="submit" disabled={pending || !input.trim()} className="study-primary"><Sparkles size={15}/>{pending ? "Building…" : "Build it"}</button>
				{pending && <button type="button" className="study-secondary" onClick={cancel}>Cancel</button>}
				{!pending && !!input && <button type="button" className="study-secondary" onClick={()=>updateTopic("")}>Clear topic</button>}
			</div>
		</form>
		<p className="study-note">Building sends your topic to Strong. Your provider may be remote and may charge. Questions last until you leave. Scores stay on your device.</p>
		{error && <p className="study-warning" role="alert">{error}</p>}
		<div className="study-rule">Ready offline</div>
		<button type="button" onClick={offline} className="study-activity"><Illustration kind="offline"/><span><strong>Weather balloon</strong><small>Velocity, a crosswind and a sudden gust</small></span><ArrowRight/></button>
		<p className="study-note">Say “start the offline quest” to play without a model.</p>
	</div>;
}
