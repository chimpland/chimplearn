import { useId } from "react";

// One continuous landscape behind the animated chimp. The same cut paper
// shapes take their light from the selected theme, independent of the clock.
export function LessonSkyline() {
	const pine = useId();
	const star = useId();
	const fade = useId();
	const mist = useId();
	return <svg className="cl-skyline" viewBox="0 0 720 214" aria-hidden="true" focusable="false"
		strokeLinecap="round" strokeLinejoin="round" fill="none">
		<defs>
			<path id={pine} d="M0 0 -1 -8 -9 -7 -4 -14 -8 -13 -3 -21 -6 -20 0 -35 6 -20 3 -21 8 -13 4 -14 9 -7 1 -8 1 0Z" />
			<path id={star} d="M0-6 Q.6-.7 4.6 0 .6.6 0 6 -.7.7-4.6 0-.6-.7 0-6Z" />
			<linearGradient id={fade}>
				<stop stopColor="white" stopOpacity="0"/>
				<stop offset=".11" stopColor="white"/>
				<stop offset=".89" stopColor="white"/>
				<stop offset="1" stopColor="white" stopOpacity="0"/>
			</linearGradient>
			<mask id={mist}><rect width="720" height="214" fill={`url(#${fade})`}/></mask>
		</defs>

		<g className="cl-morning">
			<circle cx="147" cy="79" r="30" fill="#ffc15f"/>
			<g stroke="#ec9b3b" strokeWidth="1.6">
				<path d="m103 73-11-2m18-14-6-4m20-10-6-12m23 7-1-7m21 10 4-10m12 19 10-9m-1 26 8-2"/>
			</g>
			<g stroke="var(--ridge)" strokeWidth="1.65">
				<path d="M194 57q6-2 10 3 1-6 8-8m-2 20q4-1 7 2 2-5 7-5m-8-25q4 0 6 3 2-5 7-6"/>
			</g>
		</g>
		<g className="cl-evening" fill="#ffdb87">
			<path d="M153 39a31 31 0 1 0 28 44 34 34 0 0 1-28-44Z"/>
			<path d="m58 76 24-35 15 12 22-31m455 12 26-13 17 26 42-5" fill="none" stroke="#a6cfe6" opacity=".48" strokeDasharray="2 4"/>
			{[[58,76],[82,41],[97,53],[119,22],[574,34],[600,21],[617,47],[659,42],[192,49],[473,21],[631,68],[225,79],[495,98],[173,23]].map(([x,y]) =>
				<circle key={x} cx={x} cy={y} r="1.7"/>)}
		</g>
		<g fill="var(--gold)">
			<use href={"#" + star} x="236" y="25"/>
			<use href={"#" + star} x="279" y="93"/>
			<use href={"#" + star} x="492" y="24"/>
			<use href={"#" + star} x="425" y="126"/>
			<use href={"#" + star} x="647" y="77"/>
		</g>

		<g mask={`url(#${mist})`}>
			<g fill="var(--haze)">
				<path d="M37 87q5-8 16-7 7-22 32-13 8 3 11 11 24 0 26 9Z"/>
				<path d="M182 107q5-10 20-9 9-19 24-4 12-6 17 4 10-2 15 9Z"/>
				<path d="M624 102q12-12 24-8 5-21 27-14 7 3 12 11 16-5 21 11Z"/>
			</g>
			{/* Snow line and folds of the pass */}
			<path fill="var(--peaks)" d="M0 140 62 99 99 122 139 96 155 103 185 80 204 101 213 98 257 127 268 122 315 156H0Zm398 22 79-40 15 5 49-31 16 15 11-6 41 25 61-20 55 21v30Z"/>
			<path fill="var(--snow)" d="m151 115 34-35 19 21-14-5-2 10-10-11-6 10-5-2Zm365-3 25-16 16 15-11-5-4 6-4-8Z"/>
			<path fill="var(--ridge)" d="m185 80 19 21 9-3 44 29 11-5 39 32-82-11-31-37-6 0Zm356 16 16 15 11-6 39 25-29 7Z" opacity=".46"/>
			<path fill="var(--ridge)" d="M0 123q48-3 103 1 47-1 89 11 85-11 146 21 86 0 122-20 35-17 79-10 107-8 187-9v40l-322 29-359-21Z"/>
			{/* Lake with little broken reflections */}
			<path fill="var(--lake)" d="M94 149q63-6 147 1l77 6 86-1q96-15 224-6l-78 38H165Z"/>
			<path stroke="var(--snow)" strokeWidth="1.6" opacity=".8" d="M175 155h40m9 0h9m-30 5h29m6-3h42m-23 8h33m168-10h25m8 0h39m-65 6h40m-69 2h20m-207 5h6"/>
			{/* Small observatory with a slit dome, a telescope and a warm light */}
			<g transform="translate(580 114)" stroke="var(--ink)" strokeWidth="1.7">
				<path d="M-19 28V1h38v27" fill="var(--snow)"/>
				<path d="M-21 0a21 21 0 0 1 42 0Z" fill="var(--roof)"/>
				<path d="M-8-19q10 6 9 18h7q0-16-12-20" fill="var(--ink)"/>
				<path d="M-2-15 -25-30l-3 6L-5-10Z" fill="var(--snow)"/>
				<path d="m-29-23 5-9M-22 1h44" strokeWidth="3.8"/>
				<path d="M-13 8h5v6h-5zm20 0h5v6H7z" fill="#ffce6b"/>
				<path d="M-2 22v-8a3 3 0 0 1 6 0v8" fill="var(--ink)"/>
			</g>
			<path fill="var(--hill)" d="M0 147q72-54 172-10l90 38q86-18 165-1 63-8 114-33 67-29 179-4v33q-51 11-168 7l-197 19-278-19Z"/>
			<g fill="var(--hill)">
				{[[105,132,1.15],[122,135,.66],[146,138,.87],[509,157,.9],[529,150,1.2],[616,136,1.2],[633,136,1.53],[667,128,1.88]].map(([x,y,k]) =>
					<use key={x} href={"#" + pine} transform={`translate(${x} ${y}) scale(${k})`}/>)}
			</g>
			{/* Front bank and ink sprigs */}
			<path d="M0 168q56-50 170-9 61 14 151 8l56-4q63 0 96 11l98-14q86-38 149 6l-65 13q-66 5-138 0-83 18-170 19-73-2-144-14-120 5-203-16Z" fill="var(--bank)"/>
			<g fill="var(--ink)">
				{[[39,156,2.23],[62,162,2.9],[89,162,1.67],[152,171,1.35],[169,171,1.96],[187,171,.99],[547,171,.9],[561,170,1.33],[641,169,1.8],[667,162,2.34],[692,166,1.7]].map(([x,y,k]) =>
					<use key={x} href={"#" + pine} transform={`translate(${x} ${y}) scale(${k})`}/>)}
			</g>
			<path stroke="var(--ink)" strokeWidth="1.8" d="m213 172-3-5 6 4 1-8 2 7 4-4m66 15-3-5 5 3 2-6 2 5m150 3 3-6 1 5 6-4m64-7 2-7 2 5 5-6m-207 29q29 3 66-1m-18 5 25-2" />
			<path stroke="var(--gold)" strokeWidth="3.8" strokeDasharray=".1 10" d="m232 178 17-2m155 7 21-1m148-13 23-6m-495 3 27-2"/>
		</g>
	</svg>;
}
