/** Pip keeps the app icon's round ears, dark muzzle and gold tassel. */
export function Pip({ turn, waiting }: { turn: number; waiting: boolean }) {
	const happy = turn === 3;
	const tilt = waiting ? -9 : [0, -7, 5, 0][turn];
	return <svg className="teach-pip" viewBox="0 0 128 158" aria-hidden="true" fill="none"
		strokeLinecap="round" strokeLinejoin="round">
		<circle cx="60" cy="90" r="56" fill="#ffda80"/>
		<path d="M-6 147Q-9 110 10 90Q27 102 27 145M101 153Q93 110 121 99Q133 138 101 153" fill="#4fb897"/>
		<path d="M14 143 7 106m8 21 6-11m88 25 9-30m-4 14 8-4" stroke="#166155" strokeWidth="2.4"/>
		<path d="M20 155Q15 107 60 100Q106 103 103 155" fill="#172927"/>
		<g transform={`rotate(${tilt} 60 80)`}>
			<g fill="#172927">
				<circle cx="24" cy="76" r="16"/><circle cx="99" cy="76" r="16"/>
				<ellipse cx="62" cy="74" rx="41" ry="40"/>
			</g>
			<g fill="#f1a077"><circle cx="24" cy="77" r="10"/><circle cx="99" cy="77" r="10"/></g>
			<path fill="#ffebc2" d="M31 78C26 56 46 47 63 59C79 45 103 59 95 81C93 100 84 110 63 110S33 100 31 78"/>
			<path d="M36 84h6m45 0h5" stroke="#f19a72" strokeWidth="5"/>
			<ellipse cx="64" cy="96" rx="21" ry="15" fill="#172927"/>
			{happy ? <>
				<path d="M47 75q4-8 9 0m16 0q4-8 9 0" stroke="#172927" strokeWidth="4"/>
				<path d="M53 94q11 4 22 0q-10 21-22 0" fill="#fffbec"/>
			</> : <>
				<g fill="#172927">
					<ellipse cx="52" cy={waiting ? 78 : 74} rx="4.3" ry="5"/>
					<ellipse cx="79" cy={waiting ? 78 : 74} rx="4.3" ry="5"/>
				</g>
				<path d="M44 65q3-4 8-4m22 3q5-2 8 1" stroke="#172927" strokeWidth="2.6"/>
				{turn === 1 && !waiting ? <ellipse cx="67" cy="99" rx="3.4" ry="4" fill="#fff4d9"/> :
					<path d={waiting ? "M61 100q4-2 9 0" : "M55 98q9 8 18-1"} stroke="#fff4d9" strokeWidth="3"/>}
			</>}
			<g transform="rotate(-12 58 39)" stroke="#172927" strokeWidth="3">
				<path d="M29 37v16q30-10 58 0V37" fill="#fffbec"/>
				<path d="M10 32 58 14l48 17-48 13Z" fill="#fffbec"/>
				<path d="M96 35v13" stroke="#ffbc43"/>
				<path d="M92 56q3-20 8 0Z" fill="#ffbc43" stroke="#ffbc43"/>
			</g>
		</g>
		<g fill="#fffbec">
			<path d="M25 116q20-4 38 6 17-10 39-6l-1 41H25Z"/>
			<path d="M110 7q1 10 10 11-9 1-10 11-2-10-10-11 8-1 10-11M9 39q1 7 7 8-6 2-7 8-2-7-7-8 6-1 7-8"/>
		</g>
		<path d="M20 119q22-2 43 6 21-8 43-6l-4 38H24Z" fill="#e9694c" stroke="#172927" strokeWidth="2.6"/>
		<path d="M63 126v30" stroke="#a94232" strokeWidth="3"/>
		<path d="m84 126 3 6 7 1-5 4 1 7-6-3-6 3 1-7-5-4 7-1z" fill="#ffdf80"/>
		<path d="M16 134q6-10 15-3l-1 14q-13 4-14-11m95 0q-6-10-15-3l1 14q13 4 14-11" stroke="#172927" strokeWidth="3" fill="#ffebc2"/>
		<path d="M23 135h7m-7 5h7m66-5h7m-7 5h7" stroke="#172927" strokeWidth="2"/>
	</svg>;
}
