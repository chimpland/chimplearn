"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { MotionGraph } from "@/src/core";
import type { VoiceAction } from "../voice-commands";
import { Motion } from "./motion";
import { AudioLines, ArrowRight, ChevronLeft, CircleHelp, X } from "lucide-react";
import { Illustration, Lake, FieldNote, type StudyMark } from "./study-art";
import { StudyContext } from "./context";
import { blankProgress, dayStamp, progress, studyStreak, type Progress, type Award } from "./data";
import { activities, activityDestination, labSection, scrollLabSection, studyDestination, type StudyCommand, type StudyView } from "./navigation";
import { dueCards, MINUTE_MS, nextDueTimestamp, type ReviewCard, type ReviewRecord } from "./review-engine";
import { DeskCoach } from "./desk";
import { PhysicsLab } from "./physics-lab";
import type { LabId } from "./lab-engine";
import { Review } from "./review";
import { LearningMap } from "./learning-map";
import { Quest } from "./quest";
import { TeachBack } from "./teach-back";

const titles = {home:"Study room",lab:"Physics lab",review:"Recall",map:"Learning map",quest:"Quests",teach:"Teach the chimp",desk:"Desk Coach",motion:"Motion graph"};
type Panel = {view:StudyView;section?:string;topic?:string;challenge?:number;local?:boolean;lab?:LabId;id:number};
type Editor = (line:string)=>boolean;
const needsCards = (view: StudyView | null) => view === "home" || view === "review" || view === "map";

// PhysicsLab already has a guide that changes with the chosen experiment.
const phrases = {
	home:["“Activity six” opens the offline quest.", "“Watch my work” opens Desk Coach with the camera off."],
	map:["“Show revisit” · “Show all” · “Challenge topic two”", "“Hint” · “Show answer” · “Next card” · “Back to map”"],
	review:["“C” · “A and C” · “Hint” · “Show answer”", "“Next card” · “Next round” · “Practice early”"],
	quest:["“Start the offline quest” or “New quest”", "In a round, try “C”, “hint”, “show answer” or “next card”."],
	teach:["“Start teaching” · “Your turn” · “Use first take”", "“Undo” · “Finish round” · “Teach again” · “New topic”"],
	desk:["“Add line mass equals five kilograms” · “Select equations”", "“Quiz me on this page” · “Show answer” · “Got it” · “Back to page”", "“Freeze page” keeps the text. “Stop camera” clears it."],
	motion:["“Double acceleration” · “At two seconds” · “Show velocity”", "“Insert comparison result” · “Clear comparison”"],
};

function Overview({data,cards,show,unavailable,hasMotion}:{
	data:Progress|null;cards:ReviewCard[]|null;show:(dest:Omit<Panel,"id">,fromTrail?:boolean)=>void;unavailable:boolean;hasMotion:boolean;
}) {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const tick = () => setNow(Date.now());
		const deadline = data && cards && nextDueTimestamp(cards, data.records, now);
		const timer = setTimeout(tick, deadline ? Math.max(1, Math.min(deadline - Date.now(), MINUTE_MS)) : MINUTE_MS);
		document.addEventListener("visibilitychange",tick);
		window.addEventListener("pageshow",tick);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange",tick);
			window.removeEventListener("pageshow",tick);
		};
	},[now, data, cards]);
	const date = new Date(now);
	const today = data?.days[dayStamp(date)] ?? 0;
	const streak = data ? studyStreak(data.days,date) : 0;
	const due = data ? dueCards(cards ?? [],data.records,now) : [];
	const priority = due[0];
	const details:Record<StudyMark,string> = {
		map: unavailable ? "Try loading recent checks again" : cards?.length ? "See your recent lesson checks" : "Group lesson checks by topic",
		review: unavailable ? "Retry lessons or play offline" : cards === null ? "Checking your lessons…" :
			!data ? "Open recall cards" : due.length ? due.length + (due.length === 1 ? " card ready" : " cards ready") :
			cards.length ? "Caught up · Practice early" : "Try a three-card starter",
		teach: "Explain an idea to Pip and revise it",
		motion: hasMotion ? "Compare curves from your notebook" : "Graph motion at constant acceleration",
		lab: "Try four hands-on experiments",
		offline: "Follow a weather balloon · 3 cards",
		desk: "Turn a page into a quiz · Camera off",
		quest: "Build a game with your Strong model",
	};
	const start = priority ? 1 : hasMotion ? 3 : 5;
	const groups = [
		{title:"From your lessons", first:0, end:2},
		{title:"Explore an idea", first:2, end:5},
		{title:"Make it a game", first:5, end:8},
	];
	return <div className="study-index">
		{data && <button className="study-trail" type="button" disabled={!cards} onClick={()=>show(activityDestination(activities[start]),true)}>
			<Lake/>
			<span className="study-bookmark">
				<small>{!cards ? "Study room" : priority ? details.review : hasMotion ? "From your notebook" : "Play offline"}</small>
				<strong>{!cards ? "Checking your lessons…" : priority ? "Review now" : hasMotion ? "Plot your values" : "Weather balloon"} {cards && <ArrowRight size={17}/>}</strong>
				{priority && <span>{priority.lesson}</span>}
			</span>
		</button>}
		<p className="study-prompt">Say <strong>“activity three”</strong> or press a number.</p>
		<div className="study-activities">
			{groups.map(({title,first,end})=><section key={title} aria-label={title}>
				<h3>{title}</h3>
				<div>{activities.slice(first,end).map((activity,offset)=>{
					const kind = "local" in activity ? "offline" : activity.view;
					const number = first + offset + 1;
					return <button key={activity.label} type="button" className="study-activity"
						aria-keyshortcuts={String(number)} onClick={()=>show(activityDestination(activity))}>
						<Illustration kind={kind}/><span><strong>{activity.label}</strong><small>{details[kind]}</small></span>
						<span className="study-number"><span className="sr-only">Activity </span>{number}</span>
					</button>;
				})}</div>
			</section>)}
		</div>
		{data && data.xp > 0 && <div className="study-altitude">
			<strong>{today >= 30 ? "Daily goal reached" : "Today’s goal"} · {today} / 30 XP</strong>
			<div role="progressbar" aria-label="Daily XP goal" aria-valuenow={Math.min(30,today)} aria-valuemin={0} aria-valuemax={30}>
				<i style={{width:Math.min(100,today/30*100)+"%"}}/>
			</div>
			<small>Level {Math.floor(data.xp/100)+1}{streak > 0 && " · " + streak + (streak === 1 ? " day" : " days") + " of practice"}</small>
		</div>}
		<p className="study-note">Your scores stay on this device. A custom quest sends your topic to Strong. Dictation uses your chosen speech provider.</p>
	</div>;
}

export function StudyRoom({path,children}:{path:string; children:ReactNode}) {
	const [panel,setPanel] = useState<Panel|null>(null);
	const active = useRef<Panel|null>(null);
	const body = useRef<HTMLDivElement>(null);
	const heading = useRef<HTMLHeadingElement>(null);
	const entry = useRef<{field:HTMLElement; index:number; input?: HTMLElement} | null>(null);
	const sources = useRef(new Map<symbol,MotionGraph>());
	const [motion,setMotion] = useState<MotionGraph>();
	const project = useCallback((id:symbol,graph:MotionGraph|undefined)=>{
		if (graph) sources.current.set(id,graph);
		else sources.current.delete(id);
		setMotion([...sources.current.values()].at(-1));
	},[]);
	const serial = useRef(0);
	const bookmark = useRef<{number:number; top:number; fromTrail:boolean} | null>(null);
	const [queue,setQueue] = useState<StudyCommand[]>([]);
	const [interim,setInterim] = useState("");
	const [guide,setGuide] = useState(false);
	const [speechSlot,setSpeechSlot] = useState<HTMLDivElement|null>(null);
	const [message,setMessage] = useState("");
	const [data,setData] = useState<Progress>(blankProgress);
	const [progressReady,setProgressReady] = useState(false);
	const [saveFailed,setSaveFailed] = useState(false);
	const [conflict,setConflict] = useState(false);
	const writes = useRef(Promise.resolve());
	const [cards,setCards] = useState<ReviewCard[]|null>(null);
	const [unavailable,setUnavailable] = useState(false);
	const editors = useRef(new Set<Editor>());
	const view = panel?.view ?? null;
	const show = useCallback((dest:Omit<Panel,"id">|null,fromTrail = false)=>{
		// The launcher row is replaced by one return button while open.
		// Preserve keyboard position without moving focus out of dictation inputs.
		if (dest && !active.current) {
			const focus = document.activeElement;
			const field = focus?.closest<HTMLElement>(".voice-field");
			const index = field && focus ? [...field.querySelectorAll(".study-launch button, .study-shortcut")].indexOf(focus) : -1;
			const input = focus?.closest<HTMLElement>("input,textarea,[contenteditable=true]") ?? undefined;
			entry.current = field && (index >= 0 || input) ? {field,index,input} : null;
		}
		if (!dest) bookmark.current = null;
		else if (active.current?.view === "home" && dest.view !== "home") {
			const index = activities.findIndex(item=>item.view===dest.view && ("local" in item)===!!dest.local);
			bookmark.current = {number:index+1,top:body.current?.scrollTop ?? 0,fromTrail};
		}
		active.current = dest ? {...dest,id:++serial.current} : null;
		setPanel(active.current);
		setMessage(""); setQueue([]); setInterim(""); setGuide(false);
		// A map refresh includes new grades from other desktop windows.
		// Hold queued challenge commands until both snapshots are ready.
		if (!dest || dest.view === "map" || dest.view === "home") setProgressReady(false);
		if (dest && needsCards(dest.view)) setCards(null);
	},[]);
	const open = useCallback((view:StudyView|null) => show(view ? {view} : null),[show]);
	useLayoutEffect(()=>{
		const origin = entry.current;
		if (panel) {
			if (!document.activeElement?.closest(".study-panel") || !document.activeElement.matches("input,textarea,[contenteditable=true]")) {
				const round = body.current?.querySelector<HTMLElement>(".study-review[tabindex]");
				(round ?? heading.current)?.focus({preventScroll:true});
			}
		} else if (origin) {
			const buttons = origin.field.querySelectorAll<HTMLButtonElement>(".study-launch button, .study-shortcut");
			const focus = origin.input?.isConnected ? origin.input : buttons[origin.index] ?? buttons[0];
			focus?.focus({preventScroll:true});
			entry.current = null;
		}
	},[panel]);
	// Restore the same page of the index after its asynchronous reload. Never
	// pull focus back from the microphone or a control the learner has reached.
	useLayoutEffect(()=>{
		if (view !== "home" || !progressReady || (!cards && !unavailable) || !bookmark.current) return;
		const {number,top,fromTrail} = bookmark.current;
		bookmark.current = null;
		const list = body.current;
		const item = (fromTrail && list?.querySelector<HTMLElement>(".study-trail")) ||
			list?.querySelector<HTMLElement>('.study-activity[aria-keyshortcuts="'+number+'"]');
		if (!list || !item || document.activeElement !== heading.current) return;
		list.scrollTop = top;
		item.focus({preventScroll:true});
		item.scrollIntoView?.({block:"nearest"});
	},[view,progressReady,cards,unavailable]);
	// Display live speech inside the panel, separate from the queue of finals.
	const caption = useCallback((text:string) => {
		if (!active.current || active.current.view === "motion") return false;
		setInterim(text.length > 56 ? "…" + text.slice(-56) : text);
		return true;
	},[]);
	useLayoutEffect(()=>{ open(null); },[path,open]);
	const register = useCallback((editor:Editor)=>{
		editors.current.add(editor);
		return ()=>{editors.current.delete(editor);};
	},[]);
	function insert(value:string) {
		if (!value.trim() || value.length>4000) return false;
		for (const editor of [...editors.current].reverse()) {
			if (editor(value)) { setMessage("Added to your notebook. Say “back to lesson” to keep writing."); return true; }
		}
		setMessage("Open an active notebook to add your work.");
		return false;
	}
	const route = useCallback((text:string, action:VoiceAction["type"])=>{
		const phrase = text.toLowerCase().trim().replace(/[.!?,]+$/,"").replace(/\s+/g," ");
		// The ref changes synchronously, including between two finals in
		// the same delivery. Only a lab gets the bare playback commands.
		const current = active.current?.view ?? null;
		if ((action === "pause" || action === "resume") &&
			(current !== "lab" || !/^(?:pause|resume)$/.test(phrase))) return false;
		if (current && current !== "lab" && (action === "help" || action === "hideHelp")) {
			setGuide(action === "help"); setMessage("");
			return true;
		}
		const guidePanel = body.current?.parentElement?.querySelector<HTMLElement>("#study-commands:not([hidden])");
		const viewport = guidePanel && guidePanel.scrollHeight > guidePanel.clientHeight ? guidePanel : body.current;
		if (viewport && active.current) {
			if (/^(?:scroll|page) (up|down)$/.test(phrase)) {
				viewport.scrollTop += (phrase.endsWith("up") ? -1 : 1) * viewport.clientHeight * .78;
				return true;
			}
		}
		if (current) setGuide(false);
		const dest = studyDestination(text,current);
		if (dest && dest !== "relay" && /[?？]/.test(text)) {
			if (!current) return false;
			setMessage("Still here. Say the command again to switch activities.");
			return true;
		}
		if (!dest) {
			// Only the graph still accepts dictated notebook lines and local
			// corrections. Leaving the panel explicitly restores tutor actions.
			if (current === "home") {
				setMessage("Say an activity name or “back to lesson” to work with your tutor.");
				return true;
			}
			if (current === "motion" && !["dictate","replace","line","clear","undo","redo"].includes(action)) {
				setMessage("Say “back to lesson” before using tutor commands.");
				return true;
			}
			return false;
		}
		if (dest === "relay") {
			const event = {text,id:++serial.current};
			setQueue(old=>[...old.slice(-12),event]);
		} else show(dest.view ? {...dest,view:dest.view} : null);
		return true;
	},[show]);
	// Each Apple final gets a render, even if several arrive in one batch.
	const ready = progressReady && ((view !== "review" && view !== "map") || cards !== null);
	useLayoutEffect(()=>{
		if (ready && panel?.section) scrollLabSection(body.current, panel.section);
	},[ready,panel]);
	const next = ready ? queue[0] ?? null : null;
	// Queue section requests too. A second final can arrive while the first
	// is still opening the lab or switching experiments.
	const section = view === "lab" && next && labSection(next.text.toLowerCase().trim().replace(/[.!?]+$/, ""));
	useLayoutEffect(()=>{
		if (section) scrollLabSection(body.current, section);
	},[section,next]);
	useEffect(()=>{
		if (!next) return;
		setQueue(old=>old[0]===next ? old.slice(1) : old);
	},[next]);
	const value = useMemo(()=>({view,open,register,route,project,caption,speechSlot,
		speechScope:()=>active.current?.id ?? 0}),[view,open,register,route,project,caption,speechSlot]);
	const visible = !!panel;
	useLayoutEffect(()=>{
		if (!visible) return;
		// Speech delivered before hiding should never start a camera, grant
		// permission or replay a private caption on return after a slow load.
		const forget = () => {
			setQueue([]); setInterim(""); setMessage("");
			if (!progressReady && active.current?.view === "quest" && active.current.topic) open("quest");
		};
		const hide = () => { if (document.hidden) forget(); };
		document.addEventListener("visibilitychange",hide);
		window.addEventListener("pagehide",forget);
		return ()=>{
			document.removeEventListener("visibilitychange",hide);
			window.removeEventListener("pagehide",forget);
		};
	},[visible,progressReady,open]);
	useEffect(()=>{
		if (!visible || progressReady) return;
		let mounted = true;
		void writes.current.then(()=>progress()).then(p=>{
			if (mounted) { setData(p); setSaveFailed(false); setConflict(false); }
		}).catch(()=>{ if (mounted) setSaveFailed(true); }).finally(()=>{if (mounted) setProgressReady(true);});
		return ()=>{mounted=false;};
	},[visible,progressReady]);
	useEffect(()=>{
		if (!needsCards(view)) { setCards(null); return; }
		const abort = new AbortController();
		setUnavailable(false); setCards(null);
		void fetch("/api/study",{cache:"no-store",signal:abort.signal})
			.then(async response=>{
				if (!response.ok) throw Error();
				const body = await response.json();
				if (!Array.isArray(body.cards)) throw Error();
				if (!abort.signal.aborted) setCards(body.cards);
			}).catch(()=>{ if (!abort.signal.aborted) {setUnavailable(true); setCards([]);} });
		return ()=>abort.abort();
	},[view,panel?.id]);
	useEffect(()=>{
		if (!visible) return;
		const escape = (e:KeyboardEvent) => {
			// The app reserves Tab at window capture. Include the microphone
			// portal and recover if grading just disabled the focused choice.
			if (e.key === "Tab" && !e.metaKey && !e.ctrlKey && !e.altKey && !document.querySelector("[aria-modal=true]")) {
				const room = body.current?.parentElement;
				const focus = document.activeElement;
				if (!room || (focus && focus !== document.body && !room.contains(focus))) return;
				const controls = [...room.querySelectorAll<HTMLElement>("button, input, textarea, select, a[href], summary, [tabindex]")]
					.filter(node=>node.tabIndex >= 0 && !node.matches(":disabled") && !node.closest("[inert], [hidden]") && node.getClientRects().length);
				if (!controls.length) return;
				e.preventDefault(); e.stopPropagation();
				if (e.shiftKey) controls.reverse();
				// The heading and review root are focusable entry points outside
				// the tab order. Continue from their actual position in the panel.
				const direction = e.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
				const next = focus && focus!==document.body && controls.find(node=>focus.compareDocumentPosition(node) & direction);
				(next || controls[0])?.focus();
				return;
			}
			if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("[aria-modal=true]")) return;
			e.preventDefault(); e.stopPropagation();
			if (guide) setGuide(false);
			else if (body.current?.querySelector(".plab-help")) route("Hide commands", "hideHelp");
			else open(null);
		};
		window.addEventListener("keydown",escape,true);
		return ()=>window.removeEventListener("keydown",escape,true);
	},[visible,open,guide,route]);
	useEffect(()=>{
		if (!message) return;
		const timer = setTimeout(()=>setMessage(""),5500);
		return ()=>clearTimeout(timer);
	},[message]);
	function earn(event:Award) {
		writes.current = writes.current.then(()=>progress(event)).then(p=>{
			const saved = p.records[event.id];
			if (event.record && (!saved || saved.attempts !== event.record.attempts ||
				saved.last !== event.record.last || saved.due !== event.record.due || saved.streak !== event.record.streak)) {
				setConflict(true);
			}
			setData(p);
		}).catch(()=>setSaveFailed(true));
	}
	const onGrade = (id:string,record:ReviewRecord,points:number)=>earn({id,record,points});
	const reviewProps = {records:data.records,onGrade,command:next};
	return <StudyContext.Provider value={value}>
		{children}
		{panel && <aside className="study-panel lh-no-drag" aria-label="Study room" onKeyDown={e=>{
			e.stopPropagation();
			if (view!=="home" || !progressReady || e.defaultPrevented || e.metaKey || e.altKey || e.ctrlKey || e.repeat ||
				e.nativeEvent.isComposing || (e.target as HTMLElement).closest("input,textarea,select,[contenteditable=true]")) return;
			const item = /^[1-8]$/.test(e.key) && activities[Number(e.key)-1];
			if (item) { e.preventDefault(); show(activityDestination(item)); }
		}}>
			<header>
				{panel.view !== "home" && <button type="button" onClick={()=>open("home")} aria-label="Study room home" title="Study room index" className="study-home"><ChevronLeft size={17}/><small>Index</small></button>}
				<h2 tabIndex={-1} ref={heading}>{titles[panel.view]}</h2>
				<span aria-live="polite" title="Total saved XP">{progressReady && !saveFailed && data.xp>0 ? data.xp+" XP" : ""}</span>
				{panel.view !== "lab" && <button type="button" aria-label="Study voice commands" title="Show commands"
					aria-expanded={guide} aria-controls="study-commands" onClick={()=>setGuide(!guide)}><CircleHelp size={17}/></button>}
				<button type="button" onClick={()=>open(null)} aria-label="Back to lesson" title="Back to lesson (Esc)"><X size={17}/></button>
			</header>
			{panel.view !== "lab" && <section id="study-commands" tabIndex={0} hidden={!guide} aria-label="Voice commands">
				{guide && <>
					{phrases[panel.view].map(line=><p key={line}>{line}</p>)}
					<p>“Back to study room” · “Back to lesson” · “Hide commands”</p>
				</>}
			</section>}
			<div className="study-body" key={panel.id} ref={body}>
				{saveFailed && <p className="study-warning" role="alert">Progress storage unavailable. This round may be missing saved scores or reviews.
					{view === "home" && <button type="button" className="study-secondary" onClick={()=>open("home")}>Retry</button>}
				</p>}
				{conflict && <p className="study-warning" role="alert">This card changed in another window. The saved score and schedule can differ from this round. Return to Study room for the latest results.</p>}
				{unavailable && view==="home" && <div className="study-warning" role="alert">Couldn’t load your lessons.
					<button type="button" className="study-secondary" onClick={()=>open("home")}>Retry lessons</button>
				</div>}
				{!progressReady ? <p className="study-note">Opening your study room…</p> :
				panel.view==="motion" ? <Motion graph={motion} onInsert={insert} command={next}/> :
				panel.view==="desk" ? <DeskCoach onInsert={insert} command={next} queuedThrough={queue.at(-1)?.id ?? 0}/> :
				panel.view==="lab" ? <PhysicsLab initialLab={panel.lab} earned={data.badges} onEarn={(id,points)=>earn({id,points})} onInsert={insert} command={section ? null : next}/> :
				panel.view==="teach" ? <TeachBack topic={panel.topic} command={next} earned={data.badges} onEarn={earn}/> :
				panel.view==="quest" ? <Quest {...reviewProps} topic={panel.topic} local={panel.local}/> :
				panel.view==="map" ? (cards===null ? <p className="study-note" role="status">Finding completed checks…</p> :
					<LearningMap {...reviewProps} cards={cards} challenge={panel.challenge} unavailable={unavailable}
						onRefresh={()=>open("map")} onLeave={()=>open(null)} onStartQuest={()=>show({view:"quest",local:true})}/>) :
				panel.view==="review" ? (cards===null ? <p className="study-note">Finding completed quizzes…</p> :
					cards.length ? <Review {...reviewProps} cards={cards}/> : <div className="study-quest">
						<FieldNote kind="review" title={unavailable ? "Couldn’t load your lessons" : "No completed quizzes here yet"}>
							{unavailable ? "Retry to look for your saved questions." : "Completed lesson checks will appear here for another try."}
						</FieldNote>
						<div className="study-row">
							<button className="study-secondary" type="button" onClick={()=>open("review")}>Retry lessons</button>
							<button className="study-secondary" type="button" onClick={()=>show({view:"quest",local:true})}>Start offline quest</button>
						</div>
						<p className="study-note">You can say either button name.</p>
					</div>) : <Overview show={show} data={saveFailed ? null : data} cards={cards} unavailable={unavailable} hasMotion={!!motion && !("warning" in motion)}/>}
			</div>
			<footer>
				<div className="study-speech" ref={setSpeechSlot}/>
				<div className="study-status" data-hint={!interim && !message || undefined} role="status" aria-live={interim ? "off" : "polite"}>{interim ? <span className="teach-caption"><AudioLines size={15}/>{interim}</span> :
				guide ? "Pause between commands. Say “hide commands” to close this guide." :
				message || (view==="desk" ? "Say “show commands” or “back to lesson”" :
				view==="map" ? "Say “back to map”, “scroll down” or “back to lesson”" :
				view==="teach" ? "Say “new topic” or “back to lesson”" :
				view==="motion" ? "Dictation stays on your page · Say “back to lesson” to close" :
				view==="lab" ? "Say “show predictions”, “show controls” or “back to lesson”" :
				view==="home" ? "Say “back to lesson” or press Esc" : "Say “scroll down” or “back to lesson”")}</div>
			</footer>
		</aside>}
	</StudyContext.Provider>;
}
