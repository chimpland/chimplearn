"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpLeft, ChartNoAxesCombined, Pause, Play, RotateCcw } from "lucide-react";
import { motionAt, type MotionTrace } from "@/src/core";
import { BananaCart } from "./sample-art";

// The cart and the shaded area share the exact same launch as the notebook.
// All changes stay in this figure, even while the animation is playing.
export function SampleRun({ run, onBack }: { run: MotionTrace; onBack: () => void }) {
	const [time, setTime] = useState(run.duration);
	const [playingFrom, setPlayingFrom] = useState<number | null>(null);
	const [double, setDouble] = useState(false);
	const [compare, setCompare] = useState(false);
	const table = useRef<HTMLTableElement>(null);
	useLayoutEffect(() => {
		if (compare) table.current?.scrollIntoView({ block: "nearest" });
	}, [compare]);
	const doubled = { ...run, acceleration: 2 * run.acceleration };
	const limit = motionAt(doubled, run.duration);
	const trace = double ? doubled : run;
	const now = motionAt(trace, time);
	// Match the numeric readout to the displayed tenth of a second. Keep
	// the full clock resolution for the moving cart and plot.
	const reading = motionAt(trace, Math.round(10 * time) / 10);
	const x = 34 + time / run.duration * 180;
	const height = (velocity: number) => 111 - velocity / limit.velocity * 84;
	const y = height(now.velocity);
	const alternative = double ? run : doubled;
	const otherY = height(motionAt(alternative, time).velocity);
	const other = motionAt(alternative, reading.time);
	const cart = 71 + now.displacement / limit.displacement * 458;
	const finished = time >= run.duration;
	const playing = playingFrom !== null;
	const Icon = playing ? Pause : finished ? RotateCcw : Play;
	const speed = Number(reading.velocity.toFixed(2));
	const distance = Number(reading.displacement.toFixed(2));
	const otherSpeed = Number(other.velocity.toFixed(2));
	const otherDistance = Number(other.displacement.toFixed(2));
	const summary = reading.time.toFixed(1) + " seconds, " + speed + " metres per second, " + distance + " metres";
	useEffect(() => {
		if (playingFrom === null) return;
		const offset = playingFrom;
		let frame: number;
		const start = performance.now();
		function tick(clock: number) {
			const t = Math.min(run.duration, offset + Math.max(0, clock - start) / 1000);
			setTime(t);
			if (t >= run.duration) setPlayingFrom(null);
			else frame = requestAnimationFrame(tick);
		}
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}, [playingFrom, run.duration]);

	return <figure className="sample-run" tabIndex={-1} aria-label="Cart launch experiment">
		<figcaption>
			<h3>How far does Pip go?</h3>
			<div role="group" aria-label="Push force">
				{[false, true].map(twice => <button key={String(twice)} type="button" aria-pressed={double === twice}
					onClick={() => setDouble(twice)}>{twice ? "2 N" : "1 N"}</button>)}
			</div>
		</figcaption>
		<svg className="sample-track" viewBox="0 0 600 141" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
			<circle cx="452" cy="40" r="26" fill="#f5bb58"/>
			<path d="M0 90Q95 47 138 67L206 24 249 60 289 37 392 88Q541 29 600 70V105H0" fill="#80abac" opacity=".65"/>
			<path d="M180 40 206 24 231 45 211 40 199 45 196 38Z" fill="#fffcf0"/>
			<path d="M0 71Q122 71 176 90T367 87Q463 82 600 58V104H0" fill="#478776"/>
			{[36, 47, 323, 336, 548, 559, 579].map((left, i) =>
				<path key={left} d="M0 0-10 23H-6L-14 40H14L6 23H10Z" transform={"translate(" + left + " " + (i%2 ? 57 : 45) + ")"} fill="#295d51"/>)}
			<path d="M0 85Q96 72 176 90Q300 112 391 86T600 88V106H0Z" fill="#91b875"/>
			<path d="M0 105H600" stroke="currentColor" strokeWidth="2"/>
			<g fill="currentColor" textAnchor="middle" fontSize="14">
				{[0,3,6,9,12,15,18].map(m => <g key={m} transform={"translate(" + (71 + m / 18 * 458) + " 105)"}>
					<path d="M0 0V6" stroke="currentColor"/><text y="25">{m} m</text>
				</g>)}
			</g>
			<g transform={"translate(" + cart + " 105) scale(.6) translate(-166 -141)"}><BananaCart/></g>
			<path d={"M71 105H" + cart} stroke="var(--ink)" strokeWidth="4"/>
			<circle cx={cart} cy="105" r="5" fill="var(--ink)" stroke="var(--card)" strokeWidth="1.5"/>
		</svg>
		<div className="sample-transport">
			<button type="button" aria-label={playing ? "Pause launch" : finished ? "Replay launch" : "Play launch"}
				onClick={() => setPlayingFrom(playing ? null : finished ? 0 : time)}><Icon size={16} aria-hidden/></button>
			<input type="range" min={0} max={run.duration} step={.1} value={reading.time} aria-label="Time since launch"
				aria-valuetext={compare ? summary + (double ? " at 2 newtons, " : " at 1 newton, ") +
					otherSpeed + " metres per second, " + otherDistance + (double ? " metres at 1 newton" : " metres at 2 newtons") : summary}
				onChange={event => { setPlayingFrom(null); setTime(event.currentTarget.valueAsNumber); }}/>
			<span>{reading.time.toFixed(1)} s</span>
		</div>
		<div className="sample-readings">
			<svg viewBox="0 0 244 137" fill="none" stroke="currentColor" aria-hidden="true">
				<g opacity=".38"><path d="M34 19V111H225"/><path d="M34 27H214V111M34 69H214" strokeDasharray="3 4"/></g>
				<path d={"M34 111L"+x+" "+y+"V111Z"} fill="currentColor" opacity=".16" stroke="none"/>
				{compare ? <g className="sample-comparison">
					<path d={"M34 111L"+x+" "+otherY} strokeDasharray="5 4" strokeWidth="2.5"/>
					<circle cx={x} cy={otherY} r="4" fill="var(--card)" strokeWidth="2"/>
				</g> : <path d={double ? "M34 111 214 27" : "M34 111 214 69"} strokeDasharray="4 4" opacity=".5" strokeWidth="2"/>}
				<path d={"M34 111L"+x+" "+y} strokeWidth="3"/>
				<circle cx={x} cy={y} r="4" fill="currentColor"/>
				<g fill="currentColor" stroke="none" fontSize="12">
					<text x="16" y="115">0</text><text x="16" y="73">6</text><text x="9" y="31">12</text>
					<text x="36" y="14">m/s</text><text x="202" y="130">{run.duration} s</text>
				</g>
			</svg>
			<div>
				{compare ? <table className="sample-comparison" ref={table}>
					<caption className="sr-only">Comparing pushes at {reading.time.toFixed(1)} seconds</caption>
					<thead><tr><th>Push</th><th>Velocity</th><th>Distance</th></tr></thead>
					<tbody>{[false, true].map(twice => <tr key={String(twice)} data-active={twice === double}>
						<th scope="row">{twice ? "2 N" : "1 N"}</th>
						<td>{twice === double ? speed : otherSpeed} m/s</td>
						<td>{twice === double ? distance : otherDistance} m</td>
					</tr>)}</tbody>
				</table> : <dl>
					<div><dt>Velocity</dt><dd>{speed} m/s</dd></div>
					<div><dt>Distance</dt><dd>{distance} m</dd></div>
				</dl>}
				<p>The push adds {trace.acceleration} m/s each second. The shaded area under the line is the distance travelled.</p>
			</div>
		</div>
		<div className="sample-run-actions">
			<button type="button" aria-pressed={compare} onClick={() => setCompare(!compare)}>
				<ChartNoAxesCombined size={16} aria-hidden/>Compare pushes
			</button>
			<button type="button" onClick={() => { setPlayingFrom(null); onBack(); }}>
				<ArrowUpLeft size={16} aria-hidden/>Back to calculation
			</button>
		</div>
	</figure>;
}
