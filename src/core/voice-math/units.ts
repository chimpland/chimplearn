import type { Dimension, Quantity, UnitSpec } from "./types.ts";

export function dim(partial: Partial<Dimension> = {}): Dimension {
	return {
		m: partial.m ?? 0,
		kg: partial.kg ?? 0,
		s: partial.s ?? 0,
		A: partial.A ?? 0,
		K: partial.K ?? 0,
		mol: partial.mol ?? 0,
	};
}

export const DIM_NONE = dim();
export const DIM_LENGTH = dim({ m: 1 });
export const DIM_MASS = dim({ kg: 1 });
export const DIM_TIME = dim({ s: 1 });
export const DIM_CURRENT = dim({ A: 1 });
export const DIM_TEMP = dim({ K: 1 });
export const DIM_AMOUNT = dim({ mol: 1 });

export const DIM_AREA = dim({ m: 2 });
export const DIM_VOLUME = dim({ m: 3 });
export const DIM_VELOCITY = dim({ m: 1, s: -1 });
export const DIM_ACCEL = dim({ m: 1, s: -2 });
export const DIM_FORCE = dim({ kg: 1, m: 1, s: -2 });
export const DIM_ENERGY = dim({ kg: 1, m: 2, s: -2 });
export const DIM_POWER = dim({ kg: 1, m: 2, s: -3 });
export const DIM_MOMENTUM = dim({ kg: 1, m: 1, s: -1 });
export const DIM_PRESSURE = dim({ kg: 1, m: -1, s: -2 });
export const DIM_FREQUENCY = dim({ s: -1 });
export const DIM_CHARGE = dim({ A: 1, s: 1 });
export const DIM_VOLTAGE = dim({ kg: 1, m: 2, s: -3, A: -1 });
export const DIM_RESISTANCE = dim({ kg: 1, m: 2, s: -3, A: -2 });
export const DIM_DENSITY = dim({ kg: 1, m: -3 });
export const DIM_SPRING = dim({ kg: 1, s: -2 });

export function sameDimension(a: Dimension, b: Dimension): boolean {
	return a.m === b.m && a.kg === b.kg && a.s === b.s && a.A === b.A && a.K === b.K && a.mol === b.mol;
}

export function isDimensionless(d: Dimension): boolean {
	return d.m === 0 && d.kg === 0 && d.s === 0 && d.A === 0 && d.K === 0 && d.mol === 0;
}

export function mulDimension(a: Dimension, b: Dimension): Dimension {
	return {
		m: a.m + b.m,
		kg: a.kg + b.kg,
		s: a.s + b.s,
		A: a.A + b.A,
		K: a.K + b.K,
		mol: a.mol + b.mol,
	};
}

export function divDimension(a: Dimension, b: Dimension): Dimension {
	return {
		m: a.m - b.m,
		kg: a.kg - b.kg,
		s: a.s - b.s,
		A: a.A - b.A,
		K: a.K - b.K,
		mol: a.mol - b.mol,
	};
}

export function powDimension(d: Dimension, exp: number): Dimension | null {
	if (isDimensionless(d)) return DIM_NONE;
	if (!Number.isInteger(exp)) return null;
	return {
		m: d.m * exp,
		kg: d.kg * exp,
		s: d.s * exp,
		A: d.A * exp,
		K: d.K * exp,
		mol: d.mol * exp,
	};
}

export function rootDimension(d: Dimension, degree: number): Dimension | null {
	if (isDimensionless(d)) return DIM_NONE;
	if (!Number.isInteger(degree) || degree <= 0) return null;
	const vals = [d.m, d.kg, d.s, d.A, d.K, d.mol];
	if (vals.some(v => v % degree !== 0)) return null;
	return {
		m: d.m / degree,
		kg: d.kg / degree,
		s: d.s / degree,
		A: d.A / degree,
		K: d.K / degree,
		mol: d.mol / degree,
	};
}

interface NamedUnitEntry {
	readonly spec: UnitSpec;
	readonly aliases: readonly string[];
	/** Single-letter case-sensitive symbol (e.g. "m", "s", "N") that requires variable disambiguation. */
	readonly singleLetter?: boolean;
}

const UNIT_ENTRIES: readonly NamedUnitEntry[] = [
	// Length
	{ spec: { toSI: 1, dim: DIM_LENGTH, latex: "\\text{m}" }, aliases: ["m", "meter", "meters", "metre", "metres"], singleLetter: true },
	{ spec: { toSI: 1000, dim: DIM_LENGTH, latex: "\\text{km}" }, aliases: ["km", "kilometer", "kilometers", "kilometre", "kilometres"] },
	{ spec: { toSI: 0.01, dim: DIM_LENGTH, latex: "\\text{cm}" }, aliases: ["cm", "centimeter", "centimeters", "centimetre", "centimetres"] },
	{ spec: { toSI: 0.001, dim: DIM_LENGTH, latex: "\\text{mm}" }, aliases: ["mm", "millimeter", "millimeters", "millimetre", "millimetres"] },
	{ spec: { toSI: 1e-6, dim: DIM_LENGTH, latex: "\\mu\\text{m}" }, aliases: ["um", "µm", "micrometer", "micrometers", "micron", "microns"] },
	{ spec: { toSI: 1e-9, dim: DIM_LENGTH, latex: "\\text{nm}" }, aliases: ["nm", "nanometer", "nanometers"] },
	{ spec: { toSI: 1609.344, dim: DIM_LENGTH, latex: "\\text{mi}" }, aliases: ["mi", "mile", "miles"] },
	{ spec: { toSI: 0.3048, dim: DIM_LENGTH, latex: "\\text{ft}" }, aliases: ["ft", "foot", "feet"] },
	{ spec: { toSI: 0.0254, dim: DIM_LENGTH, latex: "\\text{in}" }, aliases: ["in", "inch", "inches"] },

	// Mass
	{ spec: { toSI: 1, dim: DIM_MASS, latex: "\\text{kg}" }, aliases: ["kg", "kilogram", "kilograms", "kilo", "kilos"] },
	{ spec: { toSI: 0.001, dim: DIM_MASS, latex: "\\text{g}" }, aliases: ["g", "gram", "grams"], singleLetter: true },
	{ spec: { toSI: 1e-6, dim: DIM_MASS, latex: "\\text{mg}" }, aliases: ["mg", "milligram", "milligrams"] },
	{ spec: { toSI: 0.45359237, dim: DIM_MASS, latex: "\\text{lb}" }, aliases: ["lb", "lbs", "pound", "pounds"] },

	// Time
	{ spec: { toSI: 1, dim: DIM_TIME, latex: "\\text{s}" }, aliases: ["s", "sec", "secs", "second", "seconds"], singleLetter: true },
	{ spec: { toSI: 0.001, dim: DIM_TIME, latex: "\\text{ms}" }, aliases: ["ms", "millisecond", "milliseconds"] },
	{ spec: { toSI: 60, dim: DIM_TIME, latex: "\\text{min}" }, aliases: ["min", "mins", "minute", "minutes"] },
	{ spec: { toSI: 3600, dim: DIM_TIME, latex: "\\text{h}" }, aliases: ["h", "hr", "hrs", "hour", "hours"], singleLetter: true },
	{ spec: { toSI: 86400, dim: DIM_TIME, latex: "\\text{day}" }, aliases: ["day", "days"] },

	// Direct compound speed / acceleration shorthands
	{ spec: { toSI: 1, dim: DIM_VELOCITY, latex: "\\text{m/s}" }, aliases: ["mps"] },
	{ spec: { toSI: 1000 / 3600, dim: DIM_VELOCITY, latex: "\\text{km/h}" }, aliases: ["kph", "kmh"] },
	{ spec: { toSI: 1609.344 / 3600, dim: DIM_VELOCITY, latex: "\\text{mph}" }, aliases: ["mph"] },

	// Force
	{ spec: { toSI: 1, dim: DIM_FORCE, latex: "\\text{N}" }, aliases: ["N", "newton", "newtons"], singleLetter: true },
	{ spec: { toSI: 1000, dim: DIM_FORCE, latex: "\\text{kN}" }, aliases: ["kN", "kilonewton", "kilonewtons"] },
	{ spec: { toSI: 0.001, dim: DIM_FORCE, latex: "\\text{mN}" }, aliases: ["mN", "millinewton", "millinewtons"] },

	// Energy / Work
	{ spec: { toSI: 1, dim: DIM_ENERGY, latex: "\\text{J}" }, aliases: ["J", "joule", "joules"], singleLetter: true },
	{ spec: { toSI: 1000, dim: DIM_ENERGY, latex: "\\text{kJ}" }, aliases: ["kJ", "kilojoule", "kilojoules"] },
	{ spec: { toSI: 1e6, dim: DIM_ENERGY, latex: "\\text{MJ}" }, aliases: ["MJ", "megajoule", "megajoules"] },
	{ spec: { toSI: 1e-3, dim: DIM_ENERGY, latex: "\\text{mJ}" }, aliases: ["mJ", "millijoule", "millijoules"] },
	{ spec: { toSI: 1.602176634e-19, dim: DIM_ENERGY, latex: "\\text{eV}" }, aliases: ["eV", "electronvolt", "electronvolts"] },

	// Power
	{ spec: { toSI: 1, dim: DIM_POWER, latex: "\\text{W}" }, aliases: ["W", "watt", "watts"], singleLetter: true },
	{ spec: { toSI: 1000, dim: DIM_POWER, latex: "\\text{kW}" }, aliases: ["kW", "kilowatt", "kilowatts"] },
	{ spec: { toSI: 1e6, dim: DIM_POWER, latex: "\\text{MW}" }, aliases: ["MW", "megawatt", "megawatts"] },
	{ spec: { toSI: 1e-3, dim: DIM_POWER, latex: "\\text{mW}" }, aliases: ["mW", "milliwatt", "milliwatts"] },

	// Pressure
	{ spec: { toSI: 1, dim: DIM_PRESSURE, latex: "\\text{Pa}" }, aliases: ["Pa", "pascal", "pascals"] },
	{ spec: { toSI: 1000, dim: DIM_PRESSURE, latex: "\\text{kPa}" }, aliases: ["kPa", "kilopascal", "kilopascals"] },
	{ spec: { toSI: 101325, dim: DIM_PRESSURE, latex: "\\text{atm}" }, aliases: ["atm", "atmosphere", "atmospheres"] },

	// Frequency
	{ spec: { toSI: 1, dim: DIM_FREQUENCY, latex: "\\text{Hz}" }, aliases: ["Hz", "hz", "hertz"] },
	{ spec: { toSI: 1000, dim: DIM_FREQUENCY, latex: "\\text{kHz}" }, aliases: ["kHz", "khz", "kilohertz"] },
	{ spec: { toSI: 1e6, dim: DIM_FREQUENCY, latex: "\\text{MHz}" }, aliases: ["MHz", "mhz", "megahertz"] },

	// Electricity
	{ spec: { toSI: 1, dim: DIM_CHARGE, latex: "\\text{C}" }, aliases: ["C", "coulomb", "coulombs"], singleLetter: true },
	{ spec: { toSI: 1e-3, dim: DIM_CHARGE, latex: "\\text{mC}" }, aliases: ["mC", "millicoulomb", "millicoulombs"] },
	{ spec: { toSI: 1e-6, dim: DIM_CHARGE, latex: "\\mu\\text{C}" }, aliases: ["uC", "µC", "microcoulomb", "microcoulombs"] },
	{ spec: { toSI: 1, dim: DIM_CURRENT, latex: "\\text{A}" }, aliases: ["A", "amp", "amps", "ampere", "amperes"], singleLetter: true },
	{ spec: { toSI: 1e-3, dim: DIM_CURRENT, latex: "\\text{mA}" }, aliases: ["mA", "milliamp", "milliamps", "milliampere", "milliamperes"] },
	{ spec: { toSI: 1e6, dim: DIM_CURRENT, latex: "\\text{MA}" }, aliases: ["MA", "megaamp", "megaamps", "megaampere", "megaamperes"] },
	{ spec: { toSI: 1, dim: DIM_VOLTAGE, latex: "\\text{V}" }, aliases: ["V", "volt", "volts"], singleLetter: true },
	{ spec: { toSI: 1e-3, dim: DIM_VOLTAGE, latex: "\\text{mV}" }, aliases: ["mV", "millivolt", "millivolts"] },
	{ spec: { toSI: 1e6, dim: DIM_VOLTAGE, latex: "\\text{MV}" }, aliases: ["MV", "megavolt", "megavolts"] },
	{ spec: { toSI: 1000, dim: DIM_VOLTAGE, latex: "\\text{kV}" }, aliases: ["kV", "kilovolt", "kilovolts"] },
	{ spec: { toSI: 1, dim: DIM_RESISTANCE, latex: "\\Omega" }, aliases: ["Ω", "ohm", "ohms"] },
	{ spec: { toSI: 1000, dim: DIM_RESISTANCE, latex: "\\text{k}\\Omega" }, aliases: ["kΩ", "kilohm", "kilohms", "kiloohm", "kiloohms"] },

	// Temperature & Amount & Volume
	{ spec: { toSI: 1, dim: DIM_TEMP, latex: "\\text{K}" }, aliases: ["K", "kelvin", "kelvins"], singleLetter: true },
	{ spec: { toSI: 1, dim: DIM_AMOUNT, latex: "\\text{mol}" }, aliases: ["mol", "mole", "moles"] },
	{ spec: { toSI: 0.001, dim: DIM_VOLUME, latex: "\\text{L}" }, aliases: ["L", "liter", "liters", "litre", "litres"], singleLetter: true },
	{ spec: { toSI: 1e-6, dim: DIM_VOLUME, latex: "\\text{mL}" }, aliases: ["mL", "ml", "milliliter", "milliliters", "millilitre", "millilitres"] },

	// Angles (dimensionless with angle tag for trig conversion)
	{ spec: { toSI: 1, dim: DIM_NONE, latex: "^\\circ", angle: "deg" }, aliases: ["°", "deg", "degs", "degree", "degrees"] },
	{ spec: { toSI: 1, dim: DIM_NONE, latex: "\\text{rad}", angle: "rad" }, aliases: ["rad", "rads", "radian", "radians"] },
];

const EXACT_UNIT_MAP = new Map<string, UnitSpec>();
const LOWER_UNIT_MAP = new Map<string, UnitSpec>();
const SINGLE_LETTER_UNITS = new Set<string>();

for (const entry of UNIT_ENTRIES) {
	for (const alias of entry.aliases) {
		if (alias.length === 1) {
			EXACT_UNIT_MAP.set(alias, entry.spec);
			if (entry.singleLetter) SINGLE_LETTER_UNITS.add(alias);
		} else {
			EXACT_UNIT_MAP.set(alias, entry.spec);
			// Fold full words only. SI symbols such as mJ and MJ differ
			// by nine orders of magnitude.
			if ((alias.length > 3 || /^(?:ohm|rad|amp|deg|min|sec|day|mph|kmh|kph|mps|hrs)$/.test(alias)) && !LOWER_UNIT_MAP.has(alias.toLowerCase())) {
				LOWER_UNIT_MAP.set(alias.toLowerCase(), entry.spec);
			}
		}
	}
}

/** Look up a single atomic unit token. Single-letter units are case-sensitive (e.g. "m" != "M", "s" != "S", "N" != "n"). */
export function lookupAtomicUnit(token: string): { spec: UnitSpec; isSingleLetter: boolean } | null {
	const exact = EXACT_UNIT_MAP.get(token);
	if (exact) {
		return { spec: exact, isSingleLetter: token.length === 1 && SINGLE_LETTER_UNITS.has(token) };
	}
	if (token.length > 1) {
		const lower = LOWER_UNIT_MAP.get(token.toLowerCase());
		if (lower) return { spec: lower, isSingleLetter: false };
	}
	return null;
}

export function isSingleLetterUnit(token: string): boolean {
	return token.length === 1 && SINGLE_LETTER_UNITS.has(token);
}

/** Raise a UnitSpec to an integer power (e.g. m -> m^2, s -> s^2). */
export function powerUnitSpec(unit: UnitSpec, exp: number): UnitSpec | null {
	if (!Number.isInteger(exp) || exp === 0) return null;
	if (exp === 1) return unit;
	const newDim = powDimension(unit.dim, exp);
	if (!newDim) return null;
	const latex = exp < 0 ? `${unit.latex}^{${exp}}` : `${unit.latex}^${exp}`;
	return {
		toSI: Math.pow(unit.toSI, exp),
		dim: newDim,
		latex,
	};
}

/** Multiply two UnitSpecs (e.g. N * s -> N·s, kg * m -> kg·m). */
export function multiplyUnitSpecs(a: UnitSpec, b: UnitSpec): UnitSpec {
	return {
		toSI: a.toSI * b.toSI,
		dim: mulDimension(a.dim, b.dim),
		latex: `${a.latex}\\cdot${b.latex}`,
	};
}

/** Divide two UnitSpecs (e.g. m / s -> m/s, m / s^2 -> m/s^2). */
export function divideUnitSpecs(num: UnitSpec, den: UnitSpec): UnitSpec {
	const newDim = divDimension(num.dim, den.dim);
	const latex = formatQuotientUnitLatex(num.latex, den.latex);
	return {
		toSI: num.toSI / den.toSI,
		dim: newDim,
		latex,
	};
}

function formatQuotientUnitLatex(numLatex: string, denLatex: string): string {
	// Combine simple \text{a} / \text{b} -> \text{a/b}, and \text{a} / \text{b}^2 -> \text{a/b}^2
	const numSimple = /^\\text\{([^}]+)\}$/.exec(numLatex);
	const denSimple = /^\\text\{([^}]+)\}(\^\d+|\^\{-?\d+\})?$/.exec(denLatex);
	if (numSimple && denSimple) {
		const exp = denSimple[2] ?? "";
		return `\\text{${numSimple[1]}/${denSimple[1]}}${exp}`;
	}
	return `${numLatex}/${denLatex}`;
}

/** Format a canonical SI unit LaTeX string for a Dimension, optionally guided by target variable id. */
export function formatDimensionLatex(d: Dimension, targetVarId?: string): string {
	if (isDimensionless(d)) return "";
	if (sameDimension(d, DIM_LENGTH)) return "\\text{m}";
	if (sameDimension(d, DIM_MASS)) return "\\text{kg}";
	if (sameDimension(d, DIM_TIME)) return "\\text{s}";
	if (sameDimension(d, DIM_VELOCITY)) return "\\text{m/s}";
	if (sameDimension(d, DIM_ACCEL)) return "\\text{m/s}^2";
	if (sameDimension(d, DIM_FORCE)) return "\\text{N}";
	if (sameDimension(d, DIM_ENERGY)) return "\\text{J}";
	if (sameDimension(d, DIM_POWER)) return "\\text{W}";
	if (sameDimension(d, DIM_MOMENTUM)) return "\\text{kg}\\cdot\\text{m/s}";
	if (sameDimension(d, DIM_PRESSURE)) return "\\text{Pa}";
	if (sameDimension(d, DIM_FREQUENCY)) {
		return targetVarId === "f" || /^f_\d+$/.test(targetVarId ?? "") ? "\\text{Hz}" : "\\text{s}^{-1}";
	}
	if (sameDimension(d, DIM_CHARGE)) return "\\text{C}";
	if (sameDimension(d, DIM_CURRENT)) return "\\text{A}";
	if (sameDimension(d, DIM_VOLTAGE)) return "\\text{V}";
	if (sameDimension(d, DIM_RESISTANCE)) return "\\Omega";
	if (sameDimension(d, DIM_AREA)) return "\\text{m}^2";
	if (sameDimension(d, DIM_VOLUME)) return "\\text{m}^3";
	if (sameDimension(d, DIM_DENSITY)) return "\\text{kg/m}^3";
	if (sameDimension(d, DIM_SPRING)) return "\\text{N/m}";
	if (sameDimension(d, DIM_TEMP)) return "\\text{K}";
	if (sameDimension(d, DIM_AMOUNT)) return "\\text{mol}";

	// Generic composite fallback: positive exponents / negative exponents
	const entries: [string, number][] = [
		["kg", d.kg],
		["m", d.m],
		["s", d.s],
		["A", d.A],
		["K", d.K],
		["mol", d.mol],
	];
	const numParts: string[] = [];
	const denParts: string[] = [];
	for (const [sym, exp] of entries) {
		if (exp > 0) numParts.push(exp === 1 ? `\\text{${sym}}` : `\\text{${sym}}^${exp}`);
		if (exp < 0) denParts.push(exp === -1 ? `\\text{${sym}}` : `\\text{${sym}}^${-exp}`);
	}
	if (numParts.length === 0) {
		return entries
			.filter(([, exp]) => exp < 0)
			.map(([sym, exp]) => `\\text{${sym}}^{${exp}}`)
			.join("\\cdot");
	}
	const numStr = numParts.join("\\cdot");
	if (denParts.length === 0) return numStr;
	return `${numStr}/${denParts.join("\\cdot")}`;
}

/** Human-readable plain unit label for warnings (no LaTeX). */
export function formatDimensionPlain(d: Dimension): string {
	if (isDimensionless(d)) return "dimensionless";
	if (sameDimension(d, DIM_LENGTH)) return "m";
	if (sameDimension(d, DIM_MASS)) return "kg";
	if (sameDimension(d, DIM_TIME)) return "s";
	if (sameDimension(d, DIM_VELOCITY)) return "m/s";
	if (sameDimension(d, DIM_ACCEL)) return "m/s²";
	if (sameDimension(d, DIM_FORCE)) return "N";
	if (sameDimension(d, DIM_ENERGY)) return "J";
	if (sameDimension(d, DIM_POWER)) return "W";
	if (sameDimension(d, DIM_MOMENTUM)) return "kg·m/s";
	if (sameDimension(d, DIM_PRESSURE)) return "Pa";
	if (sameDimension(d, DIM_FREQUENCY)) return "Hz";
	if (sameDimension(d, DIM_CHARGE)) return "C";
	if (sameDimension(d, DIM_CURRENT)) return "A";
	if (sameDimension(d, DIM_VOLTAGE)) return "V";
	if (sameDimension(d, DIM_RESISTANCE)) return "Ω";
	if (sameDimension(d, DIM_AREA)) return "m²";
	if (sameDimension(d, DIM_VOLUME)) return "m³";
	if (sameDimension(d, DIM_DENSITY)) return "kg/m³";
	if (sameDimension(d, DIM_SPRING)) return "N/m";
	if (sameDimension(d, DIM_TEMP)) return "K";
	if (sameDimension(d, DIM_AMOUNT)) return "mol";

	const entries: [string, number][] = [
		["kg", d.kg],
		["m", d.m],
		["s", d.s],
		["A", d.A],
		["K", d.K],
		["mol", d.mol],
	];
	const num = entries.filter(([, e]) => e > 0).map(([u, e]) => (e === 1 ? u : `${u}^${e}`));
	const den = entries.filter(([, e]) => e < 0).map(([u, e]) => (e === -1 ? u : `${u}^${-e}`));
	if (num.length === 0) return entries.filter(([, e]) => e < 0).map(([u, e]) => `${u}^${e}`).join("·");
	return den.length === 0 ? num.join("·") : `${num.join("·")}/${den.join("·")}`;
}

/** Format a finite number cleanly for KaTeX output without IEEE-754 jitter. */
export function formatNumberLatex(value: number): string {
	if (value === 0) return "0";
	const abs = Math.abs(value);
	if (abs >= 1e7 || abs < 1e-4) {
		const [mantissa, exponent] = value.toExponential(Number(value.toPrecision(10)) === value ? 9 : 4).split("e");
		return `${Number(mantissa)} \\times 10^{${Number(exponent)}}`;
	}
	// Preserve finite, short decimal givens throughout the substitution.
	// Rounding 0.001234 s to 0.0012 s changes the displayed denominator.
	if (Number(value.toPrecision(10)) === value) return String(value);
	if (Math.abs(value - Math.round(value)) < 1e-9 && abs < 1e9) {
		return String(Math.round(value));
	}
	const clean = Number(value.toPrecision(10));
	const str = String(clean);
	const dot = str.indexOf(".");
	if (dot !== -1 && str.length - dot - 1 > 4) {
		return String(Number(clean.toFixed(Math.max(4, 3 - Math.floor(Math.log10(abs))))));
	}
	return str;
}

/** Format a number with an optional UnitSpec for KaTeX (e.g., "5\\,\\text{m/s}", "30^\\circ"). */
export function formatValueWithUnitLatex(value: number, unit?: UnitSpec): string {
	const numStr = formatNumberLatex(value);
	if (!unit || !unit.latex) return numStr;
	if (unit.latex === "^\\circ") return `${numStr}^\\circ`;
	return `${numStr}\\,${unit.latex}`;
}

/** Format a Quantity in its preferred displayUnit (if present) or canonical SI units. */
export function formatQuantityLatex(q: Quantity, targetVarId?: string): string {
	if (q.displayUnit && sameDimension(q.dim, q.displayUnit.dim)) {
		const displayVal = q.siValue / q.displayUnit.toSI;
		return formatValueWithUnitLatex(displayVal, q.displayUnit);
	}
	const unitLatex = formatDimensionLatex(q.dim, targetVarId);
	if (!unitLatex) return formatNumberLatex(q.siValue);
	return `${formatNumberLatex(q.siValue)}\\,${unitLatex}`;
}

/** Convert a Quantity back into a lossless (value, optional UnitSpec) pair for expression substitution. */
export function quantityToNumberUnit(q: Quantity): { value: number; unit?: UnitSpec } {
	if (q.displayUnit && sameDimension(q.dim, q.displayUnit.dim)) {
		return { value: q.siValue / q.displayUnit.toSI, unit: q.displayUnit };
	}
	if (isDimensionless(q.dim)) {
		return { value: q.siValue };
	}
	return {
		value: q.siValue,
		unit: {
			toSI: 1,
			dim: q.dim,
			latex: formatDimensionLatex(q.dim),
		},
	};
}
