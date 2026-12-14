// A crate starts at rest on a level floor. Right is positive. Times are
// absolute so scrubbing backwards and stepping across release give the same
// state as playback. The short lead-in lets the learner predict from rest.
export const PUSH_START = 0.5;
export const RELEASE = 1.5;
export const FORCE_HORIZON = 4;
export const GRAVITY = 9.8;
export const SLIDING_RATIO = 0.8; // An illustrative material pair, not a universal law.

export interface ForceParams {
	mass: number; // kg
	push: number; // signed N
	friction: number; // coefficient of static friction (dimensionless)
}

export const DEFAULT_FORCE_PARAMS: ForceParams = { mass: 5, push: 30, friction: 0.5 };

export function solveForceState(params: ForceParams, rawT: number) {
	const { mass, push, friction } = params;
	const t = Number.isFinite(rawT) ? Math.min(FORCE_HORIZON, Math.max(0, rawT)) : 0;
	const normal = mass * GRAVITY;
	const staticLimit = normal * friction;
	const kinetic = staticLimit * SLIDING_RATIO;
	// At equality static friction can still hold. Allow for decimal slider
	// values such as 0.7 * 9.8 * 5 landing just below the applied force.
	const breaksFree = Math.abs(push) > staticLimit + 1e-10;
	const direction = Math.sign(push);
	const driveAccel = breaksFree ? (Math.abs(push) - kinetic) / mass : 0;
	const brakeAccel = kinetic / mass;
	const duration = RELEASE - PUSH_START;
	const releaseSpeed = driveAccel * duration;
	const stopTime = breaksFree && kinetic > 0 ? RELEASE + releaseSpeed / brakeAccel : null;

	const ready = t < PUSH_START;
	const pushing = !ready && t < RELEASE;
	const stopped = stopTime !== null && t >= stopTime;
	const sliding = !ready && breaksFree && !stopped;
	const applied = pushing ? push : 0;
	const frictionX = sliding ? -direction * kinetic : -applied;
	const net = applied + frictionX;

	// Integrate each constant-acceleration segment only up to its boundary.
	// In particular friction cannot reverse the crate once it comes to rest.
	const driven = Math.max(0, Math.min(t, RELEASE) - PUSH_START);
	const free = breaksFree ? Math.max(0, Math.min(t, stopTime ?? t) - RELEASE) : 0;
	const distance = 0.5 * driveAccel * driven ** 2 + releaseSpeed * free - 0.5 * brakeAccel * free ** 2;
	const speed = sliding ? Math.max(0, driveAccel * driven - brakeAccel * free) : 0;
	return {
		t, normal, weight: -normal, staticLimit, kinetic, applied, frictionX: frictionX || 0,
		net, acceleration: net / mass, velocity: direction * speed || 0, position: direction * distance || 0,
		ready, pushing, sliding, stopTime,
	};
}

export type ForceState = ReturnType<typeof solveForceState>;

export function horizontalForce(force: number) {
	return force === 0 ? "0 N" : `${Math.abs(force).toFixed(2)} N ${force < 0 ? "left" : "right"}`;
}
