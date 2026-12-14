"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { askGuide } from "./data";
import type { RecallCard } from "./page-work";

type Purpose = "hint" | "quiz" | "live";
const permissions = {hint:"Send for hint", quiz:"Send for quiz", live:"Allow live hints"};
type Consent = {purpose:Purpose; text:string; through:number};

export function usePageHelp(text:string, canLive:boolean, settled:boolean, onQuiz:(cards?:RecallCard[])=>void, selected:readonly number[]) {
	const panel = useRef<HTMLElement>(null);
	const [consent,setConsent] = useState<Consent|null>(null);
	const [hint,setHint] = useState("");
	const [waiting,setWaiting] = useState(false);
	const [live,setLive] = useState(false);
	const [sent,setSent] = useState(0);
	const model = useRef<AbortController|null>(null);
	const sharing = useRef(false);
	const last = useRef({text:"",time:0});

	function abort() {
		model.current?.abort();
		model.current = null;
		setWaiting(false);
	}
	function cancel() {
		abort();
		sharing.current = false;
		setLive(false); setConsent(null); setHint(""); setSent(0);
		last.current = {text:"",time:0};
	}
	function refresh() {
		// Changed OCR invalidates old advice. An approved live session can
		// continue, but a one-time permission cannot follow a page change.
		abort(); setHint("");
		if (consent?.purpose !== "live") setConsent(null);
	}
	function ask(purpose:Purpose, through:number) {
		if (document.hidden || (purpose === "live" ? !canLive : !text)) return;
		cancel();
		setConsent({purpose, text, through});
	}

	async function send(purpose:Purpose, source:string) {
		if (model.current || document.hidden || !source || (purpose === "live" && !sharing.current)) return;
		const controller = new AbortController();
		model.current = controller;
		setWaiting(true); setHint("");
		if (purpose === "live") {
			last.current = {text:source,time:Date.now()};
			setSent(n=>n+1);
		}
		try {
			const result = await askGuide({kind:purpose === "quiz" ? "page-quiz" : "coach", text:source},controller.signal);
			if (controller.signal.aborted || document.hidden) return;
			if (purpose === "quiz") {
				if (!result.quiz?.length) throw Error();
				onQuiz(result.quiz);
			} else {
				if (!result.hint) throw Error();
				// Only the excerpt went to the model. Map its references back to
				// the original notebook locally, including disjoint selections.
				const hint = result.hint.replace(/\b(line\s*#?\s*)(\d+)\b/gi,(_,prefix:string,n:string)=>{
					const pageIndex = selected.length ? selected[Number(n)-1] : Number(n)-1;
					if (pageIndex === undefined || pageIndex < 0 || Number(n) > source.split("\n").length) throw Error();
					return prefix + (pageIndex + 1);
				});
				setHint("Model hint · "+hint);
			}
		} catch {
			if (controller.signal.aborted || document.hidden) return;
			cancel();
			if (purpose === "quiz") onQuiz();
			else setHint("No hint from Strong this time. Try the local check above or check your model settings.");
		} finally {
			if (model.current === controller) {
				model.current = null;
				setWaiting(false);
			}
		}
	}

	function confirm(purpose:Purpose, id?:number) {
		// A second final already queued when the disclosure opens cannot
		// grant consent. Require the matching choice after that batch.
		if (!consent || consent.purpose !== purpose || document.hidden ||
			(id !== undefined && id <= consent.through)) return;
		setConsent(null);
		if (purpose === "live") {
			if (canLive) { sharing.current = true; setLive(true); }
		} else if (text === consent.text) void send(purpose,consent.text);
	}

	useLayoutEffect(()=>()=>{
		model.current?.abort();
		sharing.current = false;
	},[]);
	useLayoutEffect(()=>{
		if (!live || waiting) return;
		if (sent >= 6 || !canLive) { sharing.current = false; setLive(false); return; }
		if (!settled || !text || last.current.text === text) return;
		const timer = setTimeout(()=>void send("live",text), Math.max(3500,last.current.time+45_000-Date.now()));
		return ()=>clearTimeout(timer);
	},[live,waiting,sent,canLive,settled,text]);
	useLayoutEffect(()=>{
		if (consent || hint || waiting) panel.current?.scrollIntoView?.({block:"start"});
	},[consent,hint,waiting]);

	function control(words:string, id:number) {
		if (/^(?:stop live hints|cancel(?: hint| quiz| sharing)?|never mind)$/.test(words)) { cancel(); return true; }
		for (const purpose of ["hint","quiz","live"] as const) {
			if (words === permissions[purpose].toLowerCase()) { confirm(purpose,id); return true; }
		}
		return false;
	}

	return {live, waiting, ask, cancel, refresh, control, consent, confirm, hint, sent, panel};
}

export function PageHelp({help, ask, canLive, hasText, paused, selected}:{
	help:ReturnType<typeof usePageHelp>; ask:(purpose:Purpose)=>void; canLive:boolean; hasText:boolean; paused:boolean; selected:number;
}) {
	const {panel, consent, live, waiting, hint, sent, cancel, confirm} = help;
	return <section ref={panel} className="study-share">
		<h3><Sparkles size={16}/> Optional model help</h3>
		{consent ? <>
			{consent.purpose === "live" ?
				<p>Send the current and future changed page text to your configured Strong model for hints. Up to six requests, at least 45 seconds apart. Keep unrelated work out of view. Say “stop live hints” to end sharing.</p> :
				<p>Send only the text below to your configured Strong model once for {consent.purpose === "quiz" ? "a quiz" : "a hint"}?</p>}
			<p>Text only. No images or lesson history. Your provider may be remote and may charge. Canceling can’t recall text already sent.</p>
			{consent.purpose !== "live" && <pre className="desk-preview">{consent.text}</pre>}
			<div className="study-row">
				<button type="button" className="study-primary" onClick={()=>confirm(consent.purpose)}>{permissions[consent.purpose]}</button>
				<button type="button" className="study-secondary" onClick={cancel}>Cancel</button>
			</div>
		</> : live || waiting ? <>
			{live && <p>Sharing changed page text · {sent}/6 sent{paused && " · Waiting for a steady, confident reading"}</p>}
			<button type="button" className="study-secondary" onClick={cancel}>{live ? "Stop live hints" : "Cancel"}</button>
		</> : <>
			<p>Preview {selected ? "the selected lines" : "your page text"} before sharing with Strong. Provider charges may apply.</p>
			<div className="study-row">
				<button type="button" className="study-secondary" disabled={!hasText} onClick={()=>ask("hint")}>Coach this page</button>
				<button type="button" className="study-secondary" disabled={!hasText} onClick={()=>ask("quiz")}>Model quiz</button>
				{canLive && <button type="button" className="study-secondary" onClick={()=>ask("live")}>Start live hints</button>}
			</div>
		</>}
		{(hint || waiting) && <p role="status">{waiting ? "Asking your Strong model…" : hint}</p>}
	</section>;
}
