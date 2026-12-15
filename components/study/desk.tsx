"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FieldNote } from "./study-art";
import { Camera, CameraOff, Check, PencilLine, ShieldCheck, Undo2 } from "lucide-react";
import type { StudyCommand } from "./navigation";
import { canSendLive, minConfidence, pageCue, pageLimit, type Reading } from "./page-reader";
import { usePageCamera } from "./use-page-camera";
import { PageHelp, usePageHelp } from "./page-help";
import { PageQuiz, type Round } from "./page-quiz";
import {
	correctPage, emptyPage, inScope, isEquation, localRecall, paperTarget, transcription, typedPage,
	type PageWork, type RecallCard,
} from "./page-work";

type Props = {command:StudyCommand|null; onInsert:(line:string)=>void; queuedThrough:number};
const percent = (score:number) => Math.round(score*100) + "%";

export function DeskCoach({command,onInsert,queuedThrough}:Props) {
	const [work,setWork] = useState<PageWork>(emptyPage);
	const [history,setHistory] = useState<PageWork[]>([]);
	const [draft,setDraft] = useState<string|null>(null);
	const [message,setMessage] = useState("");
	const [round,setRound] = useState<Round|null>(null);
	const paper = useRef<HTMLElement>(null);
	const quizButton = useRef<HTMLButtonElement>(null);
	const returning = useRef(false);
	const lastCommand = useRef(0);
	const {page,selected} = work;
	const {lines,average} = page;
	const scope = inScope(work);
	const text = transcription(scope);
	const uncertain = scope.some(line=>line.score !== undefined && line.score < minConfidence);
	const cue = useMemo(()=>pageCue(text,uncertain ? 0 : average ?? 1),[text,uncertain,average]);
	const camera = usePageCamera(read, clear);
	const live = camera.state === "live";
	const canLive = live && !camera.paused && !selected.length && draft === null;
	const shareReady = camera.settled && canSendLive(page);
	const help = usePageHelp(text,canLive,shareReady,cards=>quiz(cards ? "model" : "fallback",cards),selected);

	function clear() {
		help.cancel();
		setWork(emptyPage()); setRound(null); setHistory([]); setDraft(null); setMessage("");
	}
	function read(next:Reading) {
		if (transcription(next.lines) !== text || !canSendLive(next)) help.refresh();
		setWork({page:next,selected:[]}); setHistory([]); setDraft(null); setMessage("");
	}
	function start() {
		if (camera.state !== "off") return;
		help.cancel(); setMessage("");
		void camera.start();
	}
	function scan() {
		if (!live) return setMessage("Say “start camera” first, or dictate a line.");
		if (!help.live) help.cancel();
		setMessage(""); camera.readNow();
	}
	function hold() {
		camera.pause(); help.cancel(); setMessage("");
	}
	function freeze() {
		camera.releaseCamera(); help.cancel();
		setMessage("Camera off. Page kept until you leave.");
	}
	function edit() {
		hold(); setDraft(transcription(lines));
	}
	function apply(next:PageWork|string) {
		if (typeof next === "string") return setMessage(next);
		hold();
		setHistory([...history.slice(-19),work]);
		setWork(next); setDraft(null);
		setMessage("Page updated. Say “undo” to go back.");
	}
	function save() {
		if (draft === null) return;
		const next = typedPage(draft);
		apply(typeof next === "string" ? next : {page:next,selected:[]});
	}
	function undo() {
		const previous = history.at(-1);
		if (!previous) return setMessage("No page edits to undo.");
		hold(); setWork(previous); setHistory(history.slice(0,-1));
	}
	function select(ids:number[]|string) {
		hold();
		// An empty selection means the entire page. A misheard number must
		// never widen the scope of the next insert, quiz or sharing preview.
		if (typeof ids === "string") return setMessage(ids + " Selection unchanged.");
		setWork({page,selected:ids});
	}
	function toggle(i:number) {
		select(selected.includes(i) ? selected.filter(id=>id!==i) : [...selected,i].sort((a,b)=>a-b));
	}
	function insert(target:string) {
		const ids = paperTarget(target === "equations" ? "selected equations" : target,work);
		if (typeof ids === "string") return setMessage(ids);
		if (!ids.length) return setMessage("Scan or dictate a line first.");
		if (selected.length && ids.some(id=>!selected.includes(id))) {
			return setMessage("That includes unselected lines. Say “insert selected” or “clear selection” first.");
		}
		// One append to the notebook's data-only editor, never voice dispatch.
		onInsert(transcription(ids.map(i=>lines[i]!)));
		setMessage("");
	}
	function quiz(mode:Round["mode"], cards:RecallCard[]=localRecall(scope)) {
		help.cancel();
		if (!cards.length) return setMessage("Add a complete equation or a few words for a local quiz.");
		camera.releaseCamera();
		setMessage("");
		const source = scope.map((line,i)=>({text:line.text,number:(selected[i] ?? i)+1}));
		setRound({cards,source,mode});
	}
	function ask(purpose:"hint"|"quiz"|"live") {
		if (purpose === "live") {
			if (!canLive) return setMessage("Live hints need active page reading. Start the camera or say “scan now”.");
		} else {
			if (!text) return setMessage("Scan or dictate a line first.");
			camera.pause();
		}
		setMessage("");
		help.ask(purpose,queuedThrough);
	}

	function receive(raw:string, id:number) {
		const phrase = raw.trim().replace(/[.!?]+$/,"").replace(/\s+/g," ");
		const words = phrase.toLowerCase();
		if (/^(?:(?:stop|close) (?:the )?camera|turn (?:the )?camera off|turn off (?:the )?camera|camera off|stop watching)$/.test(words)) {
			if (camera.state !== "off") camera.stop();
			else if (!round) setMessage("Camera already off. Say “clear page” to remove your text.");
			return;
		}
		if (round || document.hidden) return;
		if (/[?？]/.test(raw) && !/^(?:stop live hints|cancel(?: edits?| hint| quiz| sharing)?|never mind)$/.test(words)) {
			setMessage("No action taken. Say the command again when ready.");
			return;
		}
		if (camera.state === "starting" && words === "cancel") return camera.stop();
		if (draft !== null) {
			if (words === "save edits") return save();
			if (/^(?:cancel|cancel edits?)$/.test(words)) { setDraft(null); setMessage(""); return; }
			return setMessage("Say “save edits” or “cancel” before other commands.");
		}
		if (help.control(words,id)) return;
		if (/^(?:start (?:the )?camera|turn (?:the )?camera on|turn on (?:the )?camera|camera on)$/.test(words)) return start();
		if (/^(?:scan(?: now| (?:the |my )?page)?|read (?:the |my )?page)$/.test(words)) return scan();
		if (words === "freeze page") return freeze();
		if (words === "clear page") { camera.pause(); clear(); return; }
		if (words === "edit page" || words === "type instead") return edit();
		if (/^(?:undo(?: page edit)?|scratch that)$/.test(words)) return undo();
		if (words === "clear selection") return select([]);
		if (words === "start live hints") return ask("live");
		if (/^coach (?:this|my) page$/.test(words)) return ask("hint");
		if (/^(?:make a |start )?model quiz$/.test(words)) return ask("quiz");
		if (/^(?:quiz me on (?:this page|my page|these lines|the selection)|page quiz|local quiz)$/.test(words)) return quiz("local");
		const pick = /^select (?:the )?(.+)$/.exec(words);
		if (pick) return select(paperTarget(pick[1]!,work));
		const transfer = /^(?:insert|copy|bring in|add(?= (?:the |last line|page$))) (?:the )?(.+)$/.exec(words);
		if (transfer) return insert(transfer[1]!);
		const corrected = correctPage(phrase,work);
		if (corrected) return apply(corrected);
		setMessage("Try “add line” and an equation, “select line two” or “quiz me on this page”.");
	}

	useEffect(()=>{
		if (!command || lastCommand.current === command.id) return;
		lastCommand.current = command.id;
		receive(command.text,command.id);
	},[command]);
	useLayoutEffect(()=>{
		if (draft !== null) return;
		const focus = selected.at(-1);
		if (focus !== undefined) paper.current?.querySelectorAll(".desk-line")[focus]?.scrollIntoView?.({block:"nearest"});
	},[selected,draft]);

	useLayoutEffect(()=>{
		if (round || !returning.current) return;
		returning.current = false;
		if (document.activeElement === document.body) quizButton.current?.focus();
	},[round]);
	if (round) return <PageQuiz round={round} command={command} leave={()=>{
		returning.current = true;
		setRound(null);
	}}/>;
	return <div className="study-desk">
		{camera.state !== "off" && <div className="study-camera-live">
			<span role="status">{live ? "● Camera on · " + (help.live ? "Live hints" : camera.paused ? "OCR paused" : "Local OCR") : "Opening camera…"}</span>
			<button type="button" onClick={()=>camera.stop()}><CameraOff size={15}/>{live ? "Stop camera" : "Cancel"}</button>
		</div>}
		{camera.state === "off" && draft === null && !lines.length && <FieldNote kind="desk" title="From paper to practice">
			{camera.supported ? "Say “start camera” to read a page, or “add line” followed by an equation." :
				"Type or say “add line” followed by an equation."} Then say “quiz me on this page”.
		</FieldNote>}
		<div className="study-camera" hidden={camera.state === "off"}>
			<video ref={camera.preview} playsInline muted aria-label="Live view of your desk"/>
		</div>
		{camera.status && <p className="study-note" role="status">{camera.status}</p>}
		{draft === null && <div className="study-row">
			{camera.state === "off" && camera.supported && <button type="button" className="study-primary" onClick={start}><Camera size={16}/>Start camera</button>}
			{live && <>
				<button type="button" className="study-secondary" onClick={scan}>Scan now</button>
				{!!lines.length && <button type="button" className="study-secondary" onClick={freeze}>Freeze page</button>}
			</>}
			<button type="button" className={camera.supported ? "study-secondary" : "study-primary"} onClick={edit}><PencilLine size={15}/>{lines.length ? "Edit page" : camera.supported ? "Type instead" : "Type a line"}</button>
		</div>}
		{!camera.supported && <p className="study-note">Camera reading needs the Mac app and a camera. Typing, dictation and local quizzes still work.</p>}
		{camera.error && <p className="study-warning" role="alert">{camera.error}{!!lines.length && " Kept your previous text."}</p>}
		{camera.state === "off" && <p className="study-note"><ShieldCheck size={15}/> Camera off. Frames stay on this Mac. Text sharing with Strong is optional. Dictation uses your chosen speech provider.</p>}
		{message && <p className="study-note" role="status">{message}</p>}
		{draft !== null ? <>
			<label htmlFor="study-reading">One step per line</label>
			<textarea id="study-reading" autoFocus rows={6} maxLength={pageLimit+1} value={draft}
				placeholder="Type or paste a few equations…" onChange={e=>setDraft(e.target.value)}/>
			<div className="study-row">
				<button type="button" className="study-primary" onClick={save}>Save edits</button>
				<button type="button" className="study-secondary" onClick={()=>{setDraft(null);setMessage("");}}>Cancel</button>
			</div>
		</> : <>
			{history.length > 0 && <button type="button" className="study-secondary" onClick={undo}><Undo2 size={15}/>Undo page edit</button>}
			{page.limited && <p className="study-warning">Only complete lines that fit are shown. Move closer to read the rest. Live sharing paused.</p>}
			{!!lines.length && <section className="desk-sheet" ref={paper} aria-label="Page text">
				<div className="desk-heading">
					<strong>Page text</strong>
					<span>{page.limited ? "Partial page" : average === undefined ? "Edited locally" : percent(average) + " average OCR"}</span>
				</div>
				<p className="study-note">Select by number or say “change line two to…” Check signs and powers, even at high confidence.</p>
				<div className="desk-lines">
					{lines.map(({text,score},i)=>
						<button type="button" key={i} className="desk-line" aria-pressed={selected.includes(i)} onClick={()=>toggle(i)}>
							<span>{selected.includes(i) && <Check size={12} aria-hidden/>}{i+1}</span>
							<span>{text}</span>
							<small data-low={score !== undefined && score < minConfidence}>
								{score === undefined ? "—" : (score < minConfidence ? "Check " : "")+percent(score)}
							</small>
						</button>)}
				</div>
				<div className="study-row">
					{lines.some(line=>isEquation(line.text)) && <button type="button" className="study-secondary" onClick={()=>select(paperTarget("equations",work))}>Select equations</button>}
					{selected.length>0 && <button type="button" className="study-secondary" onClick={()=>select([])}>Clear selection</button>}
				</div>
				<p className="desk-scope" role="status">{selected.length ? "Using lines " + selected.map(i=>i+1).join(", ") : "Using the whole page"}</p>
				<div className="study-row">
					<button ref={quizButton} type="button" className="study-primary" onClick={()=>quiz("local")}>Quiz me on this page</button>
					{selected.length ? <button type="button" className="study-secondary" onClick={()=>insert("selected")}>Insert selected</button> :
						<>
							<button type="button" className="study-secondary" onClick={()=>insert("last line")}>Insert last line</button>
							<button type="button" className="study-secondary" onClick={()=>insert("page")}>Insert page</button>
						</>}
				</div>
				<p className="study-note">Quiz locally or insert into your notebook. The notebook saves variables locally. A later submission can include your work.</p>
				<div className="study-cue">{cue}</div>
			</section>}
			{(live || !!lines.length) && <PageHelp help={help} canLive={canLive} paused={!shareReady} ask={ask} selected={selected.length} hasText={!!text}/>}
		</>}
		{live && <p className="study-note"><ShieldCheck size={15}/> “Freeze page” turns off the camera and keeps this text. Stopping the camera, leaving, hiding the window or reaching 30 minutes clears the page.</p>}
	</div>;
}
