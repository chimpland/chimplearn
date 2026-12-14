"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, Check, RotateCcw, Sparkles, Star, Undo2 } from "lucide-react";
import { isTeachBackQuestion, localTeachBackQuestion, teachBackIssue, teachBackLimits, type TeachBackRequest } from "@/src/core";
import { correctVoiceLines, parseVoiceAction } from "../voice-commands";
import { askGuide, dayStamp, type Award } from "./data";
import type { StudyCommand } from "./navigation";
import { Pip } from "./pip";

const steps = [
	{ id: "explain", name: "Explain", label: "First take", points: 5, hint: "Start with the big idea in your own words." },
	{ id: "detail", name: "Explore", label: "Your answer", points: 5, hint: "Talk me through one detail." },
	{ id: "revise", name: "Revise", label: "Second take", points: 10, hint: "Tell it again with your new detail." },
] as const;

type Take = { text: string; points: number; question: string; model: boolean };
type Props = { topic?: string; command: StudyCommand | null; earned: string[]; onEarn: (award: Award) => void };

function stampId(step: typeof steps[number]) {
	return "local:teach:" + dayStamp(new Date()) + ":" + step.id;
}

function Stamps({ takes, started, earned }: { takes: Take[]; started: boolean; earned: string[] }) {
	return <ol className="teach-stamps" aria-label="Teaching progress">
		{steps.map((step, i) => {
			const take = takes[i];
			const points = take?.points ?? (earned.includes(stampId(step)) ? 0 : step.points);
			return <li key={step.id} aria-current={started && i === takes.length ? "step" : undefined}>
				<span>{take ? <Star size={16} fill="currentColor" aria-label="Complete"/> : i + 1}</span>
				{step.name}
				<small>{points ? (take ? "+" : "") + points + " XP" : "Practice"}</small>
			</li>;
		})}
	</ol>;
}

// Show what changed without sending either version away for comparison.
function Revision({ before, after }: { before: string; after: string }) {
	const word = /([\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*)/gu;
	const known = new Set(before.toLowerCase().match(word));
	const parts = after.split(word);
	const isNew = (part: string, i: number) => i % 2 === 1 && !known.has(part.toLowerCase());
	return <div>
		<strong>Second take{parts.some(isNew) && " · New words highlighted"}</strong>
		<p>{parts.map((part, i) => isNew(part, i) ? <mark key={i}>{part}</mark> : part)}</p>
	</div>;
}

export function TeachBack({ topic: initial = "", command, earned, onEarn }: Props) {
	const initialIssue = initial && teachBackIssue("", [], initial);
	const [topic, setTopic] = useState(initialIssue ? "" : initial);
	const [takes, setTakes] = useState<Take[]>([]);
	const [draft, setDraft] = useState("");
	const [history, setHistory] = useState<string[]>([]);
	const [notice, setNotice] = useState(initialIssue || "");
	const [waiting, setWaiting] = useState(false);
	const request = useRef<AbortController | null>(null);
	const last = useRef(0);
	const top = useRef<HTMLDivElement>(null);
	const step = steps[takes.length];
	const done = !step;
	const canAsk = !!topic && takes.length < 2;
	const limit = topic ? teachBackLimits.take : teachBackLimits.topic;
	const previous = takes.at(-1);
	const action = !topic ? "Start teaching" : canAsk ? "Your turn" : "Finish round";
	const prompt = !topic ? "Hi, I’m Pip! What can you teach me today?" :
		done ? "Two takes in my notebook! Thanks for teaching me." :
		previous?.question ?? "I’m brand new to this. What’s the big idea?";

	const cancel = useCallback(() => {
		request.current?.abort();
		request.current = null;
		setWaiting(false);
		setNotice("Canceled. Your draft is still here.");
	}, []);

	useLayoutEffect(() => {
		const leave = () => { if (request.current) cancel(); };
		const hide = () => { if (document.hidden) leave(); };
		document.addEventListener("visibilitychange", hide);
		window.addEventListener("pagehide", leave);
		return () => {
			document.removeEventListener("visibilitychange", hide);
			window.removeEventListener("pagehide", leave);
			request.current?.abort();
		};
	}, [cancel]);

	useLayoutEffect(() => {
		top.current?.scrollIntoView?.({block: "start"});
	}, [topic, takes.length]);

	function clearDraft(message = "") {
		setHistory([]);
		setDraft("");
		setNotice(message);
	}

	function edit(value: string) {
		if (request.current) cancel();
		if (value.length > limit) return setNotice("That goes past " + limit + " characters. Try a shorter phrase.");
		setHistory([...history.slice(-19), draft]);
		setDraft(value);
		setNotice("");
	}

	function undo() {
		if (request.current) cancel();
		if (!history.length) return setNotice("Nothing to undo in this take.");
		setDraft(history.at(-1)!);
		setHistory(history.slice(0, -1));
		setNotice("");
	}

	function restart(nextTopic: string) {
		if (request.current) cancel();
		setTopic(nextTopic);
		setTakes([]);
		clearDraft();
	}

	// Commit exactly once, after a local question or a still-current request.
	// Only fixed daily stamp IDs and points cross the progress bridge.
	async function advance(useModel = false) {
		if (!step || request.current || document.hidden || (useModel && !canAsk)) return;
		const text = draft.trim();
		const issue = teachBackIssue(topic, takes.map(t => t.text), text);
		if (issue) return setNotice(issue);
		if (!topic) return restart(text);

		let question = "", fallback = "";
		let model = false;
		if (canAsk) {
			const input: TeachBackRequest = {kind: "teach", topic, explanation: takes[0]?.text ?? text};
			if (takes.length) input.detail = text;
			question = localTeachBackQuestion(input);
			if (useModel) {
				const controller = new AbortController();
				request.current = controller;
				setWaiting(true);
				setNotice("");
				try {
					const result = await askGuide(input, controller.signal);
					if (!isTeachBackQuestion(result.question)) throw Error();
					question = result.question;
					model = true;
				} catch {
					fallback = "No question from Strong. Pip asked a local one instead.";
				}
				if (controller.signal.aborted) return;
				request.current = null;
				setWaiting(false);
			}
		}
		const id = stampId(step);
		const points = earned.includes(id) ? 0 : step.points;
		if (points) onEarn({id, points});
		setTakes([...takes, {text, points, question, model}]);
		clearDraft(fallback);
	}

	function receive(raw: string) {
		const words = raw.trim().toLowerCase().replace(/[.!?,]+$/, "").replace(/\s+/g, " ");
		if (done) {
			if (words === "teach again" || words === "play again") restart(topic);
			return;
		}
		const spoken = parseVoiceAction(raw);
		if (spoken.type === "cancel" || words === "cancel question") return cancel();
		if (/[?？]/.test(raw) && /^(?:ask my model|your turn|start teaching|finish|finish round)$/.test(words)) {
			return setNotice("No action taken. Say the command again when ready.");
		}
		if (words === "ask my model") return void advance(true);
		if (words === "your turn" || (!topic && words === "start teaching") ||
			(!canAsk && topic && /^(?:finish|finish round)$/.test(words))) return void advance();
		if (spoken.type === "undo") return undo();
		if (spoken.type === "clear") return edit("");
		if (/^use (?:my |the )?first take$/.test(words) && takes.length === 2) return edit(takes[0]!.text);
		if (spoken.type === "replace" && /^replace\b/i.test(raw)) {
			const fixed = correctVoiceLines([draft], spoken);
			if (!fixed) return setNotice("I couldn’t find that phrase in this take.");
			return edit(fixed[0]!);
		}
		if (["submit", "submitChoice", "confirm", "edit"].includes(spoken.type)) {
			return setNotice("Your lesson is on hold. Say “back to lesson” to submit there.");
		}
		// Whole final only. Even a quoted command inside a take is just text.
		const part = spoken.type === "dictate" ? spoken.text : raw;
		edit((draft.trimEnd() + " " + part).trim());
	}

	useEffect(() => {
		if (!command || command.id === last.current) return;
		last.current = command.id;
		receive(command.text);
	}, [command]);

	return <div className="teach-game" ref={top}>
		{topic && <h3 className="teach-topic"><BookOpen size={17}/>{topic}</h3>}
		<div className="teach-scene">
			<Pip turn={takes.length} waiting={waiting}/>
			<div className="teach-bubble" role="status" aria-atomic="true">
				<strong>Pip · {waiting ? "Thinking" : done ? "Round complete" : previous?.model ? "Strong model" : "Local"}</strong>
				<p>{waiting ? "Let me think of a question…" : prompt}</p>
			</div>
		</div>
		<Stamps takes={takes} started={!!topic} earned={earned}/>
		{notice && <p role="status" className="teach-notice">{notice}</p>}
		{step ? <>
			<div className="teach-label">
				<label htmlFor="teach-draft">{topic ? step.label : "Your topic"}</label>
				{takes.length === 2 && <button type="button" onClick={() => edit(takes[0]!.text)}>Use first take</button>}
				<button type="button" disabled={!history.length} onClick={undo}><Undo2 size={14}/>Undo</button>
			</div>
			<textarea id="teach-draft" rows={topic ? 4 : 2} value={draft} maxLength={limit}
				aria-describedby="teach-voice" placeholder={topic ? step.hint : "How tides work"} onChange={e => edit(e.target.value)}/>
			<p id="teach-voice" className="teach-voice">
				{waiting ? "Say “cancel” or edit your take to stop the request." : <>
					{topic ? "Speak in parts." : "Say a topic."} Pause, then say <b>“{action.toLowerCase()}”</b>{canAsk ? " for a local question." : "."}
				</>}
			</p>
			<div className="study-row">
				{waiting ? <button type="button" className="study-secondary" onClick={cancel}>Cancel</button> : <>
					<button type="button" className="study-primary" disabled={!draft.trim()} onClick={() => void advance()}>
						{action}{canAsk || !topic ? <ArrowRight size={16}/> : <Check size={16}/>}
					</button>
					{canAsk && <button type="button" className="study-secondary" disabled={!draft.trim()}
						aria-describedby="teach-share" onClick={() => void advance(true)}><Sparkles size={15}/>Ask my model</button>}
				</>}
			</div>
			{canAsk && <p className="study-note" id="teach-share">
				“Ask my model” sends {takes.length ? "the topic, first take and answer" : "the topic and first take"} to Strong for one question. Your provider may be remote and may charge.
			</p>}
			{!topic && <p className="study-note">Explain, answer one question, then revise. Play locally or request a model question. XP rewards practice once per step each day.</p>}
		</> : <>
			<div className="study-row">
				<button type="button" className="study-primary" onClick={() => restart("")}>New topic <ArrowRight size={16}/></button>
				<button type="button" className="study-secondary" onClick={() => restart(topic)}><RotateCcw size={15}/>Teach again</button>
			</div>
			<p className="study-note">XP rewards practice once per step each day. Check the facts with your source.</p>
		</>}
		{takes.length > 0 && <div className="teach-notes">
			{takes.slice(0, 2).map((take, i) => <div key={i}><strong>{steps[i]!.label}</strong><p>{take.text}</p></div>)}
			{takes[2] && <Revision before={takes[0]!.text} after={takes[2].text}/>}
		</div>}
	</div>;
}
