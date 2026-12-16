import { useState } from "react";
import type { formatVoiceWork } from "@/src/core";
type Curve = NonNullable<ReturnType<typeof formatVoiceWork>["curves"]>[number];

const show = (n: number) => Number(n.toPrecision(5));

export function FunctionPlot({ curves }: { curves: Curve[] }) {
	const [selected, select] = useState("");
	const [index, trace] = useState(100);
	const curve = curves.find(c => c.name === selected) ?? curves[0]!;
	const { name, argument, values, unit } = curve;
	const finite = values.filter(n => n !== null);
	const low = Math.min(0, ...finite);
	const high = Math.max(0, ...finite);
	const span = high - low || 1;
	const y = (n: number) => 108 - (n - low) / span * 100;
	const value = values[index];
	const label = (c: Curve) => c.name + "(" + c.argument + ")";
	return <figure className="cl-plot">
		<figcaption>
			{curves.length > 1 ? <select aria-label="Function to trace" value={name} onChange={e => select(e.target.value)}>
				{curves.map(c => <option key={c.name} value={c.name}>{label(c)}</option>)}
			</select> : <strong>{label(curve)}</strong>}
			<output>{argument} = {(index - 100) / 10} · {name} = {value == null ? "—" : show(value)} {unit}</output>
		</figcaption>
		{finite.length < 2 || !Number.isFinite(span) ? <small>Cannot plot here. Check variables, domain and units.</small> : <>
			<svg viewBox="0 0 320 128" role="img" aria-label={label(curve) + " from −10 to 10"}
				onPointerMove={e => {
					const p = e.currentTarget.getScreenCTM()?.inverse();
					if (p) trace(Math.max(0, Math.min(200, Math.round((new DOMPoint(e.clientX, e.clientY).matrixTransform(p).x - 10) / 1.5))));
				}}>
				<path d={`M10 ${y(0)}H310 M160 8V108`} stroke="currentColor" opacity=".28"/>
				<path stroke="currentColor" strokeWidth="1.8" fill="none" d={values.map((n,i) => {
					if (n === null) return "";
					const prev = values[i-1];
					return (prev == null || Math.abs(n-prev) > .55 * span ? "M" : "L") + (10 + i*1.5) + " " + y(n);
				}).join(" ")}/>
				{value != null && <circle cx={10 + index*1.5} cy={y(value)} r="3.5" fill="currentColor"/>}
				<g fontSize="10" fill="currentColor"><text x="8" y="122">−10</text><text x="300" y="122">10</text></g>
			</svg>
			<input aria-label={"Trace " + label(curve)} type="range" min={0} max={200} value={index}
				aria-valuetext={String((index-100)/10)} onChange={e => trace(+e.target.value)} onKeyDown={e=>e.stopPropagation()}/>
		</>}
	</figure>;
}
