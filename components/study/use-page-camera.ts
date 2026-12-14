"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { cameraError, encodePage, measureHold, pageReading, sameFrame, sampleFrame, type Hold, type Reading } from "./page-reader";

type Session = {
	stream?:MediaStream;
	timer?:ReturnType<typeof setInterval>;
	deadline?:ReturnType<typeof setTimeout>;
	hold:Hold|null;
	lastRead:Uint8Array|null;
	lastScan:number;
	pending?:symbol;
	paused:boolean;
};

const release = (stream?:MediaStream) => stream?.getTracks().forEach(track=>track.stop());
const available = () => !!window.lhVoice?.readPage && !!navigator.mediaDevices?.getUserMedia;

function interrupt(run:Session) {
	if (run.pending) {
		run.pending = undefined;
		void window.lhVoice?.cancelPage?.().catch(()=>{});
	}
	run.hold = run.lastRead = null;
}

export function usePageCamera(onRead:(page:Reading)=>void, onClear:()=>void) {
	const preview = useRef<HTMLVideoElement>(null);
	const session = useRef<Session|null>(null);
	const callbacks = useRef({onRead, onClear});
	useLayoutEffect(()=>{ callbacks.current = {onRead, onClear}; });
	const [state,setState] = useState<"off"|"starting"|"live">("off");
	const [supported,setSupported] = useState(false);
	const [status,setStatus] = useState("");
	const [paused,setPaused] = useState(false);
	const [settled,setSettled] = useState(false);
	const [error,setError] = useState("");

	// Keeping a snapshot deliberately releases the camera too. No hidden
	// preview or automatic restart when the learner returns from a quiz.
	const releaseCamera = useCallback((note="")=>{
		const run = session.current;
		session.current = null;
		if (run) {
			clearInterval(run.timer);
			clearTimeout(run.deadline);
			release(run.stream);
			interrupt(run);
		}
		if (preview.current) preview.current.srcObject = null;
		setState("off"); setPaused(false); setSettled(false); setStatus(""); setError(note);
	},[]);
	const stop = useCallback((note="")=>{
		releaseCamera(note);
		callbacks.current.onClear();
	},[releaseCamera]);

	useLayoutEffect(()=>{
		setSupported(available());
		const hide = () => { if (document.hidden) stop(); };
		const leave = () => stop();
		document.addEventListener("visibilitychange",hide);
		window.addEventListener("pagehide",leave);
		return ()=>{
			document.removeEventListener("visibilitychange",hide);
			window.removeEventListener("pagehide",leave);
			releaseCamera();
		};
	},[stop,releaseCamera]);

	function pause() {
		const run = session.current;
		if (!run) return;
		if (!run.stream) return releaseCamera();
		run.paused = true;
		interrupt(run);
		setPaused(true); setSettled(false); setStatus("Reading paused. “Scan now” will replace this page.");
	}

	async function scan(run:Session, force=false) {
		const video = preview.current;
		if (session.current !== run || !video || document.hidden || !run.stream || run.pending || run.paused) return;
		if (!video.videoWidth || !video.videoHeight) {
			setSettled(false); setStatus("Waiting for a frame. You can also dictate a line.");
			return;
		}
		const token = Symbol();
		run.pending = token;
		const current = () => session.current === run && run.pending === token && !document.hidden;
		try {
			const frame = sampleFrame(video);
			const {hold,note} = measureHold(frame,run.hold);
			run.hold = hold;
			const matches = sameFrame(frame,run.lastRead,true);
			const age = Date.now() - run.lastScan;
			if (!force && (hold?.count !== 3 || age < (matches ? 30_000 : 4500))) {
				setStatus(note);
				setSettled(hold?.count === 3 && matches);
				return;
			}
			run.lastScan = Date.now();
			setSettled(false); setError("");
			setStatus(run.lastRead ? "Reading on this Mac…" : "Preparing Apple Vision. The first scan can take a minute.");
			const bytes = await encodePage(video);
			if (!current()) return;
			const result = await window.lhVoice!.readPage!(bytes);
			if (!current()) return;
			run.lastRead = null;
			// Vision may finish long after the learner has turned the page.
			if (!sameFrame(sampleFrame(video),frame)) {
				run.hold = null;
				setStatus("Page moved. Hold still for a fresh reading.");
				return;
			}
			if ("error" in result) {
				setError(result.error);
				pause();
				return;
			}
			const reading = pageReading(result);
			if (!reading.lines.length) {
				setError(reading.limited ? "The first line is too long. Move closer to one step." : "No text found. Move closer or dictate a line.");
				setStatus("Waiting for readable text.");
				return;
			}
			run.lastRead = frame;
			setStatus(hold?.count === 3 ? "Steady · Read on this Mac" : "Manual scan · Check the text");
			setSettled(hold?.count === 3);
			callbacks.current.onRead(reading);
		} catch {
			if (current()) {
				setError("Couldn’t read this frame. Try brighter light or dictate a line.");
				pause();
			}
		} finally {
			if (run.pending === token) run.pending = undefined;
		}
	}

	async function start() {
		if (session.current || document.hidden || !preview.current) return;
		// The first queued final can arrive before the availability flag
		// has rendered. Check the actual bridge again at the user action.
		if (!available()) return setError("Camera unavailable. Say “add line” and your equation.");
		const run:Session = {hold:null,lastRead:null,lastScan:-Infinity,paused:false};
		session.current = run;
		setError(""); setState("starting");
		try {
			const stream = await navigator.mediaDevices.getUserMedia({
				video:{width:{ideal:1600},height:{ideal:1200},frameRate:{ideal:12}}, audio:false,
			});
			if (session.current !== run || document.hidden || !preview.current) { release(stream); return; }
			run.stream = stream;
			for (const track of stream.getTracks()) track.addEventListener("ended",()=>{
				if (session.current === run) stop("The camera disconnected.");
			},{once:true});
			run.deadline = setTimeout(()=>stop("Camera off after 30 minutes."),30*60_000);
			preview.current.srcObject = stream;
			await preview.current.play();
			if (session.current !== run) return;
			setState("live");
			run.timer = setInterval(()=>void scan(run),700);
			void scan(run);
		} catch (error) {
			if (session.current === run) releaseCamera(cameraError(error));
		}
	}

	function readNow() {
		const run = session.current;
		if (!run?.stream || run.pending) return;
		run.paused = false;
		setPaused(false); setSettled(false);
		void scan(run,true);
	}

	return {preview,state,supported,paused,settled,status,error,start,stop,releaseCamera,pause,readNow};
}
