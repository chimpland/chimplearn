import type { Dimension, VarSymbol } from "./types.ts";
import {
	DIM_ACCEL, DIM_AREA, DIM_CHARGE, DIM_CURRENT, DIM_DENSITY, DIM_ENERGY, DIM_FORCE,
	DIM_FREQUENCY, DIM_LENGTH, DIM_MASS, DIM_MOMENTUM, DIM_POWER, DIM_PRESSURE,
	DIM_RESISTANCE, DIM_SPRING, DIM_TEMP, DIM_TIME, DIM_VELOCITY, DIM_VOLTAGE, DIM_VOLUME,
} from "./units.ts";

export const ONES_WORDS: Readonly<Record<string, number>> = {
	zero: 0, oh: 0,
	one: 1, two: 2, three: 3, four: 4, five: 5,
	six: 6, seven: 7, eight: 8, nine: 9,
	ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
	fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};

export const TENS_WORDS: Readonly<Record<string, number>> = {
	twenty: 20, thirty: 30, forty: 40, fifty: 50,
	sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

export const SCALE_WORDS: Readonly<Record<string, number>> = {
	hundred: 100,
	thousand: 1000,
	million: 1_000_000,
	billion: 1_000_000_000,
};

export const ORDINAL_VALUES: Readonly<Record<string, number>> = {
	second: 2,
	third: 3,
	fourth: 4,
	fifth: 5,
	sixth: 6,
	seventh: 7,
	eighth: 8,
	ninth: 9,
	tenth: 10,
};

export const FRACTION_DENOM_WORDS: Readonly<Record<string, number>> = {
	half: 2, halves: 2,
	third: 3, thirds: 3,
	quarter: 4, quarters: 4, fourth: 4, fourths: 4,
	fifth: 5, fifths: 5,
	sixth: 6, sixths: 6,
	seventh: 7, sevenths: 7,
	eighth: 8, eighths: 8,
	ninth: 9, ninths: 9,
	tenth: 10, tenths: 10,
};

/** Spoken or unicode Greek letters -> canonical VarSymbol. */
export const GREEK_LOWER: Readonly<Record<string, VarSymbol>> = {
	alpha: { id: "alpha", latex: "\\alpha" },
	beta: { id: "beta", latex: "\\beta" },
	gamma: { id: "gamma", latex: "\\gamma" },
	delta: { id: "delta", latex: "\\delta" },
	epsilon: { id: "epsilon", latex: "\\epsilon" },
	zeta: { id: "zeta", latex: "\\zeta" },
	eta: { id: "eta", latex: "\\eta" },
	theta: { id: "theta", latex: "\\theta" },
	iota: { id: "iota", latex: "\\iota" },
	kappa: { id: "kappa", latex: "\\kappa" },
	lambda: { id: "lambda", latex: "\\lambda" },
	mu: { id: "mu", latex: "\\mu" },
	nu: { id: "nu", latex: "\\nu" },
	xi: { id: "xi", latex: "\\xi" },
	pi: { id: "pi", latex: "\\pi" },
	rho: { id: "rho", latex: "\\rho" },
	sigma: { id: "sigma", latex: "\\sigma" },
	tau: { id: "tau", latex: "\\tau" },
	phi: { id: "phi", latex: "\\phi" },
	chi: { id: "chi", latex: "\\chi" },
	psi: { id: "psi", latex: "\\psi" },
	omega: { id: "omega", latex: "\\omega" },
};

export const GREEK_UPPER: Readonly<Record<string, VarSymbol>> = {
	gamma: { id: "Gamma", latex: "\\Gamma" },
	delta: { id: "Delta", latex: "\\Delta" },
	theta: { id: "Theta", latex: "\\Theta" },
	lambda: { id: "Lambda", latex: "\\Lambda" },
	pi: { id: "Pi", latex: "\\Pi" },
	sigma: { id: "Sigma", latex: "\\Sigma" },
	phi: { id: "Phi", latex: "\\Phi" },
	psi: { id: "Psi", latex: "\\Psi" },
	omega: { id: "Omega", latex: "\\Omega" },
};

export const UNICODE_GREEK: Readonly<Record<string, VarSymbol>> = {
	"α": GREEK_LOWER.alpha!,
	"β": GREEK_LOWER.beta!,
	"γ": GREEK_LOWER.gamma!,
	"δ": GREEK_LOWER.delta!,
	"ε": GREEK_LOWER.epsilon!,
	"ζ": GREEK_LOWER.zeta!,
	"η": GREEK_LOWER.eta!,
	"θ": GREEK_LOWER.theta!,
	"ι": GREEK_LOWER.iota!,
	"κ": GREEK_LOWER.kappa!,
	"λ": GREEK_LOWER.lambda!,
	"μ": GREEK_LOWER.mu!,
	"ν": GREEK_LOWER.nu!,
	"ξ": GREEK_LOWER.xi!,
	"π": GREEK_LOWER.pi!,
	"ρ": GREEK_LOWER.rho!,
	"σ": GREEK_LOWER.sigma!,
	"τ": GREEK_LOWER.tau!,
	"φ": GREEK_LOWER.phi!,
	"χ": GREEK_LOWER.chi!,
	"ψ": GREEK_LOWER.psi!,
	"ω": GREEK_LOWER.omega!,
	"Γ": GREEK_UPPER.gamma!,
	"Δ": GREEK_UPPER.delta!,
	"Θ": GREEK_UPPER.theta!,
	"Λ": GREEK_UPPER.lambda!,
	"Π": GREEK_UPPER.pi!,
	"Σ": GREEK_UPPER.sigma!,
	"Φ": GREEK_UPPER.phi!,
	"Ψ": GREEK_UPPER.psi!,
	"Ω": GREEK_UPPER.omega!,
};

export interface PhysicsPhraseEntry {
	readonly words: readonly string[];
	readonly symbol: VarSymbol;
}

/**
 * Multi-word and single-word spoken physics quantity names -> canonical VarSymbol.
 * Sorted longest-phrase-first at module initialization for greedy matching.
 */
const RAW_PHYSICS_PHRASES: readonly [string, VarSymbol][] = [
	// Kinematics
	["gravitational potential energy", { id: "U_g", latex: "U_g" }],
	["gravitational acceleration", { id: "g", latex: "g" }],
	["acceleration due to gravity", { id: "g", latex: "g" }],
	["centripetal acceleration", { id: "a_c", latex: "a_c" }],
	["angular acceleration", { id: "alpha", latex: "\\alpha" }],
	["angular velocity", { id: "omega", latex: "\\omega" }],
	["initial velocity", { id: "v_i", latex: "v_i" }],
	["starting velocity", { id: "v_i", latex: "v_i" }],
	["initial speed", { id: "v_i", latex: "v_i" }],
	["final velocity", { id: "v_f", latex: "v_f" }],
	["ending velocity", { id: "v_f", latex: "v_f" }],
	["final speed", { id: "v_f", latex: "v_f" }],
	["average velocity", { id: "v_avg", latex: "v_{\\text{avg}}" }],
	["average speed", { id: "v_avg", latex: "v_{\\text{avg}}" }],
	["change in velocity", { id: "Delta_v", latex: "\\Delta v" }],
	["change in position", { id: "Delta_x", latex: "\\Delta x" }],
	["change in time", { id: "Delta_t", latex: "\\Delta t" }],
	["change in temperature", { id: "Delta_T", latex: "\\Delta T" }],
	["change in momentum", { id: "Delta_p", latex: "\\Delta p" }],
	["change in energy", { id: "Delta_E", latex: "\\Delta E" }],
	["initial position", { id: "x_i", latex: "x_i" }],
	["final position", { id: "x_f", latex: "x_f" }],
	["initial time", { id: "t_i", latex: "t_i" }],
	["final time", { id: "t_f", latex: "t_f" }],
	["elapsed time", { id: "t", latex: "t" }],
	["acceleration", { id: "a", latex: "a" }],
	["velocity", { id: "v", latex: "v" }],
	["speed", { id: "v", latex: "v" }],
	["displacement", { id: "Delta_x", latex: "\\Delta x" }],
	["distance", { id: "d", latex: "d" }],
	["position", { id: "x", latex: "x" }],
	["height", { id: "h", latex: "h" }],
	["radius", { id: "r", latex: "r" }],
	["time", { id: "t", latex: "t" }],

	// Forces & Dynamics
	["force of gravity", { id: "F_g", latex: "F_g" }],
	["gravitational force", { id: "F_g", latex: "F_g" }],
	["force of friction", { id: "F_f", latex: "F_f" }],
	["frictional force", { id: "F_f", latex: "F_f" }],
	["friction force", { id: "F_f", latex: "F_f" }],
	["friction", { id: "F_f", latex: "F_f" }],
	["normal force", { id: "F_N", latex: "F_N" }],
	["net force", { id: "F_net", latex: "F_{\\text{net}}" }],
	["tension force", { id: "T", latex: "T" }],
	["tension", { id: "T", latex: "T" }],
	["centripetal force", { id: "F_c", latex: "F_c" }],
	["spring constant", { id: "k", latex: "k" }],
	["weight", { id: "F_g", latex: "F_g" }],
	["force", { id: "F", latex: "F" }],
	["mass", { id: "m", latex: "m" }],
	["gravity", { id: "g", latex: "g" }],

	// Energy, Work, Power, Momentum
	["potential energy", { id: "U_g", latex: "U_g" }],
	["initial kinetic energy", { id: "K_i", latex: "K_i" }],
	["final kinetic energy", { id: "K_f", latex: "K_f" }],
	["kinetic energy", { id: "K", latex: "K" }],
	["electrical power", { id: "P", latex: "P" }],
	["electric power", { id: "P", latex: "P" }],
	["initial momentum", { id: "p_i", latex: "p_i" }],
	["starting momentum", { id: "p_i", latex: "p_i" }],
	["final momentum", { id: "p_f", latex: "p_f" }],
	["ending momentum", { id: "p_f", latex: "p_f" }],
	["momentum", { id: "p", latex: "p" }],
	["impulse", { id: "J", latex: "J" }],
	["energy", { id: "E", latex: "E" }],
	["work", { id: "W", latex: "W" }],
	["power", { id: "P", latex: "P" }],
	["torque", { id: "tau", latex: "\\tau" }],

	// Waves, Fluids, Electricity
	["potential difference", { id: "V", latex: "V" }],
	["wavelength", { id: "lambda", latex: "\\lambda" }],
	["frequency", { id: "f", latex: "f" }],
	["period", { id: "T", latex: "T" }],
	["pressure", { id: "P", latex: "P" }],
	["density", { id: "rho", latex: "\\rho" }],
	["volume", { id: "V", latex: "V" }],
	["area", { id: "A", latex: "A" }],
	["charge", { id: "q", latex: "q" }],
	["current", { id: "I", latex: "I" }],
	["voltage", { id: "V", latex: "V" }],
	["resistance", { id: "R", latex: "R" }],
	["temperature", { id: "T", latex: "T" }],
	["angle", { id: "theta", latex: "\\theta" }],

	// Common spoken symbol shorthands
	["v initial", { id: "v_i", latex: "v_i" }],
	["v final", { id: "v_f", latex: "v_f" }],
	["v naught", { id: "v_0", latex: "v_0" }],
	["v not", { id: "v_0", latex: "v_0" }],
	["v zero", { id: "v_0", latex: "v_0" }],
	["p initial", { id: "p_i", latex: "p_i" }],
	["p final", { id: "p_f", latex: "p_f" }],
	["p naught", { id: "p_0", latex: "p_0" }],
	["p not", { id: "p_0", latex: "p_0" }],
	["p zero", { id: "p_0", latex: "p_0" }],
	["x naught", { id: "x_0", latex: "x_0" }],
	["x not", { id: "x_0", latex: "x_0" }],
	["x zero", { id: "x_0", latex: "x_0" }],
	["f net", { id: "F_net", latex: "F_{\\text{net}}" }],
];

export const PHYSICS_PHRASES: readonly PhysicsPhraseEntry[] = RAW_PHYSICS_PHRASES
	.map(([phrase, symbol]) => ({ words: phrase.split(" "), symbol }))
	.sort((a, b) => b.words.length - a.words.length);

/** Look up an exact multi-word physics phrase (case-insensitive). */
export function lookupPhysicsPhrase(phrase: string): VarSymbol | null {
	const norm = phrase.trim().toLowerCase().replace(/\s+/g, " ");
	for (const entry of PHYSICS_PHRASES) {
		if (entry.words.join(" ") === norm) return entry.symbol;
	}
	return null;
}

/** Build a canonical subscripted VarSymbol from base and subscript text. */
export function makeSubscriptSymbol(base: VarSymbol, subRaw: string): VarSymbol {
	const clean = subRaw.trim();
	const subKey = clean.replace(/\s+/g, "_");
	const subLatex = clean.length === 1 || /^\d+$/.test(clean)
		? clean
		: `\\text{${clean}}`;
	const id = `${base.id}_${subKey}`;
	let latex: string;
	if (base.latex.includes("_")) {
		const existing = /^(.+?)_\{(.+)\}$/.exec(base.latex) ?? /^(.+?)_([^{}]+)$/.exec(base.latex);
		latex = existing
			? `${existing[1]}_{${existing[2]},${subLatex}}`
			: `${base.latex}`;
	} else {
		latex = subLatex.length === 1 ? `${base.latex}_${subLatex}` : `${base.latex}_{${subLatex}}`;
	}
	return { id, latex };
}

/** Build a Delta symbol (e.g. \Delta v, \Delta x, \Delta t). */
export function makeDeltaSymbol(inner: VarSymbol): VarSymbol {
	if (inner.id.startsWith("Delta_")) return inner;
	return {
		id: `Delta_${inner.id}`,
		latex: `\\Delta ${inner.latex}`,
	};
}

/** Expected physical dimension for well-known physics variable IDs (used to disambiguate units & validate formulas). */
export const EXPECTED_VAR_DIM: Readonly<Record<string, readonly Dimension[]>> = {
	a: [DIM_ACCEL],
	a_c: [DIM_ACCEL],
	g: [DIM_ACCEL],
	v: [DIM_VELOCITY],
	v_i: [DIM_VELOCITY],
	v_0: [DIM_VELOCITY],
	v_f: [DIM_VELOCITY],
	v_avg: [DIM_VELOCITY],
	Delta_v: [DIM_VELOCITY],
	t: [DIM_TIME],
	t_i: [DIM_TIME],
	t_f: [DIM_TIME],
	Delta_t: [DIM_TIME],
	T: [DIM_TIME, DIM_FORCE, DIM_TEMP],
	d: [DIM_LENGTH],
	x: [DIM_LENGTH],
	x_i: [DIM_LENGTH],
	x_0: [DIM_LENGTH],
	x_f: [DIM_LENGTH],
	Delta_x: [DIM_LENGTH],
	h: [DIM_LENGTH],
	r: [DIM_LENGTH],
	lambda: [DIM_LENGTH],
	m: [DIM_MASS],
	F: [DIM_FORCE],
	F_net: [DIM_FORCE],
	F_N: [DIM_FORCE],
	F_f: [DIM_FORCE],
	F_g: [DIM_FORCE],
	F_c: [DIM_FORCE],
	p: [DIM_MOMENTUM],
	p_i: [DIM_MOMENTUM],
	p_0: [DIM_MOMENTUM],
	p_f: [DIM_MOMENTUM],
	Delta_p: [DIM_MOMENTUM],
	J: [DIM_MOMENTUM],
	W: [DIM_ENERGY],
	K: [DIM_ENERGY],
	U_g: [DIM_ENERGY],
	E: [DIM_ENERGY],
	Delta_E: [DIM_ENERGY],
	P: [DIM_POWER, DIM_PRESSURE],
	A: [DIM_AREA],
	V: [DIM_VOLTAGE, DIM_VOLUME],
	rho: [DIM_DENSITY],
	k: [DIM_SPRING],
	f: [DIM_FREQUENCY],
	q: [DIM_CHARGE],
	I: [DIM_CURRENT],
	R: [DIM_RESISTANCE],
};

/** Look up expected physical dimensions for a variable ID, falling back to base IDs for numbered or component subscripts (e.g. d_1 -> d, p_f_B_x -> p_f). */
export function getExpectedVarDims(varId: string): readonly Dimension[] | undefined {
	const direct = EXPECTED_VAR_DIM[varId];
	if (direct) return direct;
	const numbered = /^(.+)_\d+$/.exec(varId);
	if (numbered) return EXPECTED_VAR_DIM[numbered[1]!];
	let cur = varId;
	for (let step = 0; step < 3; step++) {
		const stripped = /^(.+)_(?:[if0xyz]|[A-D]|\d{1,2})$/.exec(cur);
		if (!stripped) break;
		cur = stripped[1]!;
		const found = EXPECTED_VAR_DIM[cur];
		if (found) return found;
	}
	return undefined;
}

function resolveSubscriptBase(baseRaw: string): VarSymbol | null {
	if (baseRaw.startsWith("\\")) {
		return GREEK_LOWER[baseRaw.slice(1)] ?? GREEK_UPPER[baseRaw.slice(1).toLowerCase()] ?? null;
	}
	if (baseRaw.length === 1) {
		return { id: baseRaw, latex: baseRaw };
	}
	return GREEK_LOWER[baseRaw.toLowerCase()] ?? lookupPhysicsPhrase(baseRaw);
}

/** Parse a direct identifier like "v_i", "F_net", "m_1", "x", "theta", "Δv". */
export function parseDirectSymbol(raw: string): VarSymbol | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;

	// Unicode Greek single char
	if (trimmed.length === 1 && UNICODE_GREEK[trimmed]) {
		return UNICODE_GREEK[trimmed]!;
	}

	// Delta prefix like "Δv" or "Δx"
	if (trimmed.startsWith("Δ") && trimmed.length >= 2) {
		const rest = parseDirectSymbol(trimmed.slice(1));
		return rest ? makeDeltaSymbol(rest) : null;
	}

	// Explicit braced subscript (single or comma-separated, e.g. p_{f,B,x}, v_{f,B}, F_{net})
	const bracedMatch = /^([A-Za-z]+|\\[A-Za-z]+)_\{([A-Za-z0-9]{1,8}(?:\s*,\s*[A-Za-z0-9]{1,8}){0,3})\}$/.exec(trimmed);
	if (bracedMatch) {
		const base = resolveSubscriptBase(bracedMatch[1]!);
		if (!base) return null;
		const parts = bracedMatch[2]!.split(/\s*,\s*/);
		let sym = base;
		for (const part of parts) sym = makeSubscriptSymbol(sym, part);
		return sym;
	}

	// Explicit underscore subscript(s) like v_i, v_0, F_net, x_1, v_f_B, p_f_B_x, theta_1, distance_1
	const subMatch = /^([A-Za-z]+|\\[A-Za-z]+)((?:_[A-Za-z0-9]{1,8}){1,4})$/.exec(trimmed);
	if (subMatch) {
		const base = resolveSubscriptBase(subMatch[1]!);
		if (!base) return null;
		const parts = subMatch[2]!.slice(1).split("_");
		let sym = base;
		for (const part of parts) sym = makeSubscriptSymbol(sym, part);
		return sym;
	}

	// Spoken Greek word
	const lower = trimmed.toLowerCase();
	if (GREEK_LOWER[lower]) return GREEK_LOWER[lower]!;

	// Single ASCII letter variable
	if (/^[A-Za-z]$/.test(trimmed)) {
		return { id: trimmed, latex: trimmed };
	}

	// Single ASCII letter with numeric subscript (e.g. "d1", "t2", "m1", "v1", "F1", "d10")
	const letterNum = /^([A-Za-z])(\d{1,3})$/.exec(trimmed);
	if (letterNum) {
		return makeSubscriptSymbol({ id: letterNum[1]!, latex: letterNum[1]! }, letterNum[2]!);
	}

	// Greek word with numeric subscript (e.g. "theta1", "alpha2")
	const greekNum = /^([A-Za-z]+?)(\d{1,3})$/.exec(trimmed);
	if (greekNum) {
		const g = GREEK_LOWER[greekNum[1]!.toLowerCase()];
		if (g) return makeSubscriptSymbol(g, greekNum[2]!);
	}

	// Well-known short symbolic names without underscore (e.g. "vi", "vf", "v0", "x0", "Fnet")
	const shorthand: Record<string, VarSymbol> = {
		vi: { id: "v_i", latex: "v_i" },
		vf: { id: "v_f", latex: "v_f" },
		v0: { id: "v_0", latex: "v_0" },
		pf: { id: "p_f", latex: "p_f" },
		p0: { id: "p_0", latex: "p_0" },
		xi: { id: "x_i", latex: "x_i" },
		xf: { id: "x_f", latex: "x_f" },
		x0: { id: "x_0", latex: "x_0" },
		ac: { id: "a_c", latex: "a_c" },
		fnet: { id: "F_net", latex: "F_{\\text{net}}" },
		fg: { id: "F_g", latex: "F_g" },
		fn: { id: "F_N", latex: "F_N" },
		ff: { id: "F_f", latex: "F_f" },
		ug: { id: "U_g", latex: "U_g" },
		ke: { id: "K", latex: "K" },
		pe: { id: "U_g", latex: "U_g" },
	};
	if (shorthand[lower]) return shorthand[lower]!;

	return null;
}

/** Built-in mathematical constants (never physics guesses like g=9.8). */
export const MATH_CONSTANTS: Readonly<Record<string, number>> = {
	pi: Math.PI,
};
