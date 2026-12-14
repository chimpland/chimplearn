"use client";

import { useEffect, useRef, useState } from "react";
import { motionAt, type MotionGraph, type MotionTrace } from "@/src/core";
import { LearnerMath } from "../file-path-chip";
import { markerTime, type StudyCommand } from "./navigation";
import { FieldNote } from "./study-art";

const names = {acceleration:"acceleration",initial:"initial velocity",duration:"time"};
type Change = {key:keyof MotionTrace; scale:number};
function fmt(n:number) {
	return Number(n.toPrecision(5)).toString();
}

export function Motion({graph,command,onInsert}:{graph?:MotionGraph;command:StudyCommand|null;onInsert:(line:string)=>void}) {
	if (!graph || "warning" in graph) return <div className="study-quest">
		<FieldNote kind="motion" title="Graph your motion">{graph?.warning || "Start with a duration and two other values. Pick from initial velocity, final velocity and acceleration. Include units."}</FieldNote>
		<p className="study-note">Try three separate lines.</p>
		<div className="study-cue">“Initial velocity is 5 meters per second.”<br/>“Final velocity is 25 meters per second.”<br/>“Time is four seconds.”</div>
		<p className="study-note">Keep talking here. The graph will appear as your notebook fills in.</p>
	</div>;
	return <Plot run={graph} command={command} onInsert={onInsert}/>;
}

function Plot({run,command,onInsert}:{run:MotionTrace;command:StudyCommand|null;onInsert:(line:string)=>void}) {
	const [y,setY] = useState<"displacement"|"velocity">("displacement");
	const [change,setChange] = useState<Change|null>(null);
	const [fraction,setFraction] = useState(1);
	const [notice,setNotice] = useState("");
	const last = useRef(0);
	const other = change ? {...run,[change.key]:run[change.key]*change.scale} : undefined;
	const series = other ? [run,other] : [run];
	const maxT = Math.max(...series.map(r=>r.duration));
	const t = maxT * fraction;
	const values = series.map(r=>motionAt(r,t));
	const curves = series.map(r=>Array.from({length:101},(_,index)=>motionAt(r,index/100*r.duration)));
	const dimension = y === "velocity" ? "m/s" : "m";
	const samples = curves.flat().map(sample=>sample[y]);
	const min = Math.min(0,...samples);
	const max = Math.max(0,...samples);
	const mapY = (n:number) => 158-132*(n-min)/(max-min||1);
	// SVG user units keep the axes and their captions in the same coordinate
	// space when text is enlarged. Preserve the sign even for tiny values.
	const tick = (n:number) => fmt(n).length > 9 ? n.toExponential(2) : fmt(n);
	const mapX = (n:number) => 79 + 241*n/maxT;
	const draw = (curve:typeof values) => curve.map((sample,index)=>(index?"L":"M")+mapX(sample.time)+" "+mapY(sample[y])).join(" ");
	const compare = (next:Change|null) => {setChange(next); setFraction(1); setNotice("");};
	const description = change ? (change.scale === 2 ? "Double " : "Half ")+names[change.key] : "";
	function insert(comparison:boolean) {
		if (comparison && !other) return setNotice("Choose a change first. Try “halve time”.");
		setNotice("");
		const r = values[comparison ? 1 : 0]!;
		onInsert((comparison ? description + " — " : "") + "At " + fmt(r.time) + " s, displacement is " + fmt(r.displacement) + " m and velocity is " + fmt(r.velocity) + " m/s.");
	}
	useEffect(()=>{
		if (!command || last.current===command.id) return;
		last.current = command.id;
		const words = command.text.toLowerCase().trim().replace(/[.!?]+$/,"");
		if (/^clear|^reset/.test(words)) compare(null);
		else if (/^(?:insert|copy|add)/.test(words)) insert(!words.includes("graph"));
		else if (/^(?:plot|show)/.test(words)) setY(words.includes("velocity")?"velocity":"displacement");
		else if (/^(?:go to|at)/.test(words)) setFraction(Math.min(1,(markerTime(words) ?? maxT)/maxT));
		else compare({key:words.includes("acceleration")?"acceleration":words.includes("velocity")?"initial":"duration",scale:words.includes("doubl")?2:.5});
	},[command]);
	const flip = run.initial * motionAt(run,run.duration).velocity < 0 ? -run.initial/run.acceleration : -1;
	return <div className="study-motion">
		<div className="study-row">
			<button className="study-secondary" type="button" aria-pressed={y==="displacement"} onClick={()=>setY("displacement")}>Displacement</button>
			<button className="study-secondary" type="button" aria-pressed={y==="velocity"} onClick={()=>setY("velocity")}>Velocity</button>
		</div>
		<svg viewBox="0 0 330 196" role="img" aria-label={y+" over time. Notebook in solid ink. "+(other ? description+" shown dashed." : "")}>
			{[0,.25,.5,.75,1].map(f=><g key={f} className="motion-grid">
				<path d={"M79 "+(26+132*f)+"H320 M"+mapX(maxT*f)+" 26V158"}/>
				{(f===0 || f===.5 || f===1) && <text x={mapX(maxT*f)} y={178} textAnchor={f===1?"end":"middle"}>{tick(maxT*f)} s</text>}
			</g>)}
			<text x={72} y={13} textAnchor="end">{dimension}</text>
			<text x={72} y={162} textAnchor="end">{tick(min)}</text>
			{max!==min && <text x={72} y={30} textAnchor="end">{tick(max)}</text>}
			<path d={"M79 "+mapY(0)+"H320"} stroke="currentColor" opacity=".5"/>
			<path d={"M"+mapX(t)+" 23V158"} stroke="currentColor" opacity=".4" strokeDasharray="2 3"/>
			{curves.map((curve,i)=><g key={i} stroke={i ? "var(--motion-alt)" : "var(--study-accent)"}>
				<path d={draw(curve)} fill="none" strokeWidth="2.5" strokeDasharray={i?"5 4":undefined}/>
				<circle fill="var(--card)" strokeWidth="2.3" cx={mapX(values[i]!.time)} cy={mapY(values[i]![y])} r={i?3:4.4}/>
			</g>)}
		</svg>
		<input aria-label="Graph time" aria-valuetext={fmt(t)+" seconds"} type="range" min={0} max={1} step={.002} value={fraction} onChange={e=>setFraction(+e.currentTarget.value)}/>
		{values.map((v,index)=><div key={index} className="motion-reading">
			<div><strong>{index ? description : "Your notebook"}</strong><small>{fmt(v.time)} s{t>v.time ? " · end" : ""}</small></div>
			<dl>
				<div><dt>Displacement</dt><dd>{fmt(v.displacement)} m</dd></div>
				<div><dt>Velocity</dt><dd>{fmt(v.velocity)} m/s</dd></div>
				<div><dt>Acceleration</dt><dd>{fmt(series[index]!.acceleration)} m/s²</dd></div>
			</dl>
		</div>)}
		<div className="study-cue">
			<LearnerMath text={y==="velocity" ? "$v(t)=v_i+at$" : "$\\Delta x(t)=v_i t + \\frac12 a t^2$"}/>
			<p>{flip>0 && flip<run.duration ? "Direction reverses at "+fmt(flip)+" s. Displacement and distance travelled differ after that point." :
				y==="velocity" ? "The signed area under this line is displacement. Its slope is acceleration." : "The slope at each point is velocity. A horizontal tangent means the object is momentarily at rest."}</p>
		</div>
		<div className="motion-variations">
			{(["acceleration","initial","duration"] as const).map(key=><div key={key}>
				<span>{names[key]}</span>
				{[.5,2].map(scale=><button key={scale} className="study-secondary" type="button"
					aria-label={(scale===2 ? "Double " : "Halve ")+names[key]} aria-pressed={key===change?.key && scale===change.scale}
					onClick={()=>compare({key,scale})}>{scale===2 ? "Double" : "Halve"}</button>)}
			</div>)}
		</div>
		{change && <button type="button" className="study-secondary" onClick={()=>compare(null)}>Clear comparison</button>}
		{notice && <p role="status" className="study-note">{notice}</p>}
		<button type="button" className="study-primary" onClick={()=>insert(false)}>Insert graph result</button>
		{other && <button type="button" className="study-secondary" onClick={()=>insert(true)}>Insert comparison result</button>}
		<p className="study-note">One dimension, constant acceleration. Say “at 2 seconds”, “show velocity” or “halve time”. The dashed curve changes one input and leaves your notebook intact.</p>
	</div>;
}
