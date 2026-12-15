"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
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
	const [example,setExample] = useState(false);
	const exampleControl = useRef<HTMLButtonElement>(null);
	useLayoutEffect(()=>{
		const button = exampleControl.current;
		if (button && button===document.activeElement) button.scrollIntoView?.({block:"nearest"});
	},[example]);
	if (graph && !("warning" in graph)) return <Plot key="notebook" run={graph} command={command} onInsert={onInsert}/>;
	return <div className="study-quest">
		{!example && <>
			<FieldNote kind="motion" title="Graph your motion">{graph?.warning || "Start with a duration and two other values. Pick from initial velocity, final velocity and acceleration. Include units."}</FieldNote>
			<p className="study-note">Try three separate lines.</p>
			<div className="study-cue">“Initial velocity is 5 meters per second.”<br/>“Final velocity is 25 meters per second.”<br/>“Time is four seconds.”</div>
			<p className="study-note">Keep talking here. The graph will appear as your notebook fills in.</p>
		</>}
		<div className={example?"motion-example":undefined}>
			{example && <strong>Example · 5 to 25 m/s in 4 s</strong>}
			<button ref={exampleControl} type="button" className="study-secondary" aria-expanded={example} onClick={()=>setExample(!example)}>
				{example ? "Close example" : "Explore these values"}
			</button>
		</div>
		{example ? <Plot run={{initial:5, acceleration:5, duration:4}} command={command}/> :
			<p className="study-note">The example stays separate from your notebook.</p>}
	</div>;
}

function Plot({run,command,onInsert}:{run:MotionTrace;command:StudyCommand|null;onInsert?:(line:string)=>void}) {
	const [y,setY] = useState<"displacement"|"velocity">("displacement");
	const [change,setChange] = useState<Change|null>(null);
	// Follow the endpoint until a time is chosen. A comparison or an edit
	// can change the scale of the graph without changing the chosen second.
	const [instant,setInstant] = useState<number|null>(null);
	const [notice,setNotice] = useState("");
	const last = useRef(0);
	const timeControl = useRef<HTMLInputElement>(null);
	const source = onInsert ? "Your notebook" : "Example";
	const other = change ? {...run,[change.key]:run[change.key]*change.scale} : undefined;
	const series = other ? [run,other] : [run];
	const maxT = Math.max(...series.map(r=>r.duration));
	const t = Math.min(instant ?? maxT, maxT);
	function seek(fraction:number) {
		setInstant(fraction >= 1 ? null : Math.max(0,fraction)*maxT);
	}
	const values = series.map(r=>motionAt(r,t));
	// The endpoints and any interior turning point bound the whole polynomial.
	const turns = series.map(r=>r.initial * motionAt(r,r.duration).velocity < 0 ? -r.initial/r.acceleration : 0);
	const dimension = y === "velocity" ? "m/s" : "m";
	const samples = series.flatMap((r,i)=>[0,turns[i]!,r.duration].map(time=>motionAt(r,time)[y]));
	const min = Math.min(0,...samples);
	const max = Math.max(0,...samples);
	const top = 38, bottom = 170;
	const mapY = (n:number) => bottom-(bottom-top)*(n-min)/(max-min||1);
	// SVG user units keep the axes and their captions in the same coordinate
	// space when text is enlarged. Preserve the sign even for tiny values.
	const tick = (n:number) => fmt(n).length > 9 ? n.toExponential(2) : fmt(n);
	// Leave space for long fractional times on the horizontal axis.
	const showMidTime = Math.max(tick(maxT).length,tick(maxT/2).length) <= 6;
	const mapX = (n:number) => 79 + 241*n/maxT;
	// A quadratic Bézier with a midpoint control on the initial tangent
	// represents constant acceleration exactly, even for very short trials.
	const draw = (r:MotionTrace) => {
		const end = motionAt(r,r.duration);
		const line = y==="velocity" ? "L" : "Q"+mapX(r.duration/2)+" "+mapY(r.initial*r.duration/2)+" ";
		return "M79 "+mapY(motionAt(r,0)[y])+line+mapX(r.duration)+" "+mapY(end[y]);
	};
	function scrub(event:PointerEvent<SVGSVGElement>) {
		const svg = event.currentTarget;
		const transform = svg.getScreenCTM();
		if (!transform || !event.isPrimary) return;
		if (event.type === "pointerdown") {
			if (event.button !== 0) return;
			event.preventDefault(); // Keep native mousedown from blurring the time slider.
			svg.setPointerCapture(event.pointerId);
			timeControl.current?.focus({preventScroll:true});
		} else if (!svg.hasPointerCapture(event.pointerId)) return;
		const point = new DOMPoint(event.clientX,event.clientY).matrixTransform(transform.inverse());
		seek(Math.round((point.x-79)/241*500)/500);
	}
	const compare = (next:Change|null) => {
		setChange(next);
		setNotice("");
	};
	const description = change ? (change.scale === 2 ? "Double " : "Half ")+names[change.key] : "";
	function insert(comparison:boolean) {
		if (!onInsert) return setNotice("This example cannot be added to the notebook.");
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
		else if (/^(?:go to|at)/.test(words)) setInstant(Math.min(maxT,markerTime(words) ?? maxT));
		else compare({key:words.includes("acceleration")?"acceleration":words.includes("velocity")?"initial":"duration",scale:words.includes("doubl")?2:.5});
	},[command]);
	const flip = turns[0]!;
	const difference = values[1] && values[1].time===values[0]!.time
		? values[1][y]-values[0]![y] : undefined;
	const reading = values.map((v,i)=>(i ? description : source)+" at "+fmt(v.time)+" seconds, "+fmt(v.displacement)+" m, "+fmt(v.velocity)+" m/s").join(". ");
	return <div className="study-motion">
		<div className="study-row">
			<button className="study-secondary" type="button" aria-pressed={y==="displacement"} onClick={()=>setY("displacement")}>Displacement</button>
			<button className="study-secondary" type="button" aria-pressed={y==="velocity"} onClick={()=>setY("velocity")}>Velocity</button>
		</div>
		<svg viewBox="0 0 330 210" role="img" onPointerDown={scrub} onPointerMove={scrub}
			aria-label={y+" over time. "+source+" in solid ink. "+(other ? description+" shown dashed. " : "")+reading}>
			{[0,.25,.5,.75,1].map(f=><g key={f} className="motion-grid">
				<path d={"M79 "+(top+(bottom-top)*f)+"H320 M"+mapX(maxT*f)+" "+top+"V"+bottom}/>
				{(f===0 || (f===.5 && showMidTime) || f===1) && <text x={mapX(maxT*f)} y={bottom+28} textAnchor={f===1?"end":"middle"}>{tick(maxT*f)} s</text>}
			</g>)}
			<text x={72} y={18} textAnchor="end">{dimension}</text>
			{(max===min ? [min] : [min,max]).map((n,i)=>
				<text key={i} x={72} y={(i ? top : bottom)+5} textAnchor="end" data-long={tick(n).length>6 || undefined}>{tick(n)}</text>)}
			{y==="velocity" && <path className="motion-area" fill="var(--study-accent)" opacity=".16"
				d={"M79 "+mapY(0)+"V"+mapY(run.initial)+"L"+mapX(values[0]!.time)+" "+mapY(values[0]!.velocity)+"V"+mapY(0)+"Z"}/>}
			<path d={"M79 "+mapY(0)+"H320"} stroke="currentColor" opacity=".5"/>
			<path d={"M"+mapX(t)+" "+(top-3)+"V"+bottom} stroke="currentColor" opacity=".4" strokeDasharray="2 3"/>
			{series.map((curve,i)=><g key={i} stroke={i ? "var(--motion-alt)" : "var(--study-accent)"}>
				<path d={draw(curve)} fill="none" strokeWidth="2.5" strokeDasharray={i?"5 4":undefined}/>
				<circle fill="var(--card)" strokeWidth="2.3" cx={mapX(values[i]!.time)} cy={mapY(values[i]![y])} r={i?3:4.4}/>
			</g>)}
		</svg>
		<div className="motion-clock">
			<label htmlFor="motion-time">Drag the graph or use ← →</label>
			<strong>{fmt(t)} s</strong>
		</div>
		<input ref={timeControl} id="motion-time" aria-label="Graph time" aria-valuetext={reading} type="range" min={0} max={1} step={.002} value={t/maxT} onChange={e=>seek(e.currentTarget.valueAsNumber)}/>
		{flip>0 && <button type="button" className="study-secondary" onClick={()=>setInstant(flip)}>Go to reversal · {fmt(flip)} s</button>}
		{values.map((v,index)=><div key={index} className="motion-reading">
			<div><strong>{index ? description : source}</strong><small>{fmt(v.time)} s{t>v.time ? " · end" : ""}</small></div>
			<dl>
				<div><dt>Displacement</dt><dd>{fmt(v.displacement)} m</dd></div>
				<div><dt>Velocity</dt><dd>{fmt(v.velocity)} m/s</dd></div>
				<div><dt>Acceleration</dt><dd>{fmt(series[index]!.acceleration)} m/s²</dd></div>
			</dl>
		</div>)}
		{other && <p className="motion-difference">
			{difference===undefined ? "The shorter run has ended. Move back to compare at the same time." :
				"Change in "+y+" at "+fmt(t)+" s · "+(difference>0?"+":"")+fmt(difference)+" "+dimension}
		</p>}
		<div className="study-cue">
			<LearnerMath text={y==="velocity" ? "$v(t)=v_i+at$" : "$\\Delta x(t)=v_i t + \\frac12 a t^2$"}/>
			{y==="velocity" && <p>Shaded area · {fmt(values[0]!.displacement)} m of signed displacement</p>}
			<p>{flip>0 && flip<run.duration ? "Direction reverses at "+fmt(flip)+" s. Displacement and distance travelled differ after that point." :
				y==="velocity" ? "The signed area under this line is displacement. Its slope is acceleration." : "The slope at each point is velocity. A horizontal tangent means the object is momentarily at rest."}</p>
		</div>
		<div className="motion-variations">
			<h3>Compare one change</h3>
			{(["acceleration","initial","duration"] as const).map(key=><div key={key}>
				<span>{names[key]}</span>
				{[.5,2].map(scale=><button key={scale} className="study-secondary" type="button"
					aria-label={(scale===2 ? "Double " : "Halve ")+names[key]} aria-pressed={key===change?.key && scale===change.scale}
					onClick={()=>compare(key===change?.key && scale===change.scale ? null : {key,scale})}>{scale===2 ? "Double" : "Halve"}</button>)}
			</div>)}
		</div>
		{change && <button type="button" className="study-secondary" onClick={()=>{
			compare(null);
			timeControl.current?.focus();
		}}>Clear comparison</button>}
		{notice && <p role="status" className="study-note">{notice}</p>}
		{onInsert && <button type="button" className="study-primary" onClick={()=>insert(false)}>Insert graph result</button>}
		{onInsert && other && <button type="button" className="study-secondary" onClick={()=>insert(true)}>Insert comparison result</button>}
		<p className="study-note">One dimension, constant acceleration. Say “at 2 seconds”, “show velocity” or “halve time”. The dashed curve changes one input and leaves your notebook intact.</p>
	</div>;
}
