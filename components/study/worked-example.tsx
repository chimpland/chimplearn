"use client";

import { useContext, useState } from "react";
import { motionAt } from "@/src/core";
import { motionTrack, parseExample, type LineExample, type MotionExample } from "./example-model";
import { TutorVisualsHidden } from "./teaching-visuals";

const fmt = (n: number) => String(Number(n.toPrecision(5))).replace("-", "−");

function MotionDrawing({ run }: { run: MotionExample }) {
	const [time, setTime] = useState(0);
	const hidden = useContext(TutorVisualsHidden);
	if (hidden) return null;
	const { turn, min, max, percent } = motionTrack(run);
	const { displacement, velocity } = motionAt(run, time);
	// Equal intervals on either side of the turn give the same position
	// and opposite velocities. Make both exact instants easy to compare.
	const offset = turn === null ? 0 : Math.min(turn, run.duration - turn) / 3;
	const direction = velocity > 0 ? "Moving right" : velocity < 0 ? "Moving left" : "At rest";
	const reading = direction + " at " + fmt(time) + " s. Position " + fmt(displacement) + " m. Velocity " + fmt(velocity) + " m/s.";
	return <figure className="cl-example" data-example="motion">
		<figcaption>Start at 0 m · right is positive</figcaption>
		<div className="cl-example-row">
			<span>Initial velocity {fmt(run.initial)} m/s</span>
			<span>Acceleration {fmt(run.acceleration)} m/s²</span>
		</div>
		<div className="cl-track" role="img" aria-label={reading}>
			<div className="cl-rail">
				<span className="cl-origin" style={{left:percent(0)+"%"}}/>
				<svg aria-hidden="true" viewBox="0 0 46 33" style={{left:percent(displacement)+"%"}}>
					<rect x="2" y="3" width="42" height="20" rx="5" fill="currentColor"/>
					<path d="M8 10h29M8 15h29" stroke="var(--background)" opacity=".7" strokeWidth="2"/>
					<g stroke="var(--foreground)" strokeWidth="4" fill="var(--card)">
						<circle cx="11" cy="26" r="5"/><circle cx="35" cy="26" r="5"/>
					</g>
				</svg>
			</div>
			<div className="cl-example-row" aria-hidden="true">
				{min === max ? <span style={{margin:"auto"}}>0 m</span> : <><span>{fmt(min)} m</span><span>{fmt(max)} m</span></>}
			</div>
		</div>
		<div className="cl-example-row cl-readout" aria-live="polite" aria-atomic="true">
			<strong>{direction}</strong><span>x = {fmt(displacement)} m</span><span>v = {fmt(velocity)} m/s</span>
		</div>
		<label>Time · {fmt(time)} s
			<input type="range" aria-label="Time in seconds" aria-valuetext={reading} min={0} max={run.duration} step="any"
				value={time} onChange={event => setTime(event.currentTarget.valueAsNumber)}/>
		</label>
		<div className="cl-example-row">
			{turn !== null ? <>
				<button type="button" onClick={()=>setTime(turn-offset)}>{fmt(turn-offset)} s</button>
				<button type="button" onClick={()=>setTime(turn)}>Turning point</button>
				<button type="button" onClick={()=>setTime(turn+offset)}>{fmt(turn+offset)} s</button>
			</> : <>
				<button type="button" onClick={()=>setTime(0)}>Start</button>
				<button type="button" onClick={()=>setTime(run.duration)}>End · {fmt(run.duration)} s</button>
			</>}
		</div>
	</figure>;
}

function LineDrawing({ line }: { line: LineExample }) {
	const [x, setX] = useState(1);
	const hidden = useContext(TutorVisualsHidden);
	if (hidden) return null;
	const { slope, intercept } = line;
	const y = (n: number) => slope * n + intercept;
	const limit = Math.max(1, Math.abs(y(-4)), Math.abs(y(4)));
	const px = (n: number) => 162 + 33*n;
	const py = (value: number) => 92 - 72*value/limit;
	const reading = "x = " + fmt(x) + ", y = " + fmt(y(x)) + ". From the intercept, change in y is " + fmt(x*slope) + ".";
	return <figure className="cl-example" data-example="line">
		<figcaption>y = {fmt(slope)}x {intercept < 0 ? "−" : "+"} {fmt(Math.abs(intercept))}</figcaption>
		<svg className="cl-line" viewBox="0 0 324 194" role="img" aria-label={reading}>
			<path d="M24 92H300 M162 12V172" stroke="currentColor" opacity=".55"/>
			{[-4,-3,-2,-1,1,2,3,4].map(n=><path key={n} d={"M"+px(n)+" 89v6"} stroke="currentColor" opacity=".6"/>)}
			<g fontSize="12" fill="currentColor">
				<text x="30" y="109" textAnchor="middle">−4</text><text x="294" y="109" textAnchor="middle">4</text>
				<text x="306" y="96">x</text><text x="170" y="13">y</text>
				<text x="154" y="15" textAnchor="end">{fmt(limit)}</text>
				<text x="154" y="180" textAnchor="end">{fmt(-limit)}</text>
			</g>
			<path d={"M162 "+py(intercept)+" H"+px(x)+" V"+py(y(x))} fill="none" stroke="currentColor" strokeDasharray="4 3" strokeWidth="1.5"/>
			<g stroke="var(--example-ink)" strokeWidth="2.5">
				<line x1={px(-4)} x2={px(4)} y1={py(y(-4))} y2={py(y(4))}/>
				<circle cx={162} cy={py(intercept)} r="4" fill="var(--card)"/>
				<circle cx={px(x)} cy={py(y(x))} r="5" fill="var(--example-ink)"/>
			</g>
		</svg>
		<div className="cl-example-row cl-readout">
			<strong>({fmt(x)}, {fmt(y(x))})</strong>
			<span>Run {fmt(x)}</span><span>Rise {fmt(x*slope)}</span>
		</div>
		<label>x = {fmt(x)}
			<input type="range" aria-label="Horizontal coordinate" aria-valuetext={reading} min={-4} max={4} step={.25}
				value={x} onChange={event => setX(event.currentTarget.valueAsNumber)}/>
		</label>
	</figure>;
}

export function WorkedExample({ source }: { source: string }) {
	const example = parseExample(source);
	const hidden = useContext(TutorVisualsHidden);
	if (!example) return hidden ? null : <span className="text-muted-foreground">This example couldn’t be drawn.</span>;
	// Leave the chosen instant or coordinate in local state while the
	// drawing is absent. Changing the example starts a fresh exploration.
	return example.kind === "motion" ? <MotionDrawing key={source} run={example}/> : <LineDrawing key={source} line={example}/>;
}
