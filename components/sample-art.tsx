export function BananaCart() {
	return <g stroke="#44342b" strokeWidth="3">
		<path d="M145 100C126 92 128 82 100 80Q92 80 95 89L106 109" fill="#de7647"/>
		<path d="M177 101C153 96 141 75 144 59L149 43 158 46 157 55Q178 103 246 45L255 49C252 88 212 110 177 101Z" fill="#ffd562"/>
		<path d="M162 72Q184 112 239 64" stroke="#d69028" strokeWidth="3"/>
		<path d="M146 42 150 34 161 38 158 46ZM246 46l5-6 7 4-3 6Z" fill="#8c5d36"/>
		<path d="M200 79h.1m16-5h.1" strokeWidth="5"/>
		<path d="M207 83q5 3 8-2"/>
		<path d="M123 74Q101 55 106 38C69 37 65 72 90 71Q87 98 123 74Z" fill="#875033"/>
		<circle cx="86" cy="60" r="12" fill="#f3bb80"/>
		<path d="M99 40C122 34 129 47 128 58C142 64 134 75 122 79C117 89 105 91 96 81" fill="#895137"/>
		<path d="M99 61Q99 45 113 52Q124 42 125 60C151 74 106 90 101 73Z" fill="#ffcf93"/>
		<path d="M109 60h.1m13-3h.1" strokeWidth="4.2"/>
		<ellipse cx="120" cy="69" rx="3.5" ry="4" fill="#44342b"/>
		<path d="M93 79Q68 102 121 110L113 83" fill="#78c5ba"/>
		<path d="M79 41 104 25 131 32 105 46Z" fill="#489488"/>
		<path d="M83 40 79 55m0-4-4 5 5 2Z" fill="#ffd562"/>
		<path d="M79 105 259 102 251 124 97 125Z" fill="#ec8754"/>
		<path d="m101 113 62-1m72 0h10" stroke="#ffbd7b"/>
		{[121,224].map(x => <g key={x}><circle cx={x} cy="129" r="12" fill="#534b42"/><circle cx={x} cy="129" r="5" fill="#ffe4ac"/></g>)}
	</g>;
}
