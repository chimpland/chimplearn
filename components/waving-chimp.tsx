"use client";

import { useEffect, useRef } from "react";

// Keep the 32-unit face and warm palette from chimp.land's chimpHead.
const fur = "#fffdf8";
const ink = "#22201e";
const tail = "M19 36 C31 42 36 28 29 28 C25 28 25 33 28 32";
const face = <>
	<circle cx="7" cy="12" r="4.5"/>
	<circle cx="25" cy="12" r="4.5"/>
	<circle cx="16" cy="14" r="9"/>
</>;

export function WavingChimp() {
	const chimp = useRef<SVGSVGElement>(null);
	useEffect(() => {
		// An Electron window can paint while hidden. Greet the learner when
		// they actually return, even if the CSS loop is in its resting pose.
		function greet() {
			if (document.hidden) return;
			for (const animation of chimp.current?.getAnimations?.({ subtree: true }) ?? []) {
				animation.currentTime = 0;
			}
		}
		window.addEventListener("focus", greet);
		document.addEventListener("visibilitychange", greet);
		return () => {
			window.removeEventListener("focus", greet);
			document.removeEventListener("visibilitychange", greet);
		};
	}, []);
	return <svg ref={chimp} className="waving-chimp" aria-hidden="true" focusable="false" viewBox="-12 1 56 41"
		fill={fur} stroke="#494440" strokeWidth=".65" strokeLinejoin="round" strokeLinecap="round">
		<ellipse cx="16" cy="40" rx="11" ry="1.25" stroke="none" fill="currentColor" opacity=".1"/>
		{/* Curled tail, raised arm and open paw */}
		<path d={tail} fill="none" strokeWidth="3"/>
		<path d={tail} fill="none" stroke={fur} strokeWidth="1.7"/>
		<g transform="translate(12 29.5)">
			<g className="chimp-arm">
				<path d="M1 -1.7 C-5 0 -11 -.4 -13.4 -6.4 L-16.6 -5 C-14 3 -6 4.4 1 1.6Z"/>
				<g transform="translate(-15 -5.7)">
					<g className="chimp-paw">
						<path d="M-1.3 1.3 Q-3.5 .5 -3.6 -2.9 L-3.7 -4.4 C-3.8 -5.8 -2.2 -6 -2 -4.6
							L-1.8 -3.7 L-2 -6 C-2.1 -7.5 -.3 -7.5 -.2 -6.1 L0 -4.1 L.4 -5.5
							C.8 -6.8 2.4 -6.4 2.1 -5 L1.6 -2.8 L2.5 -3.5 C3.5 -4.4 4.6 -3.2 3.6 -2
							L1.8 .5 Q.6 1.9 -1.3 1.3Z"/>
					</g>
				</g>
			</g>
		</g>
		{/* Seated body, resting arm and feet */}
		<path d="M11 26 C8.5 30 8 35 10.2 37 Q16 40 21.8 37 C24 35 23.5 30 21 26Z"/>
		<path d="M20 28 Q25 28.5 25.2 33.8 C25.4 36.8 21.4 37 21.3 34.4 Q21.3 32 20 31"/>
		<ellipse cx="10.8" cy="37" rx="3.1" ry="3.8" transform="rotate(-30 10.8 37)"/>
		<ellipse cx="21.2" cy="37" rx="3.1" ry="3.8" transform="rotate(30 21.2 37)"/>
		<g transform="translate(16 27.5)">
			<g className="chimp-head">
				<g transform="translate(-16 -22)">
					<g strokeWidth="1.3">{face}</g>
					<g stroke="none">
						{face}
						<ellipse cx="16" cy="19" rx="6.5" ry="5" fill={ink}/>
						<g transform="translate(16 12.5)">
							<g className="chimp-eyes" fill={ink}>
								<circle cx="-3.5" r="1.4"/>
								<circle cx="3.5" r="1.4"/>
							</g>
						</g>
						<path d="M13 20.5 q3 2.4 6 0" fill="none" stroke={fur} strokeWidth="1.3"/>
					</g>
					{/* Chimplearn's mortarboard and gold tassel */}
					<g transform="translate(14.75 4.05) rotate(-10.59) translate(-16 -10)" stroke={ink} strokeWidth=".75">
						<path d="M8.65 8.9V14.35 Q16 11.7 23.35 14.35 V8.9Z"/>
						<path d="M3.7 8.35 16 3.75 28.3 8.35 16 11.8Z"/>
						<g transform="translate(27.2 8.5) rotate(10.59)">
							<path d="M0 0V3.3" stroke="#ffc357" strokeWidth="1.1"/>
							<path d="M-.66 3.1 Q0 2.2 .66 3.1 L1.24 5.9 Q0 6.5 -1.24 5.9Z" fill="#ffc357" strokeWidth=".5"/>
						</g>
					</g>
				</g>
			</g>
		</g>
	</svg>;
}
