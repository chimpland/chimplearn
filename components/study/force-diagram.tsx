import { FORCE_HORIZON, horizontalForce, solveForceState, type ForceParams, type ForceState } from "./forces";

// All four arrows share one scale for the entire trial. Draw the tip inside
// the measured length, including when a force is shorter than a normal tip.
function Arrow({ name, length, rotation, color }: {
	name: string; length: number; rotation: number; color: string;
}) {
	if (!length) return null;
	const head = Math.min(9, length);
	return (
		<g data-force={name} transform={`translate(168 100) rotate(${rotation}) translate(17 0)`} fill={color}>
			<path d={`M0 0 H${length - head}`} stroke={color} strokeWidth="3.5" />
			<path d={`M${length} 0 l-${head} -5.5 v11 Z`} />
		</g>
	);
}

function Crate({ x, y, size }: { x: number; y: number; size: number }) {
	return (
		<g transform={`translate(${x} ${y}) scale(${size / 32})`}>
			<rect x="-16" y="-16" width="32" height="32" rx="3" className="plab-mass-block" />
			<path d="M-12 -12H12V12H-12ZM-12 -12L12 12M-12 12L12 -12" fill="none" stroke="var(--plab-accent)" strokeWidth="2.5" />
		</g>
	);
}

export function ForceDiagram({ params, reading: s, vectors }: {
	params: ForceParams; reading: ForceState; vectors: boolean;
}) {
	const left = params.push < 0;
	const scale = 58 / Math.max(s.normal, Math.abs(params.push));
	const end = solveForceState(params, FORCE_HORIZON).position;
	const span = Math.max(1, Math.ceil(Math.abs(end)));
	const x = (left ? 314 : 22) + s.position * 292 / span;
	const phase = s.ready ? "Before push" : s.pushing ? (s.sliding ? "Pushing" : "At rest")
		: !s.sliding ? (s.stopTime === null ? "At rest" : "Stopped") : s.kinetic ? "Slowing" : "Coasting";
	const vertical = `${Number(s.normal.toFixed(2))} N`;
	return (
		<>
			<svg className="plab-svg plab-forces" viewBox="0 0 336 254" role="img"
				aria-label={`Free-body diagram. Normal force ${vertical} up, weight ${vertical} down. Push ${horizontalForce(s.applied)}, friction ${horizontalForce(s.frictionX)}. Position ${s.position.toFixed(2)} m. Right is positive.`}>
				<rect x="1" y="1" width="334" height="198" rx="9" className="plab-stage-bg" />
				<Crate x={168} y={100} size={32} />
				{vectors && <>
					<Arrow name="normal" length={s.normal * scale} rotation={-90} color="var(--foreground)" />
					<Arrow name="weight" length={-s.weight * scale} rotation={90} color="var(--foreground)" />
					<Arrow name="push" length={Math.abs(s.applied) * scale} rotation={left ? 180 : 0} color="var(--plab-vx)" />
					<Arrow name="friction" length={Math.abs(s.frictionX) * scale} rotation={left ? 0 : 180} color="var(--plab-accel)" />
				</>}
				<g textAnchor="middle" fill="var(--foreground)">
					<text x="168" y="17">Normal {vertical}</text>
					<text x="168" y="192">Weight {vertical}</text>
					{[
						{ name: "Push", value: s.applied, x: left ? 70 : 266, color: "var(--plab-vx)" },
						{ name: "Friction", value: s.frictionX, x: left ? 266 : 70, color: "var(--plab-accel)" },
					].map(item => (
						<g key={item.name} fill={item.color}>
							<text x={item.x} y="66">{item.name}</text>
							<text x={item.x} y="85">{Math.abs(item.value).toFixed(2)} N</text>
						</g>
					))}
					{/* Motion has its own distance scale, separate from the force vectors. */}
					<path d="M11 226H325" className="plab-track-rail" />
					{Array.from({ length: 11 }, (_, i) => (
						<path key={i} d={`M${22 + 29.2 * i} 226v${i % 5 ? 3 : 6}`} className="plab-axis-zero" />
					))}
					<Crate x={x} y={215} size={20} />
					<text x="12" y="249" textAnchor="start">{left ? -span : 0} m</text>
					<text x="324" y="249" textAnchor="end">{left ? 0 : span} m</text>
				</g>
			</svg>
			<div className="plab-force-summary">
				<span>{phase}</span>
				<strong>Net force · {horizontalForce(s.net)}</strong>
			</div>
		</>
	);
}
