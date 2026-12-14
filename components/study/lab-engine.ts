import {
	DEFAULT_FORCE_PARAMS, FORCE_HORIZON, horizontalForce, PUSH_START, RELEASE,
	solveForceState, type ForceParams,
} from "./forces";

export type LabId = "puck" | "spring" | "carts" | "forces";
export type ChoiceKey = "A" | "B" | "C";
export type InsertKind = "result" | "formula";

export interface PuckParams {
	speed: number;
	angleDeg: number;
	ax: number;
	ay: number;
}

export interface SpringParams {
	mass: number;
	k: number;
	amplitude: number;
	damping: number;
}

export interface CartsParams {
	massA: number;
	velA: number;
	massB: number;
	velB: number;
	restitution: number;
}

export interface ParamSpec {
	key: string;
	lab: LabId;
	label: string;
	symbol: string;
	unit: string;
	min: number;
	max: number;
	step: number;
	decimals: number;
}

export const DEFAULT_PUCK_PARAMS: PuckParams = {
	speed: 6,
	angleDeg: 45,
	ax: 0,
	ay: -4,
};

export const DEFAULT_SPRING_PARAMS: SpringParams = {
	mass: 2,
	k: 18,
	amplitude: 1.2,
	damping: 0,
};

export const DEFAULT_CARTS_PARAMS: CartsParams = {
	massA: 2,
	velA: 4,
	massB: 4,
	velB: -1,
	restitution: 1,
};

export const LAB_ORDER: readonly LabId[] = ["puck", "spring", "carts", "forces"];

export const LAB_META: Record<
	LabId,
	{ label: string; shortLabel: string; subtitle: string; milestoneLabel: string }
> = {
	puck: {
		label: "2D Air-Table Puck",
		shortLabel: "2D Puck",
		subtitle: "Constant 2D acceleration & velocity components",
		milestoneLabel: "Peak",
	},
	spring: {
		label: "Harmonic Spring",
		shortLabel: "Spring",
		subtitle: "Hooke's law & mechanical energy exchange",
		milestoneLabel: "Eq. x=0",
	},
	carts: {
		label: "Momentum Carts",
		shortLabel: "Carts",
		subtitle: "1D collisions, impulse & center of mass",
		milestoneLabel: "Impact",
	},
	forces: {
		label: "Forces and friction",
		shortLabel: "Forces",
		subtitle: "Push a crate from rest, then let go",
		milestoneLabel: "Release",
	},
};

export const PUCK_PARAM_SPECS: readonly (ParamSpec & { key: keyof PuckParams })[] = [
	{ key: "speed", lab: "puck", label: "Initial speed", symbol: "v₀", unit: "m/s", min: 0, max: 12, step: 0.5, decimals: 1 },
	{ key: "angleDeg", lab: "puck", label: "Launch angle", symbol: "θ", unit: "°", min: 0, max: 90, step: 5, decimals: 0 },
	{ key: "ax", lab: "puck", label: "Horizontal accel.", symbol: "aₓ", unit: "m/s²", min: -4, max: 4, step: 0.5, decimals: 1 },
	{ key: "ay", lab: "puck", label: "Vertical accel.", symbol: "aᵧ", unit: "m/s²", min: -10, max: 4, step: 0.5, decimals: 1 },
];

export const SPRING_PARAM_SPECS: readonly (ParamSpec & { key: keyof SpringParams })[] = [
	{ key: "mass", lab: "spring", label: "Block mass", symbol: "m", unit: "kg", min: 0.5, max: 8, step: 0.5, decimals: 1 },
	{ key: "k", lab: "spring", label: "Spring stiffness", symbol: "k", unit: "N/m", min: 4, max: 50, step: 2, decimals: 0 },
	{ key: "amplitude", lab: "spring", label: "Initial stretch", symbol: "A", unit: "m", min: 0.2, max: 2, step: 0.1, decimals: 1 },
	{ key: "damping", lab: "spring", label: "Damping", symbol: "b", unit: "N·s/m", min: 0, max: 1.5, step: 0.1, decimals: 1 },
];

export const CARTS_PARAM_SPECS: readonly (ParamSpec & { key: keyof CartsParams })[] = [
	{ key: "massA", lab: "carts", label: "Cart A mass", symbol: "mₐ", unit: "kg", min: 0.5, max: 8, step: 0.5, decimals: 1 },
	{ key: "velA", lab: "carts", label: "Cart A velocity", symbol: "vₐ₀", unit: "m/s", min: -4, max: 6, step: 0.5, decimals: 1 },
	{ key: "massB", lab: "carts", label: "Cart B mass", symbol: "mᵦ", unit: "kg", min: 0.5, max: 8, step: 0.5, decimals: 1 },
	{ key: "velB", lab: "carts", label: "Cart B velocity", symbol: "vᵦ₀", unit: "m/s", min: -6, max: 4, step: 0.5, decimals: 1 },
	{ key: "restitution", lab: "carts", label: "Elasticity", symbol: "e", unit: "", min: 0, max: 1, step: 0.1, decimals: 2 },
];

export const FORCE_PARAM_SPECS: readonly (ParamSpec & { key: keyof ForceParams })[] = [
	{ key: "friction", lab: "forces", label: "Static friction coefficient", symbol: "μₛ", unit: "", min: 0, max: 1, step: 0.01, decimals: 2 },
	{ key: "push", lab: "forces", label: "Applied force", symbol: "F", unit: "N", min: -60, max: 60, step: 0.1, decimals: 1 },
	{ key: "mass", lab: "forces", label: "Crate mass", symbol: "m", unit: "kg", min: 1, max: 10, step: 0.1, decimals: 1 },
];

export function clamp(value: number, min: number, max: number): number {
	if (!Number.isFinite(value)) return min;
	return Math.min(max, Math.max(min, value));
}

export function roundTo(value: number, decimals = 2): number {
	const factor = 10 ** decimals;
	const rounded = Math.round(value * factor) / factor;
	return Object.is(rounded, -0) ? 0 : rounded;
}

export function fmtNum(value: number, decimals = 2): string {
	const r = roundTo(value, decimals);
	return r.toFixed(decimals);
}

// ---------------------------------------------------------------------------
// Lab 1: 2D Air-Table Puck Kinematics
// ---------------------------------------------------------------------------

export interface PuckState {
	t: number;
	horizon: number;
	angleRad: number;
	v0x: number;
	v0y: number;
	x: number;
	y: number;
	vx: number;
	vy: number;
	speed: number;
	accelMag: number;
	apexTime: number | null;
	apexPos: { x: number; y: number } | null;
	returnTime: number | null;
}

export interface PuckSample {
	t: number;
	x: number;
	y: number;
	vx: number;
	vy: number;
}

export function computePuckHorizon(params: PuckParams): number {
	const angleRad = (params.angleDeg * Math.PI) / 180;
	const v0y = params.speed * Math.sin(angleRad);
	if (params.ay < -0.05 && v0y > 0.05) {
		const tReturn = (-2 * v0y) / params.ay;
		return roundTo(clamp(Math.max(tReturn * 1.05, 1.5), 1.5, 5.0), 2);
	}
	return 3.0;
}

export function solvePuckState(params: PuckParams, rawT: number): PuckState {
	const horizon = computePuckHorizon(params);
	const t = clamp(rawT, 0, horizon);
	const angleRad = (params.angleDeg * Math.PI) / 180;
	const v0x = params.speed * Math.cos(angleRad);
	const v0y = params.speed * Math.sin(angleRad);

	const x = v0x * t + 0.5 * params.ax * t * t;
	const y = v0y * t + 0.5 * params.ay * t * t;
	const vx = v0x + params.ax * t;
	const vy = v0y + params.ay * t;
	const speed = Math.hypot(vx, vy);
	const accelMag = Math.hypot(params.ax, params.ay);

	let apexTime: number | null = null;
	let apexPos: { x: number; y: number } | null = null;
	let returnTime: number | null = null;

	if (params.ay < -1e-6 && v0y > 1e-6) {
		const tPeak = -v0y / params.ay;
		if (tPeak > 0 && tPeak <= horizon) {
			apexTime = tPeak;
			apexPos = {
				x: v0x * tPeak + 0.5 * params.ax * tPeak * tPeak,
				y: v0y * tPeak + 0.5 * params.ay * tPeak * tPeak,
			};
		}
		const tRet = (-2 * v0y) / params.ay;
		if (tRet > 0) {
			returnTime = tRet;
		}
	}

	return {
		t,
		horizon,
		angleRad,
		v0x,
		v0y,
		x,
		y,
		vx,
		vy,
		speed,
		accelMag,
		apexTime,
		apexPos,
		returnTime,
	};
}

export function samplePuckTrail(params: PuckParams, duration: number, count = 24): PuckSample[] {
	const n = Math.max(2, count);
	const samples: PuckSample[] = [];
	for (let i = 0; i <= n; i++) {
		const t = (duration * i) / n;
		const s = solvePuckState(params, t);
		samples.push({ t, x: s.x, y: s.y, vx: s.vx, vy: s.vy });
	}
	return samples;
}

// ---------------------------------------------------------------------------
// Lab 2: Harmonic Spring Oscillator (Exact Closed-Form Analytical Solver)
// ---------------------------------------------------------------------------

export type SpringRegime = "undamped" | "underdamped" | "critical" | "overdamped";

export interface SpringState {
	t: number;
	horizon: number;
	omega0: number;
	/** Natural period at zero damping. */
	period: number;
	oscillationPeriod: number | null;
	gamma: number;
	regime: SpringRegime;
	x: number;
	v: number;
	a: number;
	forceSpring: number;
	forceDamp: number;
	kineticEnergy: number;
	potentialEnergy: number;
	totalEnergy: number;
	initialEnergy: number;
	thermalEnergy: number;
	firstEquilibriumTime: number | null;
}

export function computeSpringHorizon(params: SpringParams): number {
	const omega0 = Math.sqrt(params.k / params.mass);
	const period = (2 * Math.PI) / omega0;
	return roundTo(clamp(period * 2, 2.0, 8.0), 2);
}

export function solveSpringState(params: SpringParams, rawT: number): SpringState {
	const horizon = computeSpringHorizon(params);
	const t = clamp(rawT, 0, horizon);
	const { mass, k, amplitude, damping } = params;
	const omega0 = Math.sqrt(k / mass);
	const period = (2 * Math.PI) / omega0;
	const gamma = damping / (2 * mass);
	const initialEnergy = 0.5 * k * amplitude * amplitude;

	let regime: SpringRegime;
	let x: number;
	let v: number;
	let firstEquilibriumTime: number | null = null;

	const eps = 1e-6;
	if (damping <= eps) {
		regime = "undamped";
		x = amplitude * Math.cos(omega0 * t);
		v = -amplitude * omega0 * Math.sin(omega0 * t);
		firstEquilibriumTime = period / 4;
	} else if (gamma < omega0 - eps) {
		regime = "underdamped";
		const omegaD = Math.sqrt(omega0 * omega0 - gamma * gamma);
		const decay = Math.exp(-gamma * t);
		const cosTerm = Math.cos(omegaD * t);
		const sinTerm = Math.sin(omegaD * t);
		x = amplitude * decay * (cosTerm + (gamma / omegaD) * sinTerm);
		// Exact derivative of x(t): -A * (omega0^2 / omegaD) * e^(-gamma t) * sin(omegaD t)
		v = -amplitude * ((omega0 * omega0) / omegaD) * decay * sinTerm;
		// First x(t) = 0 occurs when tan(omegaD * t) = -omegaD / gamma in (pi/2, pi)
		const phase = Math.PI - Math.atan2(omegaD, gamma);
		firstEquilibriumTime = phase / omegaD;
	} else if (Math.abs(gamma - omega0) <= eps) {
		regime = "critical";
		const decay = Math.exp(-gamma * t);
		x = amplitude * (1 + gamma * t) * decay;
		v = -amplitude * gamma * gamma * t * decay;
		firstEquilibriumTime = null;
	} else {
		regime = "overdamped";
		const root = Math.sqrt(gamma * gamma - omega0 * omega0);
		const r1 = -gamma + root;
		const r2 = -gamma - root;
		// Initial conditions: x(0) = A, v(0) = 0 -> c1 + c2 = A, r1*c1 + r2*c2 = 0
		const c1 = (-amplitude * r2) / (r1 - r2);
		const c2 = (amplitude * r1) / (r1 - r2);
		const e1 = Math.exp(r1 * t);
		const e2 = Math.exp(r2 * t);
		x = c1 * e1 + c2 * e2;
		v = c1 * r1 * e1 + c2 * r2 * e2;
		firstEquilibriumTime = null;
	}

	const forceSpring = -k * x;
	const forceDamp = -damping * v;
	const a = (forceSpring + forceDamp) / mass;
	const kineticEnergy = 0.5 * mass * v * v;
	const potentialEnergy = 0.5 * k * x * x;
	const totalEnergy = kineticEnergy + potentialEnergy;
	const thermalEnergy = Math.max(0, initialEnergy - totalEnergy);

	return {
		t,
		horizon,
		omega0,
		period,
		oscillationPeriod: regime === "undamped" ? period :
			regime === "underdamped" ? 2 * Math.PI / Math.sqrt(omega0 ** 2 - gamma ** 2) : null,
		gamma,
		regime,
		x,
		v,
		a,
		forceSpring,
		forceDamp,
		kineticEnergy,
		potentialEnergy,
		totalEnergy,
		initialEnergy,
		thermalEnergy,
		firstEquilibriumTime,
	};
}

export function sampleSpringWave(
	params: SpringParams,
	duration: number,
	count = 64,
): Array<{ t: number; x: number; kinetic: number; potential: number }> {
	const n = Math.max(4, count);
	const out: Array<{ t: number; x: number; kinetic: number; potential: number }> = [];
	for (let i = 0; i <= n; i++) {
		const t = (duration * i) / n;
		const s = solveSpringState(params, t);
		out.push({ t, x: s.x, kinetic: s.kineticEnergy, potential: s.potentialEnergy });
	}
	return out;
}

// ---------------------------------------------------------------------------
// Lab 3: 1D Momentum Carts & Collisions
// ---------------------------------------------------------------------------

export const CART_INITIAL_XA = -2.4;
export const CART_INITIAL_XB = 2.4;
export const CART_HALF_WIDTH = 0.55;
export const CART_INITIAL_GAP = CART_INITIAL_XB - CART_INITIAL_XA - 2 * CART_HALF_WIDTH; // 3.7 m

export interface CartsState {
	t: number;
	horizon: number;
	collisionTime: number | null;
	hasCollided: boolean;
	justCollided: boolean;
	xA: number;
	xB: number;
	vA: number;
	vB: number;
	vAfterA: number;
	vAfterB: number;
	pA: number;
	pB: number;
	pTotal: number;
	kA: number;
	kB: number;
	kTotal: number;
	kInitial: number;
	kLoss: number;
	impulseOnB: number;
	xCm: number;
	vCm: number;
}

export function computeCartsHorizon(params: CartsParams): number {
	const vRel = params.velA - params.velB;
	if (vRel > 0.05) {
		const tc = CART_INITIAL_GAP / vRel;
		return roundTo(clamp(tc + 1.5, 2.0, 5.0), 2);
	}
	return 2.5;
}

export function solveCartsState(params: CartsParams, rawT: number): CartsState {
	const horizon = computeCartsHorizon(params);
	const t = clamp(rawT, 0, horizon);
	const { massA, velA, massB, velB, restitution } = params;
	const totalMass = massA + massB;
	const pInitial = massA * velA + massB * velB;
	const vCm = pInitial / totalMass;
	const kInitial = 0.5 * massA * velA * velA + 0.5 * massB * velB * velB;

	const vRel = velA - velB;
	const collisionTime = vRel > 1e-6 ? CART_INITIAL_GAP / vRel : null;

	const vAfterA =
		collisionTime !== null
			? (pInitial - massB * restitution * vRel) / totalMass
			: velA;
	const vAfterB =
		collisionTime !== null
			? (pInitial + massA * restitution * vRel) / totalMass
			: velB;

	const hasCollided = collisionTime !== null && t >= collisionTime;
	const justCollided = collisionTime !== null && Math.abs(t - collisionTime) <= 0.12;

	let xA: number;
	let xB: number;
	let vA: number;
	let vB: number;

	if (!hasCollided || collisionTime === null) {
		xA = CART_INITIAL_XA + velA * t;
		xB = CART_INITIAL_XB + velB * t;
		vA = velA;
		vB = velB;
	} else {
		const xAc = CART_INITIAL_XA + velA * collisionTime;
		const xBc = CART_INITIAL_XB + velB * collisionTime;
		const dt = t - collisionTime;
		xA = xAc + vAfterA * dt;
		xB = xBc + vAfterB * dt;
		vA = vAfterA;
		vB = vAfterB;
	}

	const pA = massA * vA;
	const pB = massB * vB;
	const pTotal = pA + pB;
	const kA = 0.5 * massA * vA * vA;
	const kB = 0.5 * massB * vB * vB;
	const kTotal = kA + kB;
	const kLoss = hasCollided ? Math.max(0, kInitial - kTotal) : 0;
	const impulseOnB = hasCollided ? massB * (vAfterB - velB) : 0;
	const xCm = (massA * xA + massB * xB) / totalMass;

	return {
		t,
		horizon,
		collisionTime,
		hasCollided,
		justCollided,
		xA,
		xB,
		vA,
		vB,
		vAfterA,
		vAfterB,
		pA,
		pB,
		pTotal,
		kA,
		kB,
		kTotal,
		kInitial,
		kLoss,
		impulseOnB,
		xCm,
		vCm,
	};
}

// ---------------------------------------------------------------------------
// Lab State & Prediction Challenges (Stable Per-Challenge XP IDs)
// ---------------------------------------------------------------------------

export interface ChallengeRecord {
	selected: ChoiceKey | null;
	revealed: boolean;
	correct: boolean | null;
	earned: boolean;
}

export interface LabState {
	activeLab: LabId;
	playing: boolean;
	time: number;
	showVectors: boolean;
	showComponents: boolean;
	showHelp: boolean;
	puck: PuckParams;
	spring: SpringParams;
	carts: CartsParams;
	forces: ForceParams;
	challengeIndex: Record<LabId, number>;
	records: Record<string, ChallengeRecord>;
}

export interface LabChallenge {
	readonly id: string;
	readonly lab: LabId;
	readonly title: string;
	readonly prompt: string;
	readonly options: readonly [
		{ key: "A"; label: string },
		{ key: "B"; label: string },
		{ key: "C"; label: string },
	];
	readonly correctKey: ChoiceKey | ((state: LabState) => ChoiceKey);
	readonly points: number;
	readonly explanation: string;
	readonly proveTime: (state: LabState) => number;
	readonly liveEvidence: (state: LabState) => string;
}

function noImpact(carts: CartsState): string | null {
	if (carts.collisionTime === null) return "The carts never meet. Give A a higher velocity than B.";
	if (carts.collisionTime > carts.horizon) {
		return `Impact would occur at ${fmtNum(carts.collisionTime)} s, beyond this ${fmtNum(carts.horizon)} s run. Increase A’s velocity.`;
	}
	return null;
}

function noPeak(puck: PuckState, ay: number): string | null {
	if (puck.apexTime !== null) return null;
	if (puck.v0y <= 1e-6) return "Give the puck an upward component with positive speed and angle to observe a peak.";
	if (ay >= 0) return "Choose negative vertical acceleration to see the puck turn back.";
	return `The peak would occur at ${fmtNum(-puck.v0y / ay)} s, beyond this ${fmtNum(puck.horizon)} s run. Reduce the speed or angle.`;
}

/** Describe the actual run separately from a prediction's hypothetical setup. */
export function trialNote(state: LabState) {
	switch (state.activeLab) {
		case "puck": {
			const s = solvePuckState(state.puck, 0);
			return noPeak(s, state.puck.ay) ?? (state.puck.ax === 0
				? "Scrub to the peak. Track the horizontal and vertical arrows separately."
				: "Your horizontal acceleration changes the blue arrow. Set it to zero to try the first prediction.");
		}
		case "spring": {
			const s = solveSpringState(state.spring, 0);
			return s.oscillationPeriod === null ? "The block returns toward equilibrium without oscillating." :
				s.regime === "undamped" ? "Follow energy between the moving block and the stretched spring." :
				`Damping removes mechanical energy. Without it, the period would be ${fmtNum(s.period)} s. Say “undamped” to compare.`;
		}
		case "carts":
			return noImpact(solveCartsState(state.carts, 0)) ?? "Compare the momentum bars just before and after impact.";
		case "forces":
			return "Compare the arrow lengths as the push starts and stops.";
	}
}

function forceChallenge(phase: "push" | "release"): LabChallenge {
	const push = phase === "push";
	const time = push ? PUSH_START : RELEASE;
	return {
		id: `physics-lab:forces:${phase}`,
		lab: "forces",
		title: push ? "During the push" : "Just after release",
		prompt: push
			? "Which way will the net force point during the push?"
			: "Just after you let go, which way will the net force point?",
		options: [
			{ key: "A", label: "Left" },
			{ key: "B", label: "Zero net force" },
			{ key: "C", label: "Right" },
		],
		correctKey: ({ forces }) => {
			const { net } = solveForceState(forces, time);
			return net < 0 ? "A" : net > 0 ? "C" : "B";
		},
		points: push ? 25 : 30,
		explanation: push
			? "The floor balances the weight. Static friction matches the push up to its limit. Above that limit the crate slides, and the push exceeds sliding friction."
			: "Once you let go, the push vanishes. Sliding friction opposes motion until the crate stops. Without friction a moving crate keeps its velocity.",
		proveTime: () => time,
		liveEvidence: ({ forces }) => {
			const s = solveForceState(forces, time);
			if (push) {
				return `At ${time} s the push is ${horizontalForce(s.applied)} and friction is ${horizontalForce(s.frictionX)}. Net force is ${horizontalForce(s.net)}.`;
			}
			if (!s.sliding) return "The crate never moved. With no push to balance, friction and net force are both 0 N.";
			if (!s.kinetic) return `After release the net force is 0 N. The crate coasts ${s.velocity > 0 ? "right" : "left"} at ${fmtNum(Math.abs(s.velocity))} m/s.`;
			return `At ${time} s the crate is moving ${s.velocity > 0 ? "right" : "left"} at ${fmtNum(Math.abs(s.velocity))} m/s. Friction alone gives a net force of ${horizontalForce(s.net)}.`;
		},
	};
}

export const LAB_CHALLENGES: readonly LabChallenge[] = [
	{
		id: "physics-lab:puck:apex-velocity",
		lab: "puck",
		title: "Velocity at the Apex",
		prompt: "A puck starts moving up and right with aₓ = 0 and aᵧ < 0. What holds at its peak?",
		options: [
			{ key: "A", label: "vᵧ = 0 while vₓ stays constant" },
			{ key: "B", label: "Both vₓ = 0 and vᵧ = 0" },
			{ key: "C", label: "Speed |v| reaches its maximum" },
		],
		correctKey: "A",
		points: 25,
		explanation:
			"Horizontal and vertical motion are independent. Vertical acceleration brings vᵧ to zero at the turning point, while aₓ = 0 leaves vₓ unchanged.",
		proveTime: (state) => {
			const s = solvePuckState(state.puck, 0);
			return s.apexTime ?? roundTo(s.horizon * 0.5, 2);
		},
		liveEvidence: (state) => {
			const base = solvePuckState(state.puck, 0);
			if (base.apexTime !== null) {
				const atPeak = solvePuckState(state.puck, base.apexTime);
				const setup = state.puck.ax !== 0 ? "Your run has horizontal acceleration, so vₓ changes. " : "";
				return setup + `At t = ${fmtNum(base.apexTime)} s, vᵧ = ${fmtNum(atPeak.vy)} m/s and vₓ = ${fmtNum(atPeak.vx)} m/s.`;
			}
			return trialNote(state);
		},
	},
	{
		id: "physics-lab:puck:height-scaling",
		lab: "puck",
		title: "Peak Height Scaling",
		prompt: "At the same positive initial vertical speed, what happens to peak height if downward acceleration doubles?",
		options: [
			{ key: "A", label: "It falls to one quarter" },
			{ key: "B", label: "It stays the same" },
			{ key: "C", label: "It halves" },
		],
		correctKey: "C",
		points: 30,
		explanation:
			"From vᵧ² = v₀ᵧ² + 2aᵧΔy with vᵧ = 0 at the peak, y_peak = v₀ᵧ² / (2|aᵧ|). It varies inversely with |aᵧ|.",
		proveTime: (state) => {
			const s = solvePuckState(state.puck, 0);
			return s.apexTime ?? roundTo(s.horizon * 0.5, 2);
		},
		liveEvidence: (state) => {
			const s = solvePuckState(state.puck, 0);
			if (s.apexPos) {
				return `With v₀ᵧ = ${fmtNum(s.v0y)} m/s and |aᵧ| = ${fmtNum(Math.abs(state.puck.ay), 1)} m/s²: y_peak = ${fmtNum(s.apexPos.y)} m (halves to ${fmtNum(s.apexPos.y / 2)} m if |aᵧ| doubles).`;
			}
			return trialNote(state);
		},
	},
	{
		id: "physics-lab:spring:max-speed-point",
		lab: "spring",
		title: "Maximum Speed Location",
		prompt: "In an undamped harmonic oscillator (b = 0), where does the block reach maximum speed?",
		options: [
			{ key: "A", label: "At maximum stretch (x = +A)" },
			{ key: "B", label: "At equilibrium (x = 0)" },
			{ key: "C", label: "Halfway to the edge (x = A/2)" },
		],
		correctKey: "B",
		points: 25,
		explanation:
			"Total energy E = ½mv² + ½kx² is constant. Kinetic energy K = E − ½kx² is greatest when x = 0 and all elastic potential energy has converted to motion.",
		proveTime: (state) => {
			const s = solveSpringState(state.spring, 0);
			return s.firstEquilibriumTime ?? roundTo(s.period / 4, 2);
		},
		liveEvidence: (state) => {
			const base = solveSpringState(state.spring, 0);
			if (base.regime !== "undamped") return "This run has damping. Say “undamped” to test the prediction with constant mechanical energy.";
			const tEq = base.period / 4;
			const atEq = solveSpringState(state.spring, tEq);
			return `At t = ${fmtNum(tEq)} s: x = ${fmtNum(atEq.x)} m, |v| = ${fmtNum(Math.abs(atEq.v))} m/s, K = ${fmtNum(atEq.kineticEnergy)} J, U_s = ${fmtNum(atEq.potentialEnergy)} J.`;
		},
	},
	{
		id: "physics-lab:spring:period-mass-scaling",
		lab: "spring",
		title: "Mass & Oscillation Period",
		prompt: "With no damping (b = 0), what happens to the period if you quadruple the mass on the same spring?",
		options: [
			{ key: "A", label: "It stays the same (T)" },
			{ key: "B", label: "It quadruples (4T)" },
			{ key: "C", label: "It doubles (2T)" },
		],
		correctKey: "C",
		points: 30,
		explanation:
			"Because T = 2π√(m/k), period scales with the square root of mass: √4 = 2, so 4× mass produces 2× period.",
		proveTime: (state) => {
			const s = solveSpringState(state.spring, 0);
			return roundTo(Math.min(s.period, s.horizon), 2);
		},
		liveEvidence: (state) => {
			const s = solveSpringState(state.spring, 0);
			return `At zero damping, m = ${fmtNum(state.spring.mass, 2)} kg and k = ${fmtNum(state.spring.k, 2)} N/m give T = ${fmtNum(s.period)} s. Four times the mass gives T = ${fmtNum(s.period * 2)} s.`;
		},
	},
	{
		id: "physics-lab:carts:momentum-invariant",
		lab: "carts",
		title: "Collision Invariant",
		prompt: "For any 1D frictionless collision (elastic or inelastic, 0 ≤ e ≤ 1), which quantity is always conserved?",
		options: [
			{ key: "A", label: "Total momentum pₐ + pᵦ" },
			{ key: "B", label: "Total kinetic energy Kₐ + Kᵦ" },
			{ key: "C", label: "Each cart's individual speed" },
		],
		correctKey: "A",
		points: 25,
		explanation:
			"Internal collision forces are equal and opposite (Newton's 3rd law), so impulses cancel: Δpₐ + Δpᵦ = 0 regardless of elasticity e.",
		proveTime: (state) => {
			const s = solveCartsState(state.carts, 0);
			if (s.collisionTime !== null) {
				return roundTo(Math.min(s.horizon, s.collisionTime + 0.5), 2);
			}
			return roundTo(s.horizon * 0.5, 2);
		},
		liveEvidence: (state) => {
			const before = solveCartsState(state.carts, 0);
			const missing = noImpact(before);
			if (missing) return missing;
			const afterT = before.collisionTime !== null ? Math.min(before.horizon, before.collisionTime + 0.5) : state.time;
			const after = solveCartsState(state.carts, afterT);
			return `Before: p_tot = ${fmtNum(before.pTotal)} kg·m/s. After: p_tot = ${fmtNum(after.pTotal)} kg·m/s (v_cm = ${fmtNum(after.vCm)} m/s).`;
		},
	},
	{
		id: "physics-lab:carts:inelastic-energy-loss",
		lab: "carts",
		title: "Perfectly Inelastic Impact",
		prompt: "When two moving carts collide head-on and stick together (e = 0), what happens to total kinetic energy?",
		options: [
			{ key: "A", label: "It stays the same" },
			{ key: "B", label: "It decreases as some energy goes into heat and deformation" },
			{ key: "C", label: "It increases because both masses combine" },
		],
		correctKey: "B",
		points: 30,
		explanation:
			"Sticking together dissipates ΔK = ½·[mₐmᵦ/(mₐ+mᵦ)]·(vₐ₀−vᵦ₀)² into thermal/deformation energy while preserving total momentum.",
		proveTime: (state) => {
			const s = solveCartsState(state.carts, 0);
			if (s.collisionTime !== null) {
				return roundTo(Math.min(s.horizon, s.collisionTime + 0.5), 2);
			}
			return roundTo(s.horizon * 0.5, 2);
		},
		liveEvidence: (state) => {
			const { massA, massB, velA, velB } = state.carts;
			const maxLoss = 0.5 * ((massA * massB) / (massA + massB)) * (velA - velB) ** 2;
			const afterT = solveCartsState(state.carts, 0).horizon;
			const after = solveCartsState(state.carts, afterT);
			return noImpact(after) ?? `At e = ${fmtNum(state.carts.restitution, 2)}, the carts lose ${fmtNum(after.kLoss)} J. At e = 0, they lose ${fmtNum(maxLoss)} J.`;
		},
	},
	forceChallenge("push"),
	forceChallenge("release"),
];

export function getLabChallenges(lab: LabId): LabChallenge[] {
	return LAB_CHALLENGES.filter((c) => c.lab === lab);
}

export function getActiveChallenge(state: LabState) {
	const list = getLabChallenges(state.activeLab);
	const idx = ((state.challengeIndex[state.activeLab] ?? 0) % list.length + list.length) % list.length;
	const challenge = list[idx]!;
	const key = challenge.correctKey;
	return { ...challenge, correctKey: typeof key === "function" ? key(state) : key };
}

export function getLabHorizon(state: LabState): number {
	if (state.activeLab === "puck") return computePuckHorizon(state.puck);
	if (state.activeLab === "spring") return computeSpringHorizon(state.spring);
	if (state.activeLab === "forces") return FORCE_HORIZON;
	return computeCartsHorizon(state.carts);
}

export function getMilestoneTime(state: LabState): { time: number; label: string } {
	if (state.activeLab === "forces") return { time: RELEASE, label: "release" };
	if (state.activeLab === "puck") {
		const s = solvePuckState(state.puck, 0);
		if (s.apexTime !== null) return { time: s.apexTime, label: "peak" };
		return { time: roundTo(s.horizon / 2, 2), label: "midpoint" };
	}
	if (state.activeLab === "spring") {
		const s = solveSpringState(state.spring, 0);
		if (s.firstEquilibriumTime !== null && s.firstEquilibriumTime <= s.horizon) {
			return { time: s.firstEquilibriumTime, label: "equilibrium" };
		}
		return { time: roundTo(s.horizon / 2, 2), label: "midpoint" };
	}
	const s = solveCartsState(state.carts, 0);
	if (s.collisionTime !== null && s.collisionTime <= s.horizon) {
		return { time: s.collisionTime, label: "collision" };
	}
	return { time: roundTo(s.horizon / 2, 2), label: "midpoint" };
}

export function createInitialLabState(earned: readonly string[] = []): LabState {
	const records: Record<string, ChallengeRecord> = {};
	for (const challenge of LAB_CHALLENGES) {
		records[challenge.id] = {
			selected: null,
			revealed: false,
			correct: null,
			earned: earned.includes(challenge.id),
		};
	}
	return {
		activeLab: "puck",
		playing: false,
		time: 0,
		showVectors: true,
		showComponents: true,
		showHelp: false,
		puck: { ...DEFAULT_PUCK_PARAMS },
		spring: { ...DEFAULT_SPRING_PARAMS },
		carts: { ...DEFAULT_CARTS_PARAMS },
		forces: { ...DEFAULT_FORCE_PARAMS },
		challengeIndex: { puck: 0, spring: 0, carts: 0, forces: 0 },
		records,
	};
}

// ---------------------------------------------------------------------------
// Safe Literal Notebook Formatting (for onInsert)
// ---------------------------------------------------------------------------

const MAX_NOTEBOOK_LINE = 220;

export function sanitizeNotebookLine(raw: string): string {
	const cleaned = raw
		.replace(/[\u0000-\u001f\u007f<>`]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	return cleaned.length > MAX_NOTEBOOK_LINE
		? cleaned.slice(0, MAX_NOTEBOOK_LINE).trimEnd()
		: cleaned;
}

export function formatNotebookLine(state: LabState, kind: InsertKind): string {
	if (state.activeLab === "forces") {
		if (kind === "formula") {
			return sanitizeNotebookLine(
				"Level floor, right positive. N = mg, |f_s| ≤ μ_s N, |f_k| = μ_k N opposite sliding, F_net,x = F_push + f_x = m a_x",
			);
		}
		const s = solveForceState(state.forces, state.time);
		return sanitizeNotebookLine(
			`Crate (right positive, t = ${fmtNum(s.t)} s, m = ${fmtNum(state.forces.mass, 1)} kg), F_push = ${fmtNum(s.applied)} N, f_x = ${fmtNum(s.frictionX)} N, F_net,x = ${fmtNum(s.net)} N, a_x = ${fmtNum(s.acceleration)} m/s², v_x = ${fmtNum(s.velocity)} m/s, x = ${fmtNum(s.position)} m`,
		);
	}
	if (state.activeLab === "puck") {
		if (kind === "formula") {
			return sanitizeNotebookLine(
				"x(t) = v_0 cos(theta) t + 1/2 a_x t^2; y(t) = v_0 sin(theta) t + 1/2 a_y t^2; v_x = v_0 cos(theta) + a_x t; v_y = v_0 sin(theta) + a_y t",
			);
		}
		const s = solvePuckState(state.puck, state.time);
		return sanitizeNotebookLine(
			`2D Puck (t = ${fmtNum(s.t)} s): x = ${fmtNum(s.x)} m, y = ${fmtNum(s.y)} m, v_x = ${fmtNum(s.vx)} m/s, v_y = ${fmtNum(s.vy)} m/s, |v| = ${fmtNum(s.speed)} m/s`,
		);
	}

	if (state.activeLab === "spring") {
		if (kind === "formula") {
			return sanitizeNotebookLine(
				"F_s = -k x; E = 1/2 m v^2 + 1/2 k x^2; T_0 = 2 pi sqrt(m / k) without damping",
			);
		}
		const s = solveSpringState(state.spring, state.time);
		return sanitizeNotebookLine(
			`Spring (t = ${fmtNum(s.t)} s, ${s.oscillationPeriod === null ? "no oscillation" : "T = " + fmtNum(s.oscillationPeriod) + " s"}): x = ${fmtNum(s.x)} m, v = ${fmtNum(s.v)} m/s, K = ${fmtNum(s.kineticEnergy)} J, U_s = ${fmtNum(s.potentialEnergy)} J, E = ${fmtNum(s.totalEnergy)} J`,
		);
	}

	if (kind === "formula") {
		return sanitizeNotebookLine(
			"p_tot = m_A v_A + m_B v_B = m_A v_A' + m_B v_B'; e = (v_B' - v_A') / (v_A - v_B)",
		);
	}
	const s = solveCartsState(state.carts, state.time);
	return sanitizeNotebookLine(
		`Carts (t = ${fmtNum(s.t)} s, e = ${fmtNum(state.carts.restitution, 2)}): v_A = ${fmtNum(s.vA)} m/s, v_B = ${fmtNum(s.vB)} m/s, p_tot = ${fmtNum(s.pTotal)} kg*m/s, K = ${fmtNum(s.kTotal)} J`,
	);
}

// ---------------------------------------------------------------------------
// Offline Voice Command Parser & Pure State Reducer
// ---------------------------------------------------------------------------

const SMALL_NUMBERS: Record<string, number> = {
	zero: 0,
	oh: 0,
	one: 1,
	two: 2,
	three: 3,
	four: 4,
	five: 5,
	six: 6,
	seven: 7,
	eight: 8,
	nine: 9,
	ten: 10,
	eleven: 11,
	twelve: 12,
	thirteen: 13,
	fourteen: 14,
	fifteen: 15,
	sixteen: 16,
	seventeen: 17,
	eighteen: 18,
	nineteen: 19,
};

const TENS_NUMBERS: Record<string, number> = {
	twenty: 20,
	thirty: 30,
	forty: 40,
	fifty: 50,
	sixty: 60,
	seventy: 70,
	eighty: 80,
	ninety: 90,
};

export function parseWordInteger(tokens: string[]): number | null {
	if (tokens.length === 0) return null;
	if (tokens.length === 1) {
		const tok = tokens[0]!;
		if (Object.hasOwn(SMALL_NUMBERS, tok)) return SMALL_NUMBERS[tok]!;
		if (Object.hasOwn(TENS_NUMBERS, tok)) return TENS_NUMBERS[tok]!;
		if (/^\d+$/.test(tok)) return Number(tok);
		return null;
	}
	if (tokens.length === 2) {
		const a = tokens[0]!;
		const b = tokens[1]!;
		if (Object.hasOwn(TENS_NUMBERS, a) && Object.hasOwn(SMALL_NUMBERS, b) && SMALL_NUMBERS[b]! < 10) {
			return TENS_NUMBERS[a]! + SMALL_NUMBERS[b]!;
		}
	}
	return null;
}

export function parseSpokenNumber(raw: string): number | null {
	const cleaned = raw
		.toLowerCase()
		.replace(/[−–—]/g, "-")
		.replace(/[^a-z0-9.\-\s]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	if (!cleaned) return null;

	// Strip trailing units
	const unitStripped = cleaned
		.replace(
			/\b(meters?\s+per\s+seconds?\s+squared|m\s*\/\s*s\^?2|meters?\s+per\s+second|m\s*\/\s*s|seconds?|secs?|degrees?|deg|kilograms?|kg|newtons?\s+per\s+meter|n\s*\/\s*m|meters?|m)\b/g,
			" ",
		)
		.replace(/\s+/g, " ")
		.trim();
	return parseNumberBody(unitStripped, true);
}

function parseNumberBody(unitStripped: string, allowEmbedded: boolean): number | null {
	if (!unitStripped) return null;
	if (unitStripped === "half" || unitStripped === "one half") return 0.5;
	if (unitStripped === "quarter" || unitStripped === "one quarter") return 0.25;

	let sign = 1;
	let body = unitStripped;
	if (/^(?:negative|minus)\s+/.test(body)) {
		sign = -1;
		body = body.replace(/^(?:negative|minus)\s+/, "").trim();
	} else if (/^plus\s+/.test(body)) {
		body = body.replace(/^plus\s+/, "").trim();
	}

	const directMatch = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))$/.exec(body);
	if (directMatch) {
		const val = Number(directMatch[1]);
		return Number.isFinite(val) ? sign * val : null;
	}

	// Spoken decimals like "one point five" or "point two five"
	if (/\bpoint\b/.test(body)) {
		if (body.split(/\bpoint\b/).length !== 2) return null;
		const [wholePart = "", fracPart = ""] = body.split(/\bpoint\b/, 2);
		const wholeTokens = wholePart.trim().split(" ").filter(Boolean);
		const fracTokens = fracPart.trim().split(" ").filter(Boolean);
		if (fracTokens.length === 0) return null;

		const wholeVal = wholeTokens.length === 0 ? 0 : parseWordInteger(wholeTokens);
		if (wholeVal === null) return null;

		let fracDigits = "";
		for (const tok of fracTokens) {
			if (/^\d+$/.test(tok)) {
				fracDigits += tok;
			} else if (Object.hasOwn(SMALL_NUMBERS, tok) && SMALL_NUMBERS[tok]! < 10) {
				fracDigits += String(SMALL_NUMBERS[tok]!);
			} else {
				const compound = parseWordInteger([tok]);
				if (compound === null) return null;
				fracDigits += String(compound);
			}
		}
		const val = Number(`${wholeVal}.${fracDigits}`);
		return Number.isFinite(val) ? sign * val : null;
	}

	const intVal = parseWordInteger(body.split(" ").filter(Boolean));
	if (intVal !== null) return sign * intVal;

	if (!allowEmbedded) return null;
	// Fallback: find an explicit numeric literal inside the slice
	const embedded = /(-?\d+(?:\.\d+)?)/.exec(body);
	if (embedded) {
		const val = Number(embedded[1]);
		return Number.isFinite(val) ? sign * val : null;
	}
	return null;
}

export type LabVoiceIntent =
	| { type: "switchLab"; lab: LabId }
	| { type: "cycleLab"; delta: 1 | -1 }
	| { type: "play" }
	| { type: "pause" }
	| { type: "resetTime" }
	| { type: "resetLab" }
	| { type: "stepTime"; delta: number }
	| { type: "setTime"; time: number }
	| { type: "jumpMilestone" | "midpoint" }
	| { type: "setParam"; lab: LabId; key: string; value: number }
	| { type: "adjustParam"; lab: LabId; key: string; mode: "add" | "mul"; amount: number }
	| { type: "toggleVectors"; value?: boolean }
	| { type: "toggleComponents"; value?: boolean }
	| { type: "predict"; choice: ChoiceKey }
	| { type: "reveal" }
	| { type: "predictAndReveal"; choice: ChoiceKey }
	| { type: "cycleChallenge"; delta: 1 | -1 }
	| { type: "insert"; kind: InsertKind }
	| { type: "toggleHelp"; value?: boolean }
	| { type: "unknown"; raw: string };

interface ParamAlias {
	lab: LabId;
	key: string;
	pattern: RegExp;
	negateIfPositive?: boolean;
}

function parseParamNumber(raw: string, alias: ParamAlias) {
	if (alias.lab !== "forces") return parseSpokenNumber(raw);
	// Keep N, kg and a dimensionless coefficient distinct. Do not fish a
	// number out of an incompatible unit or a second instruction.
	let value = raw.replace(/[−–—]/g, "-").replace(/([a-z])-([a-z])/g, "$1 $2");
	if (alias.key === "push") value = value.replace(/(?:\bnewtons?|\bn|(?<=\d)n)$/, "");
	if (alias.key === "mass") value = value.replace(/(?:\bkilograms?|\bkg|(?<=\d)kg)$/, "");
	return parseNumberBody(value.trim(), false);
}

const PARAM_ALIASES: readonly ParamAlias[] = [
	// Puck
	{ lab: "puck", key: "speed", pattern: /\b(?:initial\s+speed|launch\s+speed|speed|v\s*0|v\s*zero|v\s*not)\b/ },
	{ lab: "puck", key: "angleDeg", pattern: /\b(?:launch\s+angle|angle|theta|direction)\b/ },
	{ lab: "puck", key: "ax", pattern: /\b(?:horizontal\s+acceleration|accel(?:eration)?\s*x|a\s*x|a\s*sub\s*x)\b/ },
	{ lab: "puck", key: "ay", pattern: /\b(?:vertical\s+acceleration|accel(?:eration)?\s*y|a\s*y|a\s*sub\s*y)\b/ },
	{ lab: "puck", key: "ay", pattern: /\bgravity\b/, negateIfPositive: true },
	// Spring
	{ lab: "spring", key: "k", pattern: /\b(?:spring\s+constant|stiffness|k)\b/ },
	{ lab: "spring", key: "amplitude", pattern: /\b(?:initial\s+stretch|stretch|amplitude|displacement)\b/ },
	{ lab: "spring", key: "damping", pattern: /\b(?:damping|friction|drag|b)\b/ },
	{ lab: "spring", key: "mass", pattern: /\b(?:block\s+mass|mass|m)\b/ },
	// Carts (specific cart A/B must precede generic checks)
	{ lab: "carts", key: "massA", pattern: /\b(?:cart\s*a\s*mass|mass\s*(?:of\s*)?(?:cart\s*)?a|m\s*a)\b/ },
	{ lab: "carts", key: "massB", pattern: /\b(?:cart\s*b\s*mass|mass\s*(?:of\s*)?(?:cart\s*)?b|m\s*b)\b/ },
	{ lab: "carts", key: "velA", pattern: /\b(?:cart\s*a\s*(?:velocity|speed)|(?:velocity|speed)\s*(?:of\s*)?(?:cart\s*)?a|v\s*a(?:\s*0)?)\b/ },
	{ lab: "carts", key: "velB", pattern: /\b(?:cart\s*b\s*(?:velocity|speed)|(?:velocity|speed)\s*(?:of\s*)?(?:cart\s*)?b|v\s*b(?:\s*0)?)\b/ },
	{ lab: "carts", key: "restitution", pattern: /\b(?:elasticity|restitution|bounciness|e)\b/ },
	// Forces. The active lab wins for "mass" and "friction".
	{ lab: "forces", key: "push", pattern: /^(?:push|(?:applied |horizontal )?force)$/ },
	{ lab: "forces", key: "mass", pattern: /^(?:(?:block |crate )?mass|m)$/ },
	{ lab: "forces", key: "friction", pattern: /^(?:(?:coefficient of )?(?:static )?friction(?: coefficient)?|mu(?: s)?|μₛ?)$/ },
];

function findParamAlias(phrase: string, activeLab: LabId): ParamAlias | null {
	// Prefer active lab matches first so ambiguous names (like "mass" or "speed") bind naturally.
	for (const alias of PARAM_ALIASES) {
		if (alias.lab === activeLab && alias.pattern.test(phrase)) return alias;
	}
	for (const alias of PARAM_ALIASES) {
		if (alias.pattern.test(phrase)) return alias;
	}
	return null;
}

function parseChoiceFromPhrase(raw: string): ChoiceKey | null {
	const t = raw.trim().toLowerCase().replace(/[.!?]+$/, "");
	if (/^(?:a|ay|first|1|option\s+a|choice\s+a|first\s+option)$/.test(t)) return "A";
	if (/^(?:b|be|bee|second|2|option\s+b|choice\s+b|second\s+option)$/.test(t)) return "B";
	if (/^(?:c|see|sea|third|3|option\s+c|choice\s+c|third\s+option)$/.test(t)) return "C";
	return null;
}

export function parseLabVoiceCommand(rawText: string, activeLab: LabId): LabVoiceIntent {
	const normalized = rawText
		.trim()
		.toLowerCase()
		.replace(/[’‘']/g, "'")
		.replace(/[.,!?]+$/g, "")
		.replace(/\s+/g, " ")
		.trim();

	if (!normalized) return { type: "unknown", raw: rawText };

	if (/^(?:(?:switch to|open|start|show|use) )?(?:the )?(?:forces?|friction|free[- ]body(?: diagram)?)(?: lab)?$/.test(normalized)) {
		return { type: "switchLab", lab: "forces" };
	}
	if (activeLab === "forces") {
		if (/^(?:(?:jump|go) to (?:the )?)?release$/.test(normalized)) return { type: "jumpMilestone" };
		if (/^(?:jump|go) to (?:the )?push$/.test(normalized)) return { type: "setTime", time: PUSH_START };
		if (/^(?:no friction|frictionless|zero friction)$/.test(normalized)) {
			return { type: "setParam", lab: "forces", key: "friction", value: 0 };
		}
		const prediction = /^(?:(?:predict|choose|pick) )?(left|right|0|zero(?: net force)?|balanced)( and reveal)?$/.exec(normalized);
		if (prediction) {
			const choice = prediction[1] === "left" ? "A" : prediction[1] === "right" ? "C" : "B";
			return { type: prediction[2] ? "predictAndReveal" : "predict", choice };
		}
	}

	// Help / commands guide
	if (/^(?:hide|close)\s+(?:commands|voice commands|help|phrases|guide)$/.test(normalized)) {
		return { type: "toggleHelp", value: false };
	}
	if (/^(?:show\s+)?(?:commands|help|voice\s+commands|phrases|guide|voice help|what can i say)$/.test(normalized)) {
		return { type: "toggleHelp", value: true };
	}

	// A negative request or a sentence mentioning an insert must never write.
	const insert = /^(?:please )?(?:insert|add|send|log|put|copy) (?:(?:the|this|my|current|live|lab) ){0,2}(formula|equations?|results?|math|summary|state|reading|data|values?)(?: (?:to|in|into|on) (?:the |my )?notebook)?(?: please)?$/.exec(normalized);
	if (insert) return { type: "insert", kind: /^(?:formula|equations?)$/.test(insert[1]!) ? "formula" : "result" };
	if (/^(?:insert|(?:insert|add|send|log|put|copy) (?:this |it )?(?:to|into|in) (?:my |the )?notebook)$/.test(normalized)) {
		return { type: "insert", kind: "result" };
	}
	if (normalized === "formula") return { type: "insert", kind: "formula" };

	// Prediction + reveal combined ("predict A and reveal", "check A")
	const predReveal = /^(?:predict|choose|pick|check|reveal)\s+(a|b|c|ay|be|bee|see|sea|first|second|third)(?:\s+(?:and\s+)?(?:reveal|check|verify))?$/.exec(
		normalized,
	);
	if (predReveal) {
		const choice = parseChoiceFromPhrase(predReveal[1]!);
		if (choice) {
			if (/\b(?:reveal|check|verify)\b/.test(normalized)) {
				return { type: "predictAndReveal", choice };
			}
			return { type: "predict", choice };
		}
	}

	// Standalone prediction ("predict option B", "choose second option", bare "A"/"B"/"C")
	const predMatch = /^(?:predict|choose|pick|select|answer|option|choice)\s+(.+)$/.exec(normalized);
	if (predMatch) {
		const choice = parseChoiceFromPhrase(predMatch[1]!);
		if (choice) return { type: "predict", choice };
	}
	const bareChoice = parseChoiceFromPhrase(normalized);
	if (bareChoice) return { type: "predict", choice: bareChoice };

	// Reveal / check prediction
	if (/^(?:check|reveal|verify|check\s+prediction|reveal\s+answer|show\s+answer|check\s+answer)$/.test(normalized)) {
		return { type: "reveal" };
	}

	// Cycle challenges
	if (/^(?:next\s+(?:challenge|question|prediction)|another\s+challenge)$/.test(normalized)) {
		return { type: "cycleChallenge", delta: 1 };
	}
	if (/^(?:previous|prev|back)\s+(?:challenge|question|prediction)$/.test(normalized)) {
		return { type: "cycleChallenge", delta: -1 };
	}

	// A spoken event belongs to its own experiment. Never take a request
	// for a collision as permission to jump a spring to equilibrium.
	const jump = /^(?:please )?(?:(?:jump|go|scrub|skip) (?:to )?(?:the )?)?(peak|apex|top|equilibrium|center|impact|collision|midpoint)(?: please)?$/.exec(normalized);
	if (jump && !(normalized === "collision" && activeLab !== "carts")) {
		const event = jump[1]!;
		if (event === "midpoint") return { type: "midpoint" };
		const lab = /^(peak|apex|top)$/.test(event) ? "puck" :
			/^(equilibrium|center)$/.test(event) ? "spring" : "carts";
		return lab === activeLab ? { type:"jumpMilestone" } : { type:"unknown", raw:rawText };
	}

	// Lab switching
	if (/^(?:next\s+(?:lab|experiment))$/.test(normalized)) return { type: "cycleLab", delta: 1 };
	if (/^(?:previous|prev)\s+(?:lab|experiment)$/.test(normalized)) return { type: "cycleLab", delta: -1 };
	if (/^(?:(?:switch\s+to|open|show|use)\s+)?(?:the\s+)?(?:2d\s+)?(?:air\s+table\s+)?(?:puck|kinematics)(?:\s+lab)?$/.test(normalized)) {
		return { type: "switchLab", lab: "puck" };
	}
	if (/^(?:(?:switch\s+to|open|show|use)\s+)?(?:the\s+)?(?:harmonic\s+)?(?:spring|oscillator|energy)(?:\s+lab)?$/.test(normalized)) {
		return { type: "switchLab", lab: "spring" };
	}
	if (/^(?:(?:switch\s+to|open|show|use)\s+)?(?:the\s+)?(?:momentum\s+)?(?:carts?|collisions?|momentum)(?:\s+lab)?$/.test(normalized)) {
		return { type: "switchLab", lab: "carts" };
	}

	// Quick physics presets by voice
	if (/^(?:make\s+it\s+)?(?:perfectly\s+)?elastic(?:\s+collision)?$/.test(normalized)) {
		return { type: "setParam", lab: "carts", key: "restitution", value: 1 };
	}
	if (/^(?:make\s+it\s+)?(?:perfectly\s+)?(?:inelastic|sticky|stick\s+together)(?:\s+collision)?$/.test(normalized)) {
		return { type: "setParam", lab: "carts", key: "restitution", value: 0 };
	}
	if (/^(?:undamped|no\s+damping|zero\s+damping)$/.test(normalized)) {
		return { type: "setParam", lab: "spring", key: "damping", value: 0 };
	}

	// Display toggles
	if (/^(?:show|enable)\s+components$/.test(normalized)) return { type: "toggleComponents", value: true };
	if (/^(?:hide|disable)\s+components$/.test(normalized)) return { type: "toggleComponents", value: false };
	if (/^(?:toggle\s+)?components$/.test(normalized)) return { type: "toggleComponents" };
	if (/^(?:show|enable)\s+vectors$/.test(normalized)) return { type: "toggleVectors", value: true };
	if (/^(?:hide|disable)\s+vectors$/.test(normalized)) return { type: "toggleVectors", value: false };
	if (/^(?:toggle\s+)?vectors$/.test(normalized)) return { type: "toggleVectors" };

	// Playback & reset
	if (/^(?:play|run|start|go|resume|simulate)$/.test(normalized)) return { type: "play" };
	if (/^(?:pause|stop|freeze|hold)$/.test(normalized)) return { type: "pause" };
	if (/^(?:reset\s+(?:lab|all|parameters|defaults)|defaults)$/.test(normalized)) return { type: "resetLab" };
	if (/^(?:reset|restart|start\s+over|zero\s+time)$/.test(normalized)) return { type: "resetTime" };

	// Step forward / backward
	const stepBackMatch = /^(?:step\s+back|rewind|back)(?:\s+(?:by\s+)?(.+))?$/.exec(normalized);
	if (stepBackMatch) {
		const amount = stepBackMatch[1] ? parseSpokenNumber(stepBackMatch[1]) : 0.25;
		if (amount !== null && amount > 0) return { type: "stepTime", delta: -amount };
	}
	const stepFwdMatch = /^(?:step(?:\s+forward)?|advance|forward|next\s+frame)(?:\s+(?:by\s+)?(.+))?$/.exec(normalized);
	if (stepFwdMatch) {
		const amount = stepFwdMatch[1] ? parseSpokenNumber(stepFwdMatch[1]) : 0.25;
		if (amount !== null && amount > 0) return { type: "stepTime", delta: amount };
	}

	// Direct time scrub ("set time to 1.5", "time 2 seconds", "scrub to 0.8")
	const timeMatch = /^(?:(?:set|scrub|jump|go)\s+)?(?:time|t)(?:\s+(?:to|equals|is|=))?\s+(.+)$/.exec(normalized) ??
		/^(?:scrub|jump)\s+to\s+(.+)$/.exec(normalized);
	if (timeMatch) {
		const val = parseSpokenNumber(timeMatch[1]!);
		if (val !== null) return { type: "setTime", time: val };
	}

	// Relative variable adjustments ("double mass", "halve stiffness", "increase angle by 15", "decrease speed")
	const mulMatch = /^(double|halve|half)\s+(?:the\s+)?(.+)$/.exec(normalized);
	if (mulMatch) {
		const alias = findParamAlias(mulMatch[2]!, activeLab);
		if (alias) {
			return {
				type: "adjustParam",
				lab: alias.lab,
				key: alias.key,
				mode: "mul",
				amount: mulMatch[1] === "double" ? 2 : 0.5,
			};
		}
	}

	const incMatch = /^(increase|raise|bump|decrease|lower|reduce)\s+(?:the\s+)?(.+?)(?:\s+by\s+(.+))?$/.exec(normalized);
	if (incMatch) {
		const alias = findParamAlias(incMatch[2]!, activeLab);
		if (alias) {
			const dir = /^(?:increase|raise|bump)$/.test(incMatch[1]!) ? 1 : -1;
			const spec = getParamSpec(alias.lab, alias.key);
			const rawAmount = incMatch[3] ? parseParamNumber(incMatch[3], alias) : spec ? spec.step * 2 : 1;
			if (rawAmount !== null) {
				return {
					type: "adjustParam",
					lab: alias.lab,
					key: alias.key,
					mode: "add",
					amount: dir * Math.abs(rawAmount),
				};
			}
		}
	}

	// Explicit variable assignment ("set angle to 60", "mass is 4 kg", "ay -9.8", "cart a velocity 5")
	const setMatch =
		/^(?:(?:set|change|make)\s+)?(?:the\s+)?(.+?)\s+(?:to|equals|equal\s+to|is|=)\s+(.+)$/.exec(normalized) ??
		/^(?:set|change)?\s*(.+?)\s+(-?\d+(?:\.\d+)?(?:\s*[a-z/°²^2]+)?|(?:negative|minus)\s+.+|(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|point|half|quarter)\b.*)$/.exec(
			normalized,
		);
	if (setMatch) {
		const alias = findParamAlias(setMatch[1]!, activeLab);
		if (alias) {
			const parsed = parseParamNumber(setMatch[2]!, alias);
			if (parsed !== null) {
				const value = alias.negateIfPositive && parsed > 0 ? -parsed : parsed;
				return { type: "setParam", lab: alias.lab, key: alias.key, value };
			}
		}
	}

	return { type: "unknown", raw: rawText };
}

export function getParamSpecsForLab(lab: LabId): readonly ParamSpec[] {
	if (lab === "puck") return PUCK_PARAM_SPECS;
	if (lab === "spring") return SPRING_PARAM_SPECS;
	if (lab === "forces") return FORCE_PARAM_SPECS;
	return CARTS_PARAM_SPECS;
}

export function getParamSpec(lab: LabId, key: string): ParamSpec | undefined {
	return getParamSpecsForLab(lab).find((s) => s.key === key);
}

// Both answers depend on the setup. Keep earned badges, but never grade a
// prediction made for a different trial. A time scrub alone changes no inputs.
function freshForceTrial(state: LabState, forces: ForceParams): LabState {
	const records = { ...state.records };
	for (const { id } of getLabChallenges("forces")) {
		records[id] = { selected: null, revealed: false, correct: null, earned: !!records[id]?.earned };
	}
	return { ...state, records, forces };
}

export function updateLabParam(state: LabState, lab: LabId, key: string, rawValue: number): {
	state: LabState;
	spec?: ParamSpec;
	value?: number;
} {
	const spec = getParamSpec(lab, key);
	if (!spec) return { state };
	const precision = lab === "forces" ? spec.decimals : Math.max(spec.decimals, 2);
	const clamped = roundTo(clamp(rawValue, spec.min, spec.max), precision);
	let next: LabState = { ...state, activeLab: lab, playing: false, [lab]: { ...state[lab], [key]: clamped } };
	if (lab === "forces" && clamped !== getParamValue(state, lab, key)) {
		next = freshForceTrial(next, next.forces);
	}

	const horizon = getLabHorizon(next);
	return {
		state: { ...next, time: clamp(next.time, 0, horizon) },
		spec,
		value: clamped,
	};
}

export function getParamValue(state: LabState, lab: LabId, key: string): number | undefined {
	if (lab === "puck") return state.puck[key as keyof PuckParams];
	if (lab === "spring") return state.spring[key as keyof SpringParams];
	if (lab === "forces") return state.forces[key as keyof ForceParams];
	return state.carts[key as keyof CartsParams];
}

export interface LabTransition {
	state: LabState;
	feedback: string;
	matched: boolean;
	earned?: { id: string; points: number };
	insertLine?: string;
}

export function selectPrediction(state: LabState, choice: ChoiceKey): LabTransition {
	const challenge = getActiveChallenge(state);
	const current = state.records[challenge.id] ?? {
		selected: null,
		revealed: false,
		correct: null,
		earned: false,
	};
	if (current.revealed) {
		return {
			state,
			feedback: `Already revealed — say "next challenge" to try another.`,
			matched: true,
		};
	}
	return {
		state: {
			...state,
			records: {
				...state.records,
				[challenge.id]: { ...current, selected: choice },
			},
		},
		feedback: `Prediction ${choice} selected. Say "reveal" or press Check to test it.`,
		matched: true,
	};
}

export function revealPrediction(state: LabState): LabTransition {
	const challenge = getActiveChallenge(state);
	const current = state.records[challenge.id] ?? {
		selected: null,
		revealed: false,
		correct: null,
		earned: false,
	};
	if (!current.selected) {
		return {
			state,
			feedback: `Make a prediction first — choose A, B, or C before revealing.`,
			matched: true,
		};
	}
	const isCorrect = current.selected === challenge.correctKey;
	const newlyEarned = isCorrect && !current.earned;
	const proveT = clamp(challenge.proveTime(state), 0, getLabHorizon(state));

	const nextState: LabState = {
		...state,
		playing: false,
		time: proveT,
		records: {
			...state.records,
			[challenge.id]: {
				selected: current.selected,
				revealed: true,
				correct: isCorrect,
				earned: current.earned || isCorrect,
			},
		},
	};

	return {
		state: nextState,
		feedback: isCorrect
			? `Spot on (${challenge.correctKey})! ${newlyEarned ? `${challenge.points} pts this try` : "Already earned"} — scrubbed to t = ${fmtNum(proveT)} s.`
			: `You picked ${current.selected}. The answer is ${challenge.correctKey}. Check the explanation against the current settings.`,
		matched: true,
		earned: newlyEarned ? { id: challenge.id, points: challenge.points } : undefined,
	};
}

export function applyLabVoiceCommand(state: LabState, rawText: string): LabTransition {
	const intent = parseLabVoiceCommand(rawText, state.activeLab);

	switch (intent.type) {
		case "switchLab": {
			const next: LabState = { ...state, activeLab: intent.lab, playing: false, time: 0 };
			return { state: next, feedback: `Switched to ${LAB_META[intent.lab].label}.`, matched: true };
		}
		case "cycleLab": {
			const idx = LAB_ORDER.indexOf(state.activeLab);
			const nextLab = LAB_ORDER[(idx + intent.delta + LAB_ORDER.length) % LAB_ORDER.length]!;
			const next: LabState = { ...state, activeLab: nextLab, playing: false, time: 0 };
			return { state: next, feedback: `Switched to ${LAB_META[nextLab].label}.`, matched: true };
		}
		case "play": {
			const horizon = getLabHorizon(state);
			const startT = state.time >= horizon - 0.01 ? 0 : state.time;
			return {
				state: { ...state, playing: true, time: startT },
				feedback: `Playing ${LAB_META[state.activeLab].shortLabel}.`,
				matched: true,
			};
		}
		case "pause":
			return {
				state: { ...state, playing: false },
				feedback: `Paused at t = ${fmtNum(state.time)} s.`,
				matched: true,
			};
		case "resetTime":
			return {
				state: { ...state, playing: false, time: 0 },
				feedback: "Reset time to 0.00 s.",
				matched: true,
			};
		case "resetLab": {
			const next: LabState = {
				...(state.activeLab === "forces" ? freshForceTrial(state, { ...DEFAULT_FORCE_PARAMS }) : state),
				playing: false,
				time: 0,
				puck: state.activeLab === "puck" ? { ...DEFAULT_PUCK_PARAMS } : state.puck,
				spring: state.activeLab === "spring" ? { ...DEFAULT_SPRING_PARAMS } : state.spring,
				carts: state.activeLab === "carts" ? { ...DEFAULT_CARTS_PARAMS } : state.carts,
			};
			return {
				state: next,
				feedback: `Reset ${LAB_META[state.activeLab].shortLabel} parameters to defaults.`,
				matched: true,
			};
		}
		case "stepTime": {
			const horizon = getLabHorizon(state);
			const nextTime = roundTo(clamp(state.time + intent.delta, 0, horizon), 2);
			return {
				state: { ...state, playing: false, time: nextTime },
				feedback: `Time set to ${fmtNum(nextTime)} s.`,
				matched: true,
			};
		}
		case "setTime": {
			const horizon = getLabHorizon(state);
			const nextTime = roundTo(clamp(intent.time, 0, horizon), 2);
			return {
				state: { ...state, playing: false, time: nextTime },
				feedback: `Scrubbed to t = ${fmtNum(nextTime)} s.`,
				matched: true,
			};
		}
		case "midpoint": {
			const time = roundTo(getLabHorizon(state) / 2, 2);
			return {state:{...state,playing:false,time}, feedback:"Jumped to midpoint at " + fmtNum(time) + " s.", matched:true};
		}
		case "jumpMilestone": {
			const { time, label } = getMilestoneTime(state);
			if (label === "midpoint") return { state, feedback: trialNote(state), matched: true };
			return {
				state: { ...state, playing: false, time },
				feedback: `Jumped to ${label} (t = ${fmtNum(time)} s).`,
				matched: true,
			};
		}
		case "setParam": {
			const updated = updateLabParam(state, intent.lab, intent.key, intent.value);
			if (!updated.spec || updated.value === undefined) {
				return { state, feedback: `Unknown variable.`, matched: false };
			}
			const unit = updated.spec.unit ? ` ${updated.spec.unit}` : "";
			return {
				state: updated.state,
				feedback: `Set ${updated.spec.label} (${updated.spec.symbol}) = ${fmtNum(updated.value, updated.spec.decimals)}${unit}.`,
				matched: true,
			};
		}
		case "adjustParam": {
			const current = getParamValue(state, intent.lab, intent.key);
			if (current === undefined) {
				return { state, feedback: `Unknown variable.`, matched: false };
			}
			const target = intent.mode === "mul" ? current * intent.amount : current + intent.amount;
			const updated = updateLabParam(state, intent.lab, intent.key, target);
			if (!updated.spec || updated.value === undefined) {
				return { state, feedback: `Unknown variable.`, matched: false };
			}
			const unit = updated.spec.unit ? ` ${updated.spec.unit}` : "";
			return {
				state: updated.state,
				feedback: `Updated ${updated.spec.label} (${updated.spec.symbol}) = ${fmtNum(updated.value, updated.spec.decimals)}${unit}.`,
				matched: true,
			};
		}
		case "toggleVectors": {
			const nextVal = intent.value ?? !state.showVectors;
			return {
				state: { ...state, showVectors: nextVal },
				feedback: nextVal ? (state.activeLab === "forces" ? "Force arrows shown." : "Velocity & acceleration vectors shown.") : "Vectors hidden.",
				matched: true,
			};
		}
		case "toggleComponents": {
			const nextVal = intent.value ?? !state.showComponents;
			return {
				state: { ...state, showComponents: nextVal },
				feedback: nextVal ? "Velocity components (vₓ, vᵧ) shown." : "Velocity components hidden.",
				matched: true,
			};
		}
		case "predict":
			return selectPrediction(state, intent.choice);
		case "reveal":
			return revealPrediction(state);
		case "predictAndReveal": {
			const picked = selectPrediction(state, intent.choice);
			return revealPrediction(picked.state);
		}
		case "cycleChallenge": {
			const list = getLabChallenges(state.activeLab);
			const cur = state.challengeIndex[state.activeLab] ?? 0;
			const nextIdx = (cur + intent.delta + list.length) % list.length;
			const nextState: LabState = {
				...state,
				challengeIndex: { ...state.challengeIndex, [state.activeLab]: nextIdx },
			};
			const nextChallenge = getActiveChallenge(nextState);
			return {
				state: nextState,
				feedback: `Challenge ${nextIdx + 1}/${list.length}: ${nextChallenge.title}.`,
				matched: true,
			};
		}
		case "insert": {
			const line = formatNotebookLine(state, intent.kind);
			return {
				state,
				feedback:
					intent.kind === "formula"
						? "Inserted governing formula into notebook."
						: "Inserted live reading into notebook.",
				matched: true,
				insertLine: line,
			};
		}
		case "toggleHelp": {
			const nextVal = intent.value ?? !state.showHelp;
			return {
				state: { ...state, showHelp: nextVal },
				feedback: nextVal ? "Showing voice phrases." : "Hid voice phrases.",
				matched: true,
			};
		}
		case "unknown":
			return {
				state,
				feedback: state.activeLab === "forces"
					? 'Try “set push to 30 newtons”, “set friction to 0.5”, “predict right” or “jump to release”.'
					: 'Try “play”, “jump to ' + getMilestoneTime(state).label + '”, “predict A”, “reveal” or “insert result”.',
				matched: false,
			};
	}
}
