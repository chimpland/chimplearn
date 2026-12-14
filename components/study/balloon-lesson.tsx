import type { ReviewCard } from "./review-engine";

// These sketches explain the three hand-written balloon cards. Match the
// selected text so a different option order can't attach the wrong advice.
type BalloonLesson = {
	title: string;
	cue: string;
	feedback: Readonly<Record<string, string>>;
	sketch: () => React.ReactNode;
};

const lessons: Record<string, BalloonLesson> = {
	"local:sky:rise": {
		title: "Steady climb",
		cue: "A steady rate tells you how much changes in one second.",
		feedback: {
			"3.75 m": "Dividing 15 s by 4 m/s leaves s²/m. Multiply the speed by the time so the seconds cancel.",
			"19 m": "The 4 measures speed and the 15 measures time. Adding them mixes units. Count 15 equal steps of 4 m.",
			"225 m": "Squaring 15 seconds gives seconds squared. Each second adds another 4 metres of height.",
		},
		sketch: () => (
			<svg viewBox="0 0 268 88" role="img" aria-label="Speed stays at 4 metres per second. Each of three 5-second intervals adds 20 metres, for 60 metres of climb.">
				<path d="M50 19H248V61H50Z" fill="var(--flight-fill)"/>
				<path d="M50 9V61H257" stroke="currentColor" fill="none"/>
				<path d="M50 19H248" stroke="var(--flight-ink)" strokeWidth="3"/>
				<path d="M116 21V61M182 21V61M248 21V61" stroke="var(--flight-ink)" strokeDasharray="3 3"/>
				<text x="44" y="23" textAnchor="end">4 m/s</text>
				{[0,1,2].map(i => <text key={i} x={83+i*66} y="45" textAnchor="middle">20 m</text>)}
				{[0,5,10,15].map((t,i) => <text key={t} x={50+i*66} y="78" textAnchor="middle">{t} s</text>)}
			</svg>
		),
	},
	"local:sky:wind": {
		title: "Catch the wind",
		cue: "Sketch two arrows. One points up and the other east.",
		feedback: {
			"7 m/s": "Adding the speeds would work for motion in the same direction. East and up meet at a right angle.",
			"1 m/s": "Subtracting the speeds would work for opposite directions. East and up are perpendicular.",
			"12 m/s": "Multiplying two speeds gives m²/s². Look for the length of the diagonal in m/s.",
		},
		sketch: () => (
			<svg viewBox="0 0 268 118" role="img" aria-label="A right triangle with a horizontal leg of 3 metres per second east, a vertical leg of 4 metres per second up and a diagonal speed of 5 metres per second.">
				<path d="M87 94H150V10Z" fill="var(--flight-fill)" stroke="currentColor" strokeWidth="1.8"/>
				<path d="M141 94V85H150" stroke="currentColor" fill="none"/>
				<path d="M87 94L150 10" stroke="var(--flight-ink)" strokeWidth="3"/>
				<path d="M150 10l-3 12-8-6Z" fill="var(--flight-ink)"/>
				<text x="118" y="111" textAnchor="middle">3 m/s east</text>
				<text x="158" y="57">4 m/s up</text>
				<text x="103" y="48" textAnchor="end">5 m/s</text>
			</svg>
		),
	},
	"local:sky:gust": {
		title: "Sudden gust",
		cue: "Compare each velocity component before and after the gust.",
		feedback: {
			"Up": "Rising steadily takes upward velocity. Upward acceleration would mean the climb rate increases.",
			"East and up": "East and up describes the motion. For acceleration, compare the change along each axis.",
			"Down": "A downward acceleration would reduce the climb rate. Here it stays at 4 m/s.",
		},
		sketch: () => (
			<svg viewBox="0 0 268 109" role="img" aria-label="Over 2 seconds, eastward velocity rises from 3 to 9 metres per second. Upward velocity stays at 4 metres per second. Only the eastward component changes.">
				<text x="10" y="19">Velocity</text>
				<text x="123" y="19" textAnchor="middle">Start</text>
				<text x="217" y="19" textAnchor="middle">After 2 s</text>
				<path d="M10 28H258M10 66H258" stroke="currentColor" opacity=".2"/>
				<text x="10" y="49">East</text>
				<text x="10" y="87">Up</text>
				{[3,9,4,4].map((n,i) => <g key={i} transform={"translate("+(90+94*(i%2))+" "+(49+38*Math.floor(i/2))+")"}>
					<text>{n} m/s</text>
					<rect y="5" width={8*n} height="5" rx="2" fill={i<2 ? "var(--flight-ink)" : "currentColor"}/>
				</g>)}
			</svg>
		),
	},
};

export function balloonLesson(card?: ReviewCard) {
	if (!card || card.modelGenerated || card.attemptedAt !== 0 || !Object.hasOwn(lessons,card.id)) return;
	return lessons[card.id];
}

export function BalloonWork({ lesson, picked }: { lesson: BalloonLesson; picked?: string }) {
	const cue = picked ? lesson.feedback[picked] : undefined;
	return <div className="study-flight-work">
		{cue && <p>{cue}</p>}
		<lesson.sketch/>
	</div>;
}
