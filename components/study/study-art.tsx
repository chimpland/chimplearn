import { useId, type ReactNode } from "react";
import type { StudyView } from "./navigation";

export type StudyMark = Exclude<StudyView, "home"> | "offline";

// Small ink drawings for the numbered field guide and the pages it opens.
// All text and state live outside the artwork and remain legible at text zoom.
export function Illustration({ kind }: { kind: StudyMark }) {
	const cream = "#fff2cf", sun = "#ffc462", rust = "#ec8352", sea = "#72bbb1", ink = "#49382e";
	const star = <path d="M0-7Q1-1 6 0Q1 1 0 7Q-1 1-6 0Q-1-1 0-7Z" fill={sun}/>;
	let drawing: ReactNode;
	switch (kind) {
		case "map":
			drawing = <>
				<path d="M4 14 16 9l13 5 11-4 4 24-13 5-14-5-14 6Z" fill={cream}/>
				<path d="m4 26 13-7 13 6 11-8 2 12-12 6-15-7-12 6Z" fill={sea} stroke="none"/>
				<path d="m16 10 1 24m12-20 2 24" opacity=".45"/>
				<path d="M9 30c4-12 12 5 20-7" fill="none" strokeDasharray="1 3"/>
				<path d="M30 25s-8-8-8-14a8 8 0 1 1 16 0c0 6-8 14-8 14Z" fill={rust}/>
				<circle cx="30" cy="11" r="3" fill={cream}/>
			</>;
			break;
		case "review":
			drawing = <>
				<rect x="7" y="7" width="25" height="31" rx="3" transform="rotate(-16 20 22)" fill={sea}/>
				<g transform="rotate(11 28 24)">
					<rect x="14" y="8" width="26" height="32" rx="3" fill={cream}/>
					<path d="m19 33h16M19 29h9" opacity=".55"/>
					<path d="m26 11 2 5 6 1-4 4 1 5-5-3-5 3 1-5-4-4 6-1Z" fill={sun}/>
				</g>
			</>;
			break;
		case "teach":
			drawing = <>
				<path d="M9 20a15 15 0 0 1 30 0c11-4 10 14-1 12-5 13-23 13-28 0C-1 34-2 16 9 20Z" fill="#825139"/>
				<path d="M13 27c-4-9 4-14 11-9 6-5 15 0 11 9 8 12-25 17-22 0Z" fill="#ffd099"/>
				<g fill={ink}><circle cx="19" cy="24" r="1.45"/><circle cx="29" cy="24" r="1.45"/></g>
				<path d="M20 31q4 4 8 0M36 9l4 9" fill="none"/>
				<path d="M6 9 23 3l17 6-17 5Z" fill={sea}/><circle cx="40" cy="18" r="2" fill={sun}/>
			</>;
			break;
		case "motion":
			drawing = <>
				<rect x="5" y="6" width="38" height="34" rx="5" fill={cream}/>
				<path d="M12 11v22h25M12 19h25m-25 7h25M21 12v21m8-21v21" fill="none" opacity=".35" strokeWidth="1.2"/>
				<path d="M12 32q4-1 8-9t8-5 8-6" stroke="#296c6c" strokeWidth="2.6" fill="none"/>
				<circle cx="36" cy="12" r="4.2" fill={rust}/>
			</>;
			break;
		case "lab":
			drawing = <>
				<path d="M8 15v24h33V15Q25 2 8 15Z" fill="#ffe2a5"/>
				<path d="M8 16h33M15 17v12m10-12v12M34 17l6 6" fill="none"/>
				<path d="M5 39h39v4H5Z" fill={sun}/>
				<circle cx="15" cy="30" r="4.8" fill={sea}/><circle cx="25" cy="30" r="4.8" fill={sea}/>
				<circle cx="41" cy="24" r="4.8" fill={rust}/>
				<path d="m38 5-2 4m9-1-4 3" stroke="var(--study-accent)"/>
			</>;
			break;
		case "offline":
			drawing = <>
				<path d="M19 28v6l4 4m6-10v6l-4 4" fill="none"/>
				<path d="M19 32Q8 25 8 16C8-2 40-2 40 16q0 9-11 16Z" fill={rust}/>
				<path d="M22 32c-7-11-10-22 2-29 12 7 9 18 2 29Z" fill={cream}/>
				<path d="M19 32h10v3H19Zm1 6h8l-1 6h-6Z" fill={sun}/>
			</>;
			break;
		case "desk":
			drawing = <>
				<path d="M4 36 24 29l20 7-19 7Z" fill={cream}/>
				<path d="M13 35 6 21 23 10M15 35 10 22l14-9" fill="none"/>
				<circle cx="8" cy="21" r="3" fill={rust}/>
				<circle cx="30" cy="21" r="5" fill={sun}/>
				<path d="M21 17q-2-8 4-11t11 5l6 7-23 5Z" fill={sea}/>
				<path d="m30 29-1 3m7-4 2 2m-22 7 8-3m-4 5 9-3" strokeWidth="1.3"/>
			</>;
			break;
		case "quest":
			drawing = <>
				<path d="M4 14q13-1 19 6 10-8 20-7v23q-8-1-19 6-9-6-20-4Z" fill={sea}/>
				<path d="M7 11q10 0 17 7 9-6 16-7v21q-8 0-16 7-8-5-17-5Z" fill={cream}/>
				<path d="M24 18v20M12 20l6 2m-6 3 6 2m11-5 6-3m-6 9 6-3"/>
				<g transform="translate(21 10)">{star}</g>
				<g transform="translate(33 6) scale(.57)">{star}</g>
			</>;
	}
	return <svg className="study-illustration" aria-hidden="true" focusable="false" viewBox="0 0 48 48"
		stroke={ink} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" fill="none">{drawing}</svg>;
}

// The same ridgeline continues through the trail and game pages.
export function Lake({ map = false }: { map?: boolean }) {
	const pine = useId();
	return <svg className="study-lake" viewBox="0 0 400 130" preserveAspectRatio={map ? "none" : "xMaxYMid slice"} aria-hidden="true" focusable="false">
		<defs><path id={pine} d="M0 0v-5h-9l5-8h-4l5-9h-3l6-15 6 15H3l5 9H4l5 8H1v5Z"/></defs>
		<g strokeLinecap="round" strokeLinejoin="round">
			<g className="lake-day" fill="#ffbc55">
				<circle cx="260" cy="41" r="18"/>
				<path d="m260 15v-6m16 12 4-5m-38 5-5-6m-2 24-8-1m56-1 7-2" fill="none" stroke="#ea9b40" strokeWidth="2.2"/>
				<path d="M302 26q4-1 6 3 2-5 7-5m-22-7q3-1 5 2 1-3 4-3" fill="none" stroke="#62746b" strokeWidth="1.7"/>
			</g>
			<g className="lake-night" fill="#ffe3a5">
				<path d="M258 17a19 19 0 1 0 19 28 21 21 0 0 1-19-28Z"/>
				<path d="M156 19l27 9 26-15 9 24m85-13 13-9 17 9 28-10" stroke="#ffefd1" strokeDasharray="2 4" fill="none" opacity=".6"/>
				{[[156,19],[183,28],[209,13],[218,37],[303,24],[316,15],[333,24],[361,14],[222,21],[375,27],[237,12],[287,28]].map(([x,y])=>
					<circle key={x} cx={x} cy={y} r="1.7"/>)}
			</g>
			<path d="M0 44q25-39 51-6 13-5 23 6m122 4q6-13 17-9 12-20 24 0 9-3 14 9m65-7q7-9 16-8 16-25 33 0 14-5 20 8" fill="#fffbdf" opacity=".54"/>
			<path d="M0 70 55 32l23 19 40-12 35 36 38-23 22 10 36-15 31 17 25-13 26 9 38-17 31 17v49H0Z" fill="var(--lake-ridge)"/>
			<path d="M0 60q48-23 96 4t85 11q46-21 105 3l44-16 70 9v34H0Z" fill="var(--lake-far)"/>
			<path d="M0 87h400v43H0Z" fill="var(--lake-water)"/>
			<path d="M209 92h68m-29 6h15m-21 9h28m-49 6h36m18-11h25m-14 15h33m-125-16h28m-63-7h31m-36 17h36" fill="none" stroke="#ffedb6" opacity=".78" strokeWidth="2.3"/>
			<g fill="var(--lake-wood)">
				<path d="M0 57Q62 66 95 84l109 12H0Zm400 0q-32 1-75 16l-57 16h132Z"/>
				{[6,15,23,32,42,63,72,82,116,123,143,291,300,307,316,364,375,386,394].map((x,i)=>
					<use key={x} href={"#"+pine} transform={`translate(${x} ${x<200 ? 64+x*.2 : 85-(x-290)*.2}) scale(${.28+i%4*.12})`}/>)}
			</g>
			{!map && <g stroke="#44382e" strokeWidth="1.4">
				<path d="M325 71V51h31v20Z" fill="#f9d19a"/>
				<path d="M323 52a17 17 0 1 1 35 0Z" fill="#80bdb0"/>
				<path d="M338 35q-8 6-7 15m17 0q0-9-6-15" fill="none"/>
				<path d="m340 39 15-13 5 6-18 10Z" fill="#f4b84d"/>
				<path d="M322 51h37v4h-37Zm14 20V60h8v11Z" fill="#c56543"/>
				<path d="M329 59h4v6h-4Zm19 0h4v6h-4Z" fill="#fff4a0"/>
			</g>}
			<g fill="var(--lake-near)">
				<path d="M0 89q69 1 124 15t111 26H0Zm400 6q-47 0-72 16t-53 19h125Z"/>
				{[2,18,31,40,61,77,90,104,114,124,147,166,180,202,314,335,348,358,366,380,393,399].map((x,i)=>
					<use key={x} href={"#"+pine} transform={`translate(${x} ${x<230 ? 94+x*.17 : 121-(x-314)*.27}) scale(${.36+i%5*.24})`}/>)}
			</g>
			{map && <path d="M50 100C98 100 94 79 150 79S193 58 250 58 304 38 350 38"
				fill="none" stroke="#fff9d3" strokeWidth="3.2" strokeDasharray="4 6"/>}
		</g>
	</svg>;
}

export function FieldNote({ kind, title, children }: { kind: StudyMark; title: string; children: ReactNode }) {
	return <div className="study-field-note">
		<Illustration kind={kind}/>
		<div><h3>{title}</h3><p>{children}</p></div>
	</div>;
}
