"use client";

import { scrollLabSection } from "./navigation";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
	Check,
	ChevronLeft,
	ChevronRight,
	CircleHelp,
	Compass,
	FilePlus2,
	Pause,
	Play,
	RotateCcw,
	Sigma,
	SkipBack,
	SkipForward,
	Sparkles,
	Target,
} from "lucide-react";
import {
	applyLabVoiceCommand,
	CART_HALF_WIDTH,
	clamp,
	createInitialLabState,
	fmtNum,
	formatNotebookLine,
	getActiveChallenge,
	getLabChallenges,
	getLabHorizon,
	getMilestoneTime,
	getParamSpecsForLab,
	getParamValue,
	LAB_META,
	LAB_ORDER,
	revealPrediction,
	roundTo,
	samplePuckTrail,
	sampleSpringWave,
	selectPrediction,
	solveCartsState,
	solvePuckState,
	solveSpringState,
	updateLabParam,
	trialNote,
	type ChoiceKey,
	type InsertKind,
	type LabId,
	type LabState,
	type LabTransition,
} from "./lab-engine";
import { ForceDiagram } from "./force-diagram";
import { GRAVITY, horizontalForce, PUSH_START, RELEASE, SLIDING_RATIO, solveForceState } from "./forces";

export interface PhysicsLabProps {
	initialLab?: LabId;
	earned?: readonly string[];
	command: { id: number; text: string } | null;
	onEarn: (id: string, points: number) => void;
	/** An explicit false means the notebook had no eligible destination. */
	onInsert: (line: string) => unknown;
}

// ---------------------------------------------------------------------------
// Hand-crafted SVG Stage 1: 2D Air-Table Puck
// ---------------------------------------------------------------------------

function PuckDiagram({ state, uid }: { state: LabState; uid: string }) {
	const puck = solvePuckState(state.puck, state.time);
	const fullTrail = useMemo(
		() => samplePuckTrail(state.puck, puck.horizon, 48),
		[state.puck, puck.horizon],
	);
	const strobePoints = useMemo(() => {
		const count = Math.max(6, Math.min(14, Math.round(puck.horizon / 0.25)));
		return samplePuckTrail(state.puck, puck.horizon, count);
	}, [state.puck, puck.horizon]);

	const W = 360;
	const H = 224;
	const padL = 36;
	const padR = 16;
	const padT = 18;
	const padB = 28;
	const plotW = W - padL - padR;
	const plotH = H - padT - padB;

	// Equal-length metres in x and y keep the velocity tangent to the arc.
	// Reserve arrow space even with vectors hidden, so toggling never zooms.
	const bounds = useMemo(() => {
		const xs = fullTrail.map(point=>point.x);
		const ys = fullTrail.map(point=>point.y);
		const left = Math.min(...xs), right = Math.max(...xs);
		const bottom = Math.min(...ys), top = Math.max(...ys);
		const margin = 48;
		const scale = Math.min((plotW-2*margin)/Math.max(4,right-left), (plotH-2*margin)/Math.max(2,top-bottom));
		const cx = (left+right)/2, cy = (top+bottom)/2;
		return {
			minX:cx - plotW/(2*scale), maxX:cx + plotW/(2*scale),
			minY:cy - plotH/(2*scale), maxY:cy + plotH/(2*scale),
		};
	}, [fullTrail,plotW,plotH]);

	const toSx = (wx: number) =>
		padL + ((wx - bounds.minX) / (bounds.maxX - bounds.minX)) * plotW;
	const toSy = (wy: number) =>
		padT + plotH - ((wy - bounds.minY) / (bounds.maxY - bounds.minY)) * plotH;

	const px = toSx(puck.x);
	const py = toSy(puck.y);
	const ox = toSx(0);
	const oy = toSy(0);

	// Tick density can differ even though one metre has the same pixel
	// length on each axis. Short arcs still need a labelled vertical scale.
	const tickStep = (extent: number, count: number) =>
		[0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200].find(step => step >= extent / count) ?? 500;
	const stepX = tickStep(bounds.maxX - bounds.minX, 6);
	const stepY = tickStep(bounds.maxY - bounds.minY, 5);

	const xTicks: number[] = [];
	for (let v = Math.ceil(bounds.minX / stepX) * stepX; v <= bounds.maxX; v += stepX) {
		xTicks.push(roundTo(v, 1));
	}
	const yTicks: number[] = [];
	for (let v = Math.ceil(bounds.minY / stepY) * stepY; v <= bounds.maxY; v += stepY) {
		yTicks.push(roundTo(v, 1));
	}

	const fullPathD = fullTrail
		.map((pt, i) => `${i === 0 ? "M" : "L"}${toSx(pt.x).toFixed(1)},${toSy(pt.y).toFixed(1)}`)
		.join(" ");

	const traveledSamples = fullTrail.filter((pt) => pt.t <= puck.t);
	const traveledPathD = [
		...traveledSamples.map(
			(pt, i) => `${i === 0 ? "M" : "L"}${toSx(pt.x).toFixed(1)},${toSy(pt.y).toFixed(1)}`,
		),
		`${traveledSamples.length === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`,
	].join(" ");

	// Vector arrow pixel scaling (bounded so arrows stay readable inside stage)
	const lastPoint = fullTrail[fullTrail.length - 1]!;
	const maxV = Math.max(6, state.puck.speed, Math.hypot(lastPoint.vx, lastPoint.vy));
	const vScale = 40 / maxV;
	const vxEnd = px + puck.vx * vScale;
	const vyEnd = py - puck.vy * vScale;

	const maxA = Math.max(4, puck.accelMag);
	const aScale = 30 / maxA;
	const axEnd = px + state.puck.ax * aScale;
	const ayEnd = py - state.puck.ay * aScale;
	const vxLabel = clamp(vxEnd + (puck.vx >= 0 ? 9 : -9), padL + 10, padL + plotW - 10);
	const vyLabel = clamp(vyEnd + (puck.vy >= 0 ? -6 : 12), padT + 12, padT + plotH - 6);
	const axLabel = clamp(axEnd + (state.puck.ax >= 0 ? 8 : -8), padL + 10, padL + plotW - 10);
	const ayLabel = clamp(ayEnd + (state.puck.ay <= 0 ? 11 : -6), padT + 12, padT + plotH - 6);
	// Nearly vertical motion can put both arrow tips at the plot boundary.
	const stacked = puck.speed > .08 && Math.abs(vxLabel-axLabel)<11 && Math.abs(vyLabel-ayLabel)<13;
	const separate = vxLabel < padL + 26 ? vxLabel + 16 : vxLabel - 16;

	const showApex =
		puck.apexPos !== null &&
		puck.apexTime !== null &&
		(puck.t >= puck.apexTime - 0.03 || Boolean(state.records[getActiveChallenge(state).id]?.revealed));

	return (
		<svg
			className="plab-svg"
			viewBox={`0 0 ${W} ${H}`}
			role="img"
			aria-label={`2D air-table puck at x=${fmtNum(puck.x)} meters, y=${fmtNum(puck.y)} meters, velocity vx=${fmtNum(puck.vx)}, vy=${fmtNum(puck.vy)} meters per second`}
		>
			<defs>
				<marker id={`${uid}-arr-v`} viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
					<path d="M 1 1.5 L 8.5 5 L 1 8.5 z" className="plab-fill-accent" />
				</marker>
				<marker id={`${uid}-arr-vx`} viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
					<path d="M 1 1.5 L 8.5 5 L 1 8.5 z" className="plab-fill-vx" />
				</marker>
				<marker id={`${uid}-arr-vy`} viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
					<path d="M 1 1.5 L 8.5 5 L 1 8.5 z" className="plab-fill-vy" />
				</marker>
				<marker id={`${uid}-arr-a`} viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
					<path d="M 1 1.5 L 8.5 5 L 1 8.5 z" className="plab-fill-accel" />
				</marker>
				<clipPath id={`${uid}-puck-clip`}>
					<rect x={padL} y={padT} width={plotW} height={plotH} rx="6" />
				</clipPath>
			</defs>

			{/* Coordinate stage frame */}
			<rect x={padL} y={padT} width={plotW} height={plotH} rx="6" className="plab-stage-bg" />

			{/* Gridlines */}
			<g clipPath={`url(#${uid}-puck-clip)`}>
				{xTicks.map((val) => {
					const sx = toSx(val);
					return (
						<line
							key={`gx-${val}`}
							x1={sx}
							y1={padT}
							x2={sx}
							y2={padT + plotH}
							className={val === 0 ? "plab-axis-zero" : "plab-gridline"}
						/>
					);
				})}
				{yTicks.map((val) => {
					const sy = toSy(val);
					return (
						<line
							key={`gy-${val}`}
							x1={padL}
							y1={sy}
							x2={padL + plotW}
							y2={sy}
							className={val === 0 ? "plab-axis-zero" : "plab-gridline"}
						/>
					);
				})}

				{/* Full path preview */}
				<path d={fullPathD} className="plab-path-guide" />

				{/* Traveled path */}
				<path d={traveledPathD} className="plab-path-active" />

				{/* Equal-time strobe dots */}
				{strobePoints.map((pt, idx) => {
					const passed = pt.t <= puck.t + 1e-4;
					return (
						<circle
							key={`st-${idx}`}
							cx={toSx(pt.x)}
							cy={toSy(pt.y)}
							r={passed ? 2.4 : 1.7}
							className={passed ? "plab-strobe-done" : "plab-strobe-future"}
						/>
					);
				})}

				{/* Origin crosshair */}
				<circle cx={ox} cy={oy} r="2.8" className="plab-origin-dot" />

				{/* Apex pin */}
				{showApex && puck.apexPos && (
					<g className="plab-apex-pin">
						<line
							x1={toSx(puck.apexPos.x)}
							y1={toSy(puck.apexPos.y)}
							x2={toSx(puck.apexPos.x)}
							y2={oy}
							className="plab-apex-drop"
						/>
						<circle cx={toSx(puck.apexPos.x)} cy={toSy(puck.apexPos.y)} r="3.5" className="plab-apex-dot" />
						<text
							x={clamp(toSx(puck.apexPos.x) + 6, padL + 8, padL + plotW - 64)}
							y={clamp(toSy(puck.apexPos.y) - 7, padT + 12, padT + plotH - 8)}
							className="plab-anno-muted"
						>
							peak ({fmtNum(puck.apexPos.y, 1)} m)
						</text>
					</g>
				)}

				{/* Velocity component decomposition */}
				{state.showVectors && state.showComponents && puck.speed > 0.05 && (
					<g>
						{/* Projection rectangle dashes */}
						{Math.abs(puck.vx) > 0.05 && Math.abs(puck.vy) > 0.05 && (
							<>
								<line x1={vxEnd} y1={py} x2={vxEnd} y2={vyEnd} className="plab-proj-dash" />
								<line x1={px} y1={vyEnd} x2={vxEnd} y2={vyEnd} className="plab-proj-dash" />
							</>
						)}
						{Math.abs(puck.vx) > 0.08 && (
							<>
								<line
									x1={px}
									y1={py}
									x2={vxEnd}
									y2={py}
									className="plab-vec-vx"
									markerEnd={`url(#${uid}-arr-vx)`}
								/>
								<text
									x={(px + vxEnd) / 2}
									y={py + (puck.vy >= 0 ? 12 : -6)}
									textAnchor="middle"
									className="plab-label-vx"
								>
									vₓ
								</text>
							</>
						)}
						{Math.abs(puck.vy) > 0.08 && (
							<>
								<line
									x1={px}
									y1={py}
									x2={px}
									y2={vyEnd}
									className="plab-vec-vy"
									markerEnd={`url(#${uid}-arr-vy)`}
								/>
								<text
									x={px + (puck.vx >= 0 ? -11 : 11)}
									y={(py + vyEnd) / 2 + 3}
									textAnchor="middle"
									className="plab-label-vy"
								>
									vᵧ
								</text>
							</>
						)}
					</g>
				)}

				{/* Acceleration vector */}
				{state.showVectors && puck.accelMag > 0.08 && (
					<g>
						<line
							x1={px}
							y1={py}
							x2={axEnd}
							y2={ayEnd}
							className="plab-vec-accel"
							markerEnd={`url(#${uid}-arr-a)`}
						/>
						<text
							x={stacked ? separate : axLabel}
							y={ayLabel}
							textAnchor="middle"
							className="plab-label-accel"
						>
							a
						</text>
					</g>
				)}

				{/* Resultant velocity vector */}
				{state.showVectors && puck.speed > 0.08 && (
					<g>
						<line
							x1={px}
							y1={py}
							x2={vxEnd}
							y2={vyEnd}
							className="plab-vec-v"
							markerEnd={`url(#${uid}-arr-v)`}
						/>
						<text
							x={vxLabel}
							y={vyLabel}
							textAnchor="middle"
							className="plab-label-v"
						>
							v
						</text>
					</g>
				)}

				{/* Air-table puck */}
				<circle cx={px} cy={py} r="10.5" className="plab-puck-halo" />
				<circle cx={px} cy={py} r="6.5" className="plab-puck-body" />
				<circle cx={px} cy={py} r="2" className="plab-puck-core" />
			</g>

			{/* Axis tick labels */}
			{xTicks.map((val) => {
				const sx = toSx(val);
				if (sx < padL + 4 || sx > padL + plotW - 4) return null;
				return (
					<text key={`tx-${val}`} x={sx} y={H - 12} textAnchor="middle" className="plab-tick">
						{val}
					</text>
				);
			})}
			{yTicks.map((val) => {
				const sy = toSy(val);
				if (sy < padT + 6 || sy > padT + plotH - 4) return null;
				return (
					<text key={`ty-${val}`} x={padL - 6} y={sy + 3} textAnchor="end" className="plab-tick">
						{val}
					</text>
				);
			})}

			<text x={padL + plotW} y={H - 3} textAnchor="end" className="plab-axis-name">
				x (m)
			</text>
			<text x={8} y={padT + 8} textAnchor="start" className="plab-axis-name">
				y (m)
			</text>
		</svg>
	);
}

// ---------------------------------------------------------------------------
// Hand-crafted SVG Stage 2: Harmonic Spring Oscillator + Energy Ledger
// ---------------------------------------------------------------------------

function buildSpringCoilsPath(xStart: number, xEnd: number, cy: number, coils = 10, radius = 11): string {
	const lead = 12;
	const usable = Math.max(16, xEnd - xStart - lead * 2);
	const x0 = xStart + lead;
	let d = `M ${xStart.toFixed(1)},${cy.toFixed(1)} L ${x0.toFixed(1)},${cy.toFixed(1)}`;
	const segments = coils * 2;
	const dx = usable / segments;
	for (let i = 0; i < segments; i++) {
		const midX = x0 + (i + 0.5) * dx;
		const nextX = x0 + (i + 1) * dx;
		const dir = i % 2 === 0 ? -1 : 1;
		d += ` L ${midX.toFixed(1)},${(cy + dir * radius).toFixed(1)}`;
		if (i === segments - 1) {
			d += ` L ${nextX.toFixed(1)},${cy.toFixed(1)}`;
		}
	}
	d += ` L ${xEnd.toFixed(1)},${cy.toFixed(1)}`;
	return d;
}

function SpringDiagram({ state, uid }: { state: LabState; uid: string }) {
	const sp = solveSpringState(state.spring, state.time);
	const wave = useMemo(
		() => sampleSpringWave(state.spring, sp.horizon, 56),
		[state.spring, sp.horizon],
	);

	const W = 360;
	const H = 244;
	const wallX = 32;
	const trackCy = 66;
	const eqX = 194;
	const maxAmp = Math.max(2.0, state.spring.amplitude);
	const pxPerMeter = 104 / maxAmp;
	const blockW = 46;
	const blockH = 38;
	const blockCx = eqX + sp.x * pxPerMeter;
	const blockLeft = blockCx - blockW / 2;
	const springD = buildSpringCoilsPath(wallX, blockLeft, trackCy, 9, 10.5);

	// Restoring force & velocity vectors
	const maxF = Math.max(10, state.spring.k * state.spring.amplitude);
	const fLen = clamp((sp.forceSpring / maxF) * 52, -52, 52);
	const maxV = Math.max(1.5, state.spring.amplitude * sp.omega0);
	const vLen = clamp((sp.v / maxV) * 52, -52, 52);

	// Energy bars (left bottom panel)
	const eMax = Math.max(0.01, sp.initialEnergy);
	const barX = 46;
	const barMaxW = 114;
	const kW = (sp.kineticEnergy / eMax) * barMaxW;
	const uW = (sp.potentialEnergy / eMax) * barMaxW;
	const eW = (sp.totalEnergy / eMax) * barMaxW;

	// Mini x(t) waveform (right bottom panel)
	const wfX = 204;
	const wfY = 160;
	const wfW = 140;
	const wfH = 66;
	const wfMidY = wfY + wfH / 2;
	const wfAmpScale = (wfH * 0.38) / Math.max(0.2, state.spring.amplitude);

	const wavePathD = wave
		.map((pt, i) => {
			const x = wfX + (pt.t / sp.horizon) * wfW;
			const y = wfMidY - pt.x * wfAmpScale;
			return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
		})
		.join(" ");

	const curWfX = wfX + (sp.t / sp.horizon) * wfW;
	const curWfY = wfMidY - sp.x * wfAmpScale;

	return (
		<svg
			className="plab-svg"
			viewBox={`0 0 ${W} ${H}`}
			role="img"
			aria-label={`Harmonic spring block at displacement x=${fmtNum(sp.x)} meters, kinetic energy ${fmtNum(sp.kineticEnergy)} joules, elastic potential ${fmtNum(sp.potentialEnergy)} joules`}
		>
			<defs>
				<marker id={`${uid}-sp-v`} viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
					<path d="M 1 1.5 L 8.5 5 L 1 8.5 z" className="plab-fill-accent" />
				</marker>
				<marker id={`${uid}-sp-f`} viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
					<path d="M 1 1.5 L 8.5 5 L 1 8.5 z" className="plab-fill-accel" />
				</marker>
			</defs>

			{/* Top mechanical stage */}
			<rect x="10" y="10" width="340" height="122" rx="8" className="plab-stage-bg" />

			{/* Track floor */}
			<line x1={wallX} y1={trackCy + blockH / 2 + 5} x2="338" y2={trackCy + blockH / 2 + 5} className="plab-track-rail" />

			{/* Fixed wall + hatching */}
			<rect x="20" y="26" width="12" height="66" rx="2" className="plab-wall-block" />
			{[32, 42, 52, 62, 72, 82].map((hy) => (
				<line key={hy} x1="21" y1={hy + 6} x2="31" y2={hy - 2} className="plab-wall-hatch" />
			))}

			{/* Equilibrium and amplitude markers */}
			<line x1={eqX} y1="22" x2={eqX} y2="112" className="plab-eq-line" />
			<text x={eqX} y="124" textAnchor="middle" className="plab-tick">
				x = 0
			</text>
			{[-state.spring.amplitude, state.spring.amplitude].map((amp) => {
				const tx = eqX + amp * pxPerMeter;
				return (
					<g key={amp}>
						<line x1={tx} y1="94" x2={tx} y2="104" className="plab-axis-zero" />
						<text x={tx} y="116" textAnchor="middle" className="plab-tick">
							{amp > 0 ? `+${fmtNum(amp, 1)}` : fmtNum(amp, 1)} m
						</text>
					</g>
				);
			})}

			{/* Coiled spring */}
			<path d={springD} className="plab-spring-coil" />

			{/* Mass block */}
			<g>
				<rect
					x={blockLeft}
					y={trackCy - blockH / 2}
					width={blockW}
					height={blockH}
					rx="6"
					className="plab-mass-block"
				/>
				<circle cx={blockLeft + 11} cy={trackCy + blockH / 2 + 2.5} r="2.8" className="plab-wheel" />
				<circle cx={blockLeft + blockW - 11} cy={trackCy + blockH / 2 + 2.5} r="2.8" className="plab-wheel" />
				<text x={blockCx} y={trackCy - 2} textAnchor="middle" className="plab-block-label">
					{fmtNum(state.spring.mass, 1)} kg
				</text>
				<text x={blockCx} y={trackCy + 11} textAnchor="middle" className="plab-block-sub">
					x={fmtNum(sp.x, 2)}
				</text>
			</g>

			{/* Restoring force arrow (below/center) and velocity arrow (above) */}
			{state.showVectors && Math.abs(fLen) > 4 && (
				<g>
					<line
						x1={blockCx}
						y1={trackCy - blockH / 2 - 8}
						x2={blockCx + fLen}
						y2={trackCy - blockH / 2 - 8}
						className="plab-vec-accel"
						markerEnd={`url(#${uid}-sp-f)`}
					/>
					<text
						x={blockCx + fLen / 2}
						y={trackCy - blockH / 2 - 14}
						textAnchor="middle"
						className="plab-label-accel"
					>
						Fₛ
					</text>
				</g>
			)}
			{state.showVectors && Math.abs(vLen) > 4 && (
				<g>
					<line
						x1={blockCx}
						y1={trackCy - blockH / 2 - 22}
						x2={blockCx + vLen}
						y2={trackCy - blockH / 2 - 22}
						className="plab-vec-v"
						markerEnd={`url(#${uid}-sp-v)`}
					/>
					<text
						x={clamp(blockCx + vLen + (vLen > 0 ? 9 : -9), 42, 340)}
						y={trackCy - blockH / 2 - 19}
						textAnchor="middle"
						className="plab-label-v"
					>
						v
					</text>
				</g>
			)}

			{/* Bottom left: Energy conservation bars */}
			<rect x="10" y="142" width="184" height="92" rx="8" className="plab-stage-bg" />
			<text x="20" y="157" className="plab-subpanel-title">
				ENERGY (J)
			</text>
			<text x="184" y="157" textAnchor="end" className="plab-tick">
				E₀ = {fmtNum(sp.initialEnergy, 1)} J
			</text>

			{/* K bar */}
			<text x="20" y="177" className="plab-label-vx">K</text>
			<rect x={barX} y="168" width={barMaxW} height="10" rx="3" className="plab-bar-track" />
			<rect x={barX} y="168" width={Math.max(0, kW)} height="10" rx="3" className="plab-bar-k" />
			<text x="184" y="177" textAnchor="end" className="plab-tick">
				{fmtNum(sp.kineticEnergy, 1)}
			</text>

			{/* U_s bar */}
			<text x="20" y="198" className="plab-label-vy">Uₛ</text>
			<rect x={barX} y="189" width={barMaxW} height="10" rx="3" className="plab-bar-track" />
			<rect x={barX} y="189" width={Math.max(0, uW)} height="10" rx="3" className="plab-bar-u" />
			<text x="184" y="198" textAnchor="end" className="plab-tick">
				{fmtNum(sp.potentialEnergy, 1)}
			</text>

			{/* E_tot bar */}
			<text x="20" y="219" className="plab-label-v">E</text>
			<rect x={barX} y="210" width={barMaxW} height="10" rx="3" className="plab-bar-track" />
			<rect x={barX} y="210" width={Math.max(0, eW)} height="10" rx="3" className="plab-bar-e" />
			<text x="184" y="219" textAnchor="end" className="plab-tick">
				{fmtNum(sp.totalEnergy, 1)}
			</text>

			{/* Bottom right: Live x(t) phase waveform */}
			<rect x="200" y="142" width="150" height="92" rx="8" className="plab-stage-bg" />
			<text x="210" y="157" className="plab-subpanel-title">
				x(t) WAVE
			</text>
			<text x="342" y="157" textAnchor="end" className="plab-tick">
				{sp.oscillationPeriod === null ? "No cycle" : "T=" + fmtNum(sp.oscillationPeriod, 2) + "s"}
			</text>
			<line x1={wfX} y1={wfMidY} x2={wfX + wfW} y2={wfMidY} className="plab-gridline" />
			<path d={wavePathD} className="plab-wave-path" />
			<line x1={curWfX} y1={wfY + 4} x2={curWfX} y2={wfY + wfH - 2} className="plab-eq-line" />
			<circle cx={curWfX} cy={curWfY} r="3.6" className="plab-puck-body" />
		</svg>
	);
}

// ---------------------------------------------------------------------------
// Hand-crafted SVG Stage 3: 1D Momentum Carts + Impulse Ledger
// ---------------------------------------------------------------------------

function CartsDiagram({ state, uid }: { state: LabState; uid: string }) {
	const c = solveCartsState(state.carts, state.time);
	const W = 360;
	const H = 236;

	// One scale per trial. Both positions are piecewise linear, so the
	// endpoints and the instant of contact bound the entire path.
	const {low,high,end,ticks} = useMemo(() => {
		const start = solveCartsState(state.carts, 0);
		const end = solveCartsState(state.carts, start.horizon);
		const impact = solveCartsState(state.carts, start.collisionTime ?? 0);
		const low = Math.min(-4, start.xA, impact.xA, end.xA) - CART_HALF_WIDTH;
		const high = Math.max(4, start.xB, impact.xB, end.xB) + CART_HALF_WIDTH;
		const step = [2, 5, 10].find(n => (high-low)/n <= 6) ?? 20;
		const ticks:number[] = [];
		for (let x = Math.ceil(low/step)*step; x <= high; x += step) ticks.push(x);
		return { low, high, end, ticks };
	}, [state.carts]);

	const trackLeft = 20;
	const trackRight = 340;
	const trackY = 98;
	// Leave space at the edges for the full velocity arrows.
	const scale = (trackRight - trackLeft - 80) / (high - low);
	const toX = (wx: number) => trackLeft + 40 + (wx - low) * scale;
	const cartPxW = 2 * CART_HALF_WIDTH * scale;
	const cartH = 30;
	const sxA = toX(c.xA);
	const sxB = toX(c.xB);
	const sxCm = toX(c.xCm);

	const maxVel = Math.max(4, Math.abs(state.carts.velA), Math.abs(state.carts.velB), Math.abs(end.vA), Math.abs(end.vB));
	const vScale = 44 / maxVel;
	const lenVA = c.vA * vScale;
	const lenVB = c.vB * vScale;

	// Momentum bipolar bars
	const maxP = Math.max(
		6,
		Math.abs(state.carts.massA * state.carts.velA),
		Math.abs(state.carts.massB * state.carts.velB),
		Math.abs(end.pA),
		Math.abs(end.pB),
		Math.abs(end.pTotal),
	);
	const pMid = 190;
	const pHalfW = 104;
	const barRect = (val: number) => {
		const w = Math.abs(val / maxP) * pHalfW;
		return { x: val >= 0 ? pMid : pMid - w, width: w };
	};
	const pARect = barRect(c.pA);
	const pBRect = barRect(c.pB);
	const pTRect = barRect(c.pTotal);

	const contactX = (sxA + sxB) / 2;

	return (
		<svg
			className="plab-svg"
			viewBox={`0 0 ${W} ${H}`}
			role="img"
			aria-label={`Momentum carts: Cart A velocity ${fmtNum(c.vA)} m/s, Cart B velocity ${fmtNum(c.vB)} m/s, total momentum ${fmtNum(c.pTotal)} kilogram meters per second`}
		>
			<defs>
				<marker id={`${uid}-c-a`} viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
					<path d="M 1 1.5 L 8.5 5 L 1 8.5 z" className="plab-fill-accent" />
				</marker>
				<marker id={`${uid}-c-b`} viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
					<path d="M 1 1.5 L 8.5 5 L 1 8.5 z" className="plab-fill-vy" />
				</marker>
				<clipPath id={`${uid}-cart-clip`}>
					<rect x="10" y="10" width="340" height="122" rx="8" />
				</clipPath>
			</defs>

			{/* Top track stage */}
			<rect x="10" y="10" width="340" height="122" rx="8" className="plab-stage-bg" />

			<g clipPath={`url(#${uid}-cart-clip)`}>
				{/* Track rail + ticks */}
				<line x1={trackLeft} y1={trackY} x2={trackRight} y2={trackY} className="plab-track-rail" />
				{ticks.map((m) => {
					const tx = toX(m);
					if (tx < trackLeft + 6 || tx > trackRight - 6) return null;
					return (
						<g key={m}>
							<line x1={tx} y1={trackY} x2={tx} y2={trackY + 6} className="plab-axis-zero" />
							<text x={tx} y={trackY + 18} textAnchor="middle" className="plab-tick">
								{m}m
							</text>
						</g>
					);
				})}

				{/* Center-of-mass gliding marker */}
				<line x1={sxCm} y1="22" x2={sxCm} y2={trackY - 2} className="plab-cm-line" />
				<polygon
					points={`${sxCm},${trackY - 5} ${sxCm + 4.5},${trackY} ${sxCm},${trackY + 5} ${sxCm - 4.5},${trackY}`}
					className="plab-cm-diamond"
				/>
				<text x={clamp(sxCm, 38, 322)} y="22" textAnchor="middle" className="plab-anno-muted">
					CM (v={fmtNum(c.vCm, 1)})
				</text>

				{/* Impact ripple */}
				{c.justCollided && (
					<g className="plab-impact-ring">
						<circle cx={contactX} cy={trackY - cartH / 2 - 4} r="14" />
						<circle cx={contactX} cy={trackY - cartH / 2 - 4} r="22" />
					</g>
				)}

				{/* Cart A */}
				<g>
					<rect
						x={sxA - cartPxW / 2}
						y={trackY - cartH - 5}
						width={cartPxW}
						height={cartH}
						rx="5"
						className="plab-cart-a"
					/>
					<circle cx={sxA - cartPxW * 0.28} cy={trackY - 3} r="3.2" className="plab-wheel" />
					<circle cx={sxA + cartPxW * 0.28} cy={trackY - 3} r="3.2" className="plab-wheel" />
					<text x={sxA} y={trackY - cartH / 2 - 7} textAnchor="middle" className="plab-block-label">
						A
					</text>
					<text x={sxA} y={trackY - cartH / 2 + 4} textAnchor="middle" className="plab-block-sub">
						{cartPxW >= 25 ? fmtNum(state.carts.massA, 1) + "kg" : ""}
					</text>
					{state.showVectors && Math.abs(lenVA) > 4 && (
						<>
							<line
								x1={sxA}
								y1={40}
								x2={sxA + lenVA}
								y2={40}
								className="plab-vec-v"
								markerEnd={`url(#${uid}-c-a)`}
							/>
							<text
								x={clamp(sxA + lenVA / 2, 26, 334)}
								y={34}
								textAnchor="middle"
								className="plab-label-v"
							>
								{fmtNum(c.vA, 1)}
							</text>
						</>
					)}
				</g>

				{/* Cart B */}
				<g>
					<rect
						x={sxB - cartPxW / 2}
						y={trackY - cartH - 5}
						width={cartPxW}
						height={cartH}
						rx="5"
						className="plab-cart-b"
					/>
					<circle cx={sxB - cartPxW * 0.28} cy={trackY - 3} r="3.2" className="plab-wheel" />
					<circle cx={sxB + cartPxW * 0.28} cy={trackY - 3} r="3.2" className="plab-wheel" />
					<text x={sxB} y={trackY - cartH / 2 - 7} textAnchor="middle" className="plab-block-label">
						B
					</text>
					<text x={sxB} y={trackY - cartH / 2 + 4} textAnchor="middle" className="plab-block-sub">
						{cartPxW >= 25 ? fmtNum(state.carts.massB, 1) + "kg" : ""}
					</text>
					{state.showVectors && Math.abs(lenVB) > 4 && (
						<>
							<line
								x1={sxB}
								y1={trackY - cartH - 15}
								x2={sxB + lenVB}
								y2={trackY - cartH - 15}
								className="plab-vec-vy"
								markerEnd={`url(#${uid}-c-b)`}
							/>
							<text
								x={clamp(sxB + lenVB / 2, 26, 334)}
								y={trackY - cartH - 21}
								textAnchor="middle"
								className="plab-label-vy"
							>
								{fmtNum(c.vB, 1)}
							</text>
						</>
					)}
				</g>
			</g>

			{/* Bottom momentum conservation panel */}
			<rect x="10" y="142" width="340" height="84" rx="8" className="plab-stage-bg" />
			<text x="20" y="157" className="plab-subpanel-title">
				MOMENTUM (kg·m/s)
			</text>
			<text x="340" y="157" textAnchor="end" className="plab-tick">
				{c.hasCollided ? `K lost = ${fmtNum(c.kLoss, 1)} J` : c.collisionTime === null ? "no collision" :
					c.collisionTime > c.horizon ? "no impact in this run" : `impact at t = ${fmtNum(c.collisionTime, 2)} s`}
			</text>

			{/* Zero axis for bipolar momentum bars */}
			<line x1={pMid} y1="163" x2={pMid} y2="220" className="plab-axis-zero" />

			{/* p_A */}
			<text x="20" y="175" className="plab-label-v">pₐ</text>
			<rect x={pMid - pHalfW} y="166" width={pHalfW * 2} height="9" rx="3" className="plab-bar-track" />
			<rect x={pARect.x} y="166" width={pARect.width} height="9" rx="3" className="plab-bar-e" />
			<text x="340" y="175" textAnchor="end" className="plab-tick">{fmtNum(c.pA, 1)}</text>

			{/* p_B */}
			<text x="20" y="194" className="plab-label-vy">pᵦ</text>
			<rect x={pMid - pHalfW} y="185" width={pHalfW * 2} height="9" rx="3" className="plab-bar-track" />
			<rect x={pBRect.x} y="185" width={pBRect.width} height="9" rx="3" className="plab-bar-u" />
			<text x="340" y="194" textAnchor="end" className="plab-tick">{fmtNum(c.pB, 1)}</text>

			{/* p_tot */}
			<text x="20" y="213" className="plab-label-vx">Total</text>
			<rect x={pMid - pHalfW} y="204" width={pHalfW * 2} height="9" rx="3" className="plab-bar-track" />
			<rect data-momentum="total" x={pTRect.x} y="204" width={pTRect.width} height="9" rx="3" className="plab-bar-k" />
			<text x="340" y="213" textAnchor="end" className="plab-tick">{fmtNum(c.pTotal, 1)}</text>
		</svg>
	);
}

// ---------------------------------------------------------------------------
// Main PhysicsLab Panel Component
// ---------------------------------------------------------------------------

function navigateChoices(event: KeyboardEvent<HTMLDivElement>) {
	if (event.altKey || event.metaKey || event.ctrlKey) return;
	const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
	const index = buttons.indexOf(event.target as HTMLButtonElement);
	if (index < 0) return;
	let next: number;
	switch (event.key) {
		case "ArrowDown": case "ArrowRight": next = (index + 1) % buttons.length; break;
		case "ArrowUp": case "ArrowLeft": next = (index + buttons.length - 1) % buttons.length; break;
		case "Home": next = 0; break;
		case "End": next = buttons.length - 1; break;
		default: return;
	}
	event.preventDefault();
	buttons[next]!.focus();
	buttons[next]!.click();
}

function Apparatus({lab}: {lab:LabId}) {
	return <svg className="plab-apparatus" viewBox="0 0 54 30" fill="none" stroke="currentColor" strokeWidth="1.7"
		strokeLinecap="round" strokeLinejoin="round" focusable="false" aria-hidden="true">
		{lab === "puck" && <>
			<path d="M3 25Q26-16 51 25" strokeDasharray="2 4"/>
			<path d="M3 26h48M15 18l9 3m-9-3 1-8" opacity=".5"/>
			<circle cx="18" cy="8" r="5" fill="#ea9361" stroke="#523725"/>
		</>}
		{lab === "spring" && <>
			<path d="M5 6v19h44M5 15h5l3-7 4 14 4-14 4 14 4-14 3 7h4"/>
			<rect x="36" y="7" width="12" height="17" rx="2" fill="#7fc8b8" stroke="#433430"/>
		</>}
		{lab === "carts" && <>
			<path d="M3 26h48M6 6h12l-3-3m3 3-3 3m33-3H36l3-3m-3 3 3 3"/>
			{[4,31].map((x,i)=><g key={x} transform={`translate(${x} 0)`} stroke="#473528">
				<rect y="12" width="19" height="9" rx="2" fill={i ? "#87b9d5" : "#ee9e64"}/>
				<path d="M4 20v3m11-3v3" stroke="currentColor" strokeWidth="4"/>
			</g>)}
		</>}
		{lab === "forces" && <>
			<path d="M5 25h44M3 15h11l-4-4m4 4-4 4m25-4h16l-4-4m4 4-4 4"/>
			<rect x="17" y="6" width="16" height="18" rx="1" fill="#f4c566" stroke="#44362c"/>
			<path d="m20 9 10 12m0-12L20 21" stroke="#88542f"/>
		</>}
	</svg>;
}

export function PhysicsLab({ command, onEarn, onInsert, earned, initialLab = "puck" }: PhysicsLabProps) {
	const uid = useId().replace(/:/g, "");
	const [state, setState] = useState<LabState>(() => ({ ...createInitialLabState(earned), activeLab: initialLab }));
	const [feedback, setFeedback] = useState<string>(
		initialLab === "forces" ? 'Say “show predictions” or “play” to explore.' : 'Say “play”, “set angle 60”, “forces” or “insert result”.',
	);
	const [feedbackTone, setFeedbackTone] = useState<"idle" | "ok" | "warn">("idle");

	const stateRef = useRef<LabState>(state);
	stateRef.current = state;

	const onEarnRef = useRef(onEarn);
	onEarnRef.current = onEarn;

	const onInsertRef = useRef(onInsert);
	onInsertRef.current = onInsert;
	const phrases = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (state.showHelp) phrases.current?.scrollIntoView?.({block:"nearest"});
	}, [state.showHelp]);

	const lastCommandIdRef = useRef<number | null>(null);

	const commitTransition = (transition: LabTransition) => {
		stateRef.current = transition.state;
		setState(transition.state);
		setFeedback(transition.feedback);
		setFeedbackTone(transition.matched ? "ok" : "warn");
		if (transition.earned) {
			onEarnRef.current(transition.earned.id, transition.earned.points);
		}
		if (transition.insertLine && onInsertRef.current(transition.insertLine) === false) {
			setFeedback("Open a notebook before inserting this line.");
			setFeedbackTone("warn");
		}
	};

	// Process isolated final voice commands relayed from the host
	useEffect(() => {
		if (!command || command.id === lastCommandIdRef.current) return;
		lastCommandIdRef.current = command.id;
		const transition = applyLabVoiceCommand(stateRef.current, command.text);
		commitTransition(transition);
	}, [command]);

	// Animation loop when playing
	useEffect(() => {
		if (!state.playing) return;
		let rafId = 0;
		let prevTs: number | null = null;

		const tick = (ts: number) => {
			if (prevTs === null) {
				prevTs = ts;
			}
			const dt = Math.min(0.05, Math.max(0, (ts - prevTs) / 1000));
			prevTs = ts;

			const cur = stateRef.current;
			if (!cur.playing) return;
			const horizon = getLabHorizon(cur);
			const nextTime = Math.min(horizon, cur.time + dt);
			const stillPlaying = nextTime < horizon;

			const nextState: LabState = { ...cur, time: nextTime, playing: stillPlaying };
			stateRef.current = nextState;
			setState(nextState);

			if (stillPlaying) {
				rafId = window.requestAnimationFrame(tick);
			} else {
				setFeedback("End of run. Press Play or say “play” to restart.");
				setFeedbackTone("idle");
			}
		};

		rafId = window.requestAnimationFrame(tick);
		return () => window.cancelAnimationFrame(rafId);
	}, [state.playing, state.activeLab]);

	const horizon = getLabHorizon(state);
	const challenge = getActiveChallenge(state);
	const challengesForLab = getLabChallenges(state.activeLab);
	const savedBadge = earned?.includes(challenge.id);
	const challengePos = (state.challengeIndex[state.activeLab] ?? 0) % challengesForLab.length;
	const record = state.records[challenge.id] ?? {
		selected: null,
		revealed: false,
		correct: null,
		earned: false,
	};

	const activeSpecs = getParamSpecsForLab(state.activeLab);
	const milestone = getMilestoneTime(state);
	const milestoneLabel = milestone.label === "midpoint" ? "Midpoint" : LAB_META[state.activeLab].milestoneLabel;
	const force = state.activeLab === "forces" ? solveForceState(state.forces, state.time) : null;
	const explanation = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (record.revealed) {
			explanation.current?.scrollIntoView?.({ block: "nearest" });
		}
	}, [state.activeLab, challenge.id, record.revealed]);

	const telemetry = useMemo(() => {
		if (force) {
			return [
				{ label: "Friction (x)", value: fmtNum(force.frictionX), unit: "N" },
				{ label: "Acceleration", value: fmtNum(force.acceleration), unit: "m/s²" },
				{ label: "Velocity", value: fmtNum(force.velocity), unit: "m/s" },
				{ label: "Position", value: fmtNum(force.position), unit: "m" },
			];
		}
		if (state.activeLab === "puck") {
			const s = solvePuckState(state.puck, state.time);
			return [
				{ label: "Position (x, y)", value: `${fmtNum(s.x, 2)}, ${fmtNum(s.y, 2)}`, unit: "m" },
				{ label: "Components vₓ, vᵧ", value: `${fmtNum(s.vx, 2)}, ${fmtNum(s.vy, 2)}`, unit: "m/s" },
				{ label: "Speed |v|", value: fmtNum(s.speed, 2), unit: "m/s" },
				{
					label: s.apexTime !== null ? "Time to peak" : "Accel. |a|",
					value: s.apexTime !== null ? fmtNum(s.apexTime, 2) : fmtNum(s.accelMag, 2),
					unit: s.apexTime !== null ? "s" : "m/s²",
				},
			];
		}
		if (state.activeLab === "spring") {
			const s = solveSpringState(state.spring, state.time);
			return [
				{ label: "Displacement x", value: fmtNum(s.x, 2), unit: "m" },
				{ label: "Velocity v", value: fmtNum(s.v, 2), unit: "m/s" },
				{ label: "Kinetic / Elastic", value: `${fmtNum(s.kineticEnergy, 1)} / ${fmtNum(s.potentialEnergy, 1)}`, unit: "J" },
				{ label: s.regime === "underdamped" ? "Damped period" : "Period T", value: s.oscillationPeriod === null ? "No cycle" : fmtNum(s.oscillationPeriod, 2), unit: s.oscillationPeriod === null ? "" : "s" },
			];
		}
		const s = solveCartsState(state.carts, state.time);
		return [
			{ label: "Velocities vₐ, vᵦ", value: `${fmtNum(s.vA, 2)}, ${fmtNum(s.vB, 2)}`, unit: "m/s" },
			{ label: "Total momentum", value: fmtNum(s.pTotal, 2), unit: "kg·m/s" },
			{ label: "Kinetic energy", value: fmtNum(s.kTotal, 2), unit: "J" },
			{ label: "Impulse on B", value: fmtNum(s.impulseOnB, 2), unit: "N·s" },
		];
	}, [state, force]);

	const handleSwitchLab = (lab: LabId) => {
		const next: LabState = { ...stateRef.current, activeLab: lab, playing: false, time: 0 };
		stateRef.current = next;
		setState(next);
		setFeedback(`Switched to ${LAB_META[lab].label}.`);
		setFeedbackTone("idle");
	};

	const handleTogglePlay = () => {
		const cur = stateRef.current;
		commitTransition(applyLabVoiceCommand(cur, cur.playing ? "pause" : "play"));
	};

	const handleScrub = (nextT: number) => {
		const cur = stateRef.current;
		const h = getLabHorizon(cur);
		const next = { ...cur, playing: false, time: clamp(nextT, 0, h) };
		stateRef.current = next;
		setState(next);
		setFeedback("Paused at t = " + fmtNum(next.time) + " s.");
		setFeedbackTone("idle");
	};

	const handleStep = (delta: number) => handleScrub(stateRef.current.time + delta);

	const handleMilestone = () => {
		const ms = getMilestoneTime(stateRef.current);
		handleScrub(ms.time);
		setFeedback(`Jumped to ${ms.label} (t = ${fmtNum(ms.time)} s).`);
		setFeedbackTone("ok");
	};

	const handleReset = () => {
		const cur = stateRef.current;
		const next = { ...cur, playing: false, time: 0 };
		stateRef.current = next;
		setState(next);
		setFeedback("Reset time to 0.00 s.");
		setFeedbackTone("idle");
	};

	const handleParamChange = (lab: LabId, key: string, value: number) => {
		const updated = updateLabParam(stateRef.current, lab, key, value);
		if (lab === "forces" && updated.state.records !== stateRef.current.records) {
			setFeedback("New trial. Say “show predictions” or “jump to push”.");
			setFeedbackTone("idle");
		}
		stateRef.current = updated.state;
		setState(updated.state);
	};

	const handleSelectChoice = (choice: ChoiceKey) => {
		commitTransition(selectPrediction(stateRef.current, choice));
	};

	const handleReveal = () => {
		commitTransition(revealPrediction(stateRef.current));
	};

	const handleCycleChallenge = (delta: 1 | -1) => {
		const cur = stateRef.current;
		const list = getLabChallenges(cur.activeLab);
		const idx = ((cur.challengeIndex[cur.activeLab] ?? 0) + delta + list.length) % list.length;
		const next: LabState = {
			...cur,
			challengeIndex: { ...cur.challengeIndex, [cur.activeLab]: idx },
		};
		stateRef.current = next;
		setState(next);
		setFeedback(`Challenge ${idx + 1}/${list.length}: ${list[idx]!.title}.`);
		setFeedbackTone("idle");
	};

	const handleInsert = (kind: InsertKind) => {
		const line = formatNotebookLine(stateRef.current, kind);
		if (onInsertRef.current(line) === false) {
			setFeedback("Open a notebook before inserting this line.");
			setFeedbackTone("warn");
			return;
		}
		setFeedback(
			kind === "formula"
				? "Inserted governing formula into notebook."
				: "Inserted live reading into notebook.",
		);
		setFeedbackTone("ok");
	};

	// Keep friction next to the diagram so a paused push responds in view.
	const lab = useRef<HTMLElement>(null);
	function jump(selector:string) {
		const target = lab.current?.querySelector<HTMLElement>(selector);
		target?.focus({preventScroll:true});
		scrollLabSection(lab.current,selector);
	}
	const parameters = (
		<div className="plab-card plab-params" tabIndex={-1} role="group" aria-label="Experiment controls">
			<div className="plab-params-head">
				<span className="plab-section-kicker">Parameters</span>
				{state.activeLab === "carts" && (
					<div className="plab-preset-group">
						<button
							type="button"
							className="plab-chip"
							aria-pressed={state.carts.restitution >= 0.99}
							onClick={() => handleParamChange("carts", "restitution", 1)}
						>
							Elastic
						</button>
						<button
							type="button"
							className="plab-chip"
							aria-pressed={state.carts.restitution <= 0.01}
							onClick={() => handleParamChange("carts", "restitution", 0)}
						>
							Sticky
						</button>
					</div>
				)}
			</div>

			<div className="plab-param-grid">
				{activeSpecs.map((spec) => {
					const val = getParamValue(state, spec.lab, spec.key)!;
					const unitSuffix = spec.unit ? ` ${spec.unit}` : "";
					return (
						<label key={`${spec.lab}-${spec.key}`} className="plab-param">
							<span className="plab-param-row">
								<span className="plab-param-name">
									<strong>{spec.symbol}</strong> {spec.label}
								</span>
								<span className="plab-param-val">
									{fmtNum(val, spec.decimals)}
									{unitSuffix}
								</span>
							</span>
							<input
								type="range"
								className="plab-range"
								aria-label={`${spec.label} (${spec.symbol})`}
								aria-valuetext={force && spec.key === "push" ? horizontalForce(val) : `${fmtNum(val, spec.decimals)}${unitSuffix}`}
								min={spec.min}
								max={spec.max}
								step={spec.step}
								value={val}
								onChange={(e) =>
									handleParamChange(spec.lab, spec.key, Number(e.target.value))
								}
							/>
						</label>
					);
				})}
			</div>
			{force && <p className="plab-force-facts">
				Static limit · μₛmg = {roundTo(force.staticLimit, 4)} N<br />
				Sliding · μₖmg = {roundTo(force.kinetic, 3)} N<br />
				On this level floor g = {GRAVITY} m/s². Both coefficients are unitless.
				Here μₖ = {SLIDING_RATIO} × μₛ = {roundTo(SLIDING_RATIO * state.forces.friction, 3)}.
			</p>}
		</div>
	);

	return (
		<section className="plab" ref={lab} aria-label="Interactive Physics Lab" data-lab={state.activeLab}>
			{/* Experiment tabs + voice help toggle */}
			<div className="plab-tabs-row">
				<div className="plab-tabs" role="tablist" aria-label="Physics experiments" onKeyDown={navigateChoices}>
					{LAB_ORDER.map((id) => {
						const active = state.activeLab === id;
						return (
							<button
								key={id}
								type="button"
								role="tab"
								id={`${uid}-tab-${id}`}
								tabIndex={active ? 0 : -1}
								aria-controls={`${uid}-stage`}
								aria-selected={active}
								className="plab-tab"
								data-active={active || undefined}
								onClick={() => handleSwitchLab(id)}
							>
								<Apparatus lab={id}/>
								{LAB_META[id].shortLabel}
							</button>
						);
					})}
				</div>
				<button
					type="button"
					className="plab-icon-btn"
					aria-expanded={state.showHelp}
					aria-label="Toggle voice phrases guide"
					title="Voice phrases"
					onClick={() => {
						const next = { ...stateRef.current, showHelp: !stateRef.current.showHelp };
						stateRef.current = next;
						setState(next);
					}}
				>
					<CircleHelp size={15} />
				</button>
				<nav className="plab-index" aria-label="Experiment sections">
					<button type="button" onClick={()=>jump(".plab-challenge")}>Predictions</button>
					<button type="button" onClick={()=>jump(".plab-params")}>Controls</button>
				</nav>
			</div>

			{/* Voice feedback strip */}
			<div className="plab-feedback" role="status" aria-live="polite" data-tone={feedbackTone}>
				<span className="plab-feedback-dot" aria-hidden="true" />
				<span>{feedback}</span>
			</div>

			{/* Collapsible voice phrases reference */}
			{state.showHelp && (
				<div ref={phrases} className="plab-help" aria-label="Voice command phrases">
					<div className="plab-help-title">Speak any phrase (or use controls below)</div>
					<dl className="plab-help-list">
						<dt>Switch lab</dt>
						<dd>“puck”, “spring”, “carts”, “forces”, “next lab”</dd>
						<dt>Playback</dt>
						<dd>“play”, “pause”, “reset”, “step”, “time 1.2”, {force && "“jump to push”, "}“jump to {milestone.label}”</dd>
						<dt>Variables</dt>
						<dd>{{
							puck: "“set angle 60”, “set speed to 6”, “show components”",
							spring: "“mass is 4”, “double stiffness”, “undamped”",
							carts: "“set cart B mass to 3”, “elastic”, “inelastic”",
							forces: "“set push to minus 30 newtons”, “set friction to point five”, “double mass”, “no friction”",
						}[state.activeLab]}</dd>
						<dt>Predict &amp; XP</dt>
						<dd>{force ? "“predict left”, “zero”, “right”" : "“predict A”"}, “reveal”, “next challenge”</dd>
						<dt>Notebook</dt>
						<dd>“insert result”, “insert formula”</dd>
						<dt>Return</dt>
						<dd>“back to study room”, “back to lesson”</dd>
					</dl>
				</div>
			)}

			{/* Hand-crafted SVG simulation stage */}
			<div className="plab-stage-card" tabIndex={-1} role="tabpanel" id={`${uid}-stage`} aria-labelledby={`${uid}-tab-${state.activeLab}`}>
				<div className="plab-stage-bar">
					<span className="plab-time-pill" data-testid="plab-time">
						t = {fmtNum(state.time, 2)} s
					</span>
					<div className="plab-stage-toggles">
						<button
							type="button"
							className="plab-chip"
							aria-pressed={state.showVectors}
							onClick={() => {
								const next = { ...stateRef.current, showVectors: !stateRef.current.showVectors };
								stateRef.current = next;
								setState(next);
							}}
						>
							<Compass size={12} />
							<span>Vectors</span>
						</button>
						{state.activeLab === "puck" && (
							<button
								type="button"
								className="plab-chip"
								aria-pressed={state.showComponents}
								disabled={!state.showVectors}
								onClick={() => {
									const next = {
										...stateRef.current,
										showComponents: !stateRef.current.showComponents,
									};
									stateRef.current = next;
									setState(next);
								}}
							>
								<span>vₓ / vᵧ</span>
							</button>
						)}
					</div>
				</div>

				{force && <p className="plab-force-plan">
					{state.forces.mass} kg crate starts at rest · Right is positive<br />
					Push <strong>{horizontalForce(state.forces.push)}</strong> from {PUSH_START} to {RELEASE} s
				</p>}
				<div className="plab-svg-wrap">
					{state.activeLab === "puck" && <PuckDiagram state={state} uid={uid} />}
					{state.activeLab === "spring" && <SpringDiagram state={state} uid={uid} />}
					{state.activeLab === "carts" && <CartsDiagram state={state} uid={uid} />}
					{force && <ForceDiagram params={state.forces} reading={force} vectors={state.showVectors} />}
				</div>

				{/* Transport & Time Scrubber */}
				<div className="plab-transport">
					<div className="plab-transport-btns">
						<button
							type="button"
							className="plab-btn plab-btn-primary"
							onClick={handleTogglePlay}
							aria-label={state.playing ? "Pause simulation" : "Play simulation"}
						>
							{state.playing ? <Pause size={14} /> : <Play size={14} />}
							<span>{state.playing ? "Pause" : "Play"}</span>
						</button>
						<button
							type="button"
							className="plab-icon-btn"
							onClick={() => handleStep(-0.25)}
							aria-label="Step back 0.25 seconds"
							title="Step back (−0.25 s)"
						>
							<SkipBack size={14} />
						</button>
						<button
							type="button"
							className="plab-icon-btn"
							onClick={() => handleStep(0.25)}
							aria-label="Step forward 0.25 seconds"
							title="Step forward (+0.25 s)"
						>
							<SkipForward size={14} />
						</button>
						<button
							type="button"
							className="plab-icon-btn"
							onClick={handleReset}
							aria-label="Reset time to zero"
							title="Reset time"
						>
							<RotateCcw size={14} />
						</button>
						{force && <button
							type="button"
							className="plab-chip plab-milestone-btn"
							onClick={() => handleScrub(PUSH_START)}
							title="Jump to push"
						>Push</button>}
						<button
							type="button"
							className={force ? "plab-chip" : "plab-chip plab-milestone-btn"}
							onClick={handleMilestone}
							title={`Jump to ${milestoneLabel}`}
						>
							{!force && <Target size={12} />}
							<span>{milestoneLabel}</span>
						</button>
					</div>

					<div className="plab-scrub-row">
						<span className="plab-scrub-bound">0.00 s</span>
						<input
							type="range"
							className="plab-range"
							aria-label="Simulation time in seconds"
							min={0}
							max={horizon}
							step={force ? 0.01 : 0.05}
							value={roundTo(state.time, 2)}
							onChange={(e) => handleScrub(Number(e.target.value))}
						/>
						<span className="plab-scrub-bound">{fmtNum(horizon, 2)} s</span>
					</div>
				</div>
			</div>

			{!force && <p className="plab-trial-note">{trialNote(state)}</p>}
			{force && parameters}

			{/* Live Physics Telemetry + Notebook Insert */}
			<div className="plab-card">
				<div className="plab-telemetry-grid">
					{telemetry.map((item) => (
						<div key={item.label} className="plab-metric">
							<span className="plab-metric-label">{item.label}</span>
							<span className="plab-metric-val">
								{item.value}
								{item.unit ? <small> {item.unit}</small> : null}
							</span>
						</div>
					))}
				</div>

				<div className="plab-insert-row">
					<button
						type="button"
						className="plab-btn plab-btn-soft"
						onClick={() => handleInsert("result")}
					>
						<FilePlus2 size={13} />
						<span>Insert Result</span>
					</button>
					<button
						type="button"
						className="plab-btn plab-btn-ghost"
						onClick={() => handleInsert("formula")}
					>
						<Sigma size={13} />
						<span>Insert Formula</span>
					</button>
				</div>
			</div>

			{/* Prediction-Before-Reveal Challenge Card */}
			<div className="plab-card plab-challenge" role="group" tabIndex={-1} aria-label="Predictions" data-revealed={record.revealed || undefined}>
				<div className="plab-challenge-head">
					<div className="plab-challenge-meta">
						<Sparkles size={13} className="plab-accent-icon" />
						<span className="plab-section-kicker">
							Predict {challengePos + 1}/{challengesForLab.length}
						</span>
						<span className="plab-xp-badge" data-earned={savedBadge && (!record.revealed || record.correct) || undefined}>
							{record.revealed && !record.correct ? "0 XP" : savedBadge ?
								<><Check size={11}/>{challenge.points} XP saved</> : record.earned ?
								`${challenge.points} pts this try` : `${challenge.points} XP available`}
						</span>
					</div>
					<div className="plab-challenge-nav">
						<button
							type="button"
							className="plab-icon-btn"
							aria-label="Previous challenge"
							onClick={() => handleCycleChallenge(-1)}
						>
							<ChevronLeft size={14} />
						</button>
						<button
							type="button"
							className="plab-icon-btn"
							aria-label="Next challenge"
							onClick={() => handleCycleChallenge(1)}
						>
							<ChevronRight size={14} />
						</button>
					</div>
				</div>

				{force && <p className="plab-force-facts" id={`${uid}-facts`}>
					{state.forces.mass} kg at rest · Push {horizontalForce(state.forces.push)} for 1 s<br />
					Static limit {roundTo(force.staticLimit, 4)} N · Sliding friction {roundTo(force.kinetic, 3)} N
				</p>}
				<p className="plab-challenge-prompt" id={`${uid}-prompt`}>{challenge.prompt}</p>

				<div className="plab-options" role="radiogroup" aria-label={challenge.title} onKeyDown={navigateChoices}
					aria-describedby={force ? `${uid}-facts ${uid}-prompt` : `${uid}-prompt`}>
					{challenge.options.map((opt) => {
						const selected = record.selected === opt.key;
						const isCorrectOpt = record.revealed && opt.key === challenge.correctKey;
						const isWrongPick = record.revealed && selected && opt.key !== challenge.correctKey;
						return (
							<button
								key={opt.key}
								type="button"
								role="radio"
								aria-checked={selected}
								tabIndex={selected || (!record.selected && opt.key === "A") ? 0 : -1}
								disabled={record.revealed}
								className="plab-option"
								data-selected={selected || undefined}
								data-correct={isCorrectOpt || undefined}
								data-wrong={isWrongPick || undefined}
								onClick={() => handleSelectChoice(opt.key)}
							>
								<span className="plab-option-key">{opt.key}</span>
								<span className="plab-option-text">{opt.label}</span>
							</button>
						);
					})}
				</div>

				{!record.revealed ? (
					<div className="plab-challenge-actions">
						<span className="plab-hint-text">
							{record.selected
								? `Prediction ${record.selected} ready — say "reveal" or check.`
								: force ? 'Say “left”, “zero” or “right”.' : 'Choose A, B, or C before revealing.'}
						</span>
						<button
							type="button"
							className="plab-btn plab-btn-primary"
							disabled={!record.selected}
							onClick={handleReveal}
						>
							Check &amp; Reveal
						</button>
					</div>
				) : (
					<div
						className="plab-reveal-box"
						ref={explanation}
						role="status"
						data-outcome={record.correct ? "correct" : "review"}
					>
						<div className="plab-reveal-verdict">
							{record.correct
								? `Correct! ${challenge.options.find(opt => opt.key === challenge.correctKey)?.label}`
								: `Answer: ${challenge.correctKey} (you predicted ${record.selected})`}
						</div>
						<p className="plab-reveal-explain">{challenge.explanation}</p>
						<p className="plab-reveal-evidence">{challenge.liveEvidence(state)}</p>
					</div>
				)}
			</div>

			{!force && parameters}
			<div className="plab-index">
				<button type="button" onClick={()=>jump(".plab-stage-card")}>Back to experiment</button>
			</div>
		</section>
	);
}
