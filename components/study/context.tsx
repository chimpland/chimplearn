"use client";

import type { MotionGraph } from "@/src/core";
import { createContext, useContext } from "react";
import { ArrowUpRight, Telescope } from "lucide-react";
import type { StudyView } from "./navigation";
import type { VoiceAction } from "../voice-commands";

export const StudyContext = createContext<{
	view: StudyView | null;
	/** Synchronous identity for the activity receiving an utterance. */
	speechScope?():number;
	speechSlot: HTMLDivElement | null;
	open(view: StudyView | null):void;
	caption(text:string):boolean;
	route(text:string, action:VoiceAction["type"]):boolean;
	project(source:symbol, graph:MotionGraph|undefined):void;
	register(editor:(line:string)=>boolean):()=>void;
} | null>(null);

export function StudyLauncher({compact=false}:{compact?:boolean}) {
	const room = useContext(StudyContext);
	if (!room) return null;
	const label = room.view ? "Back to lesson" : "Study room";
	const button = <button type="button" className={compact ? "study-shortcut" : undefined} aria-expanded={!!room.view}
		aria-label={label} title={compact ? label : undefined}
		onClick={() => room.open(room.view ? null : "home")}>
		<Telescope aria-hidden size={compact ? 16 : 19}/>{compact ? <span className="study-shortcut-label">{label}</span> : label}
		{!compact && !room.view && <ArrowUpRight size={14}/>}
	</button>;
	return compact ? button : <nav className="study-launch" aria-label="Study room">{button}</nav>;
}
