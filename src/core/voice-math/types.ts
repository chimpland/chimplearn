export type VoiceWorkStepKind = "math" | "text" | "calculation";

export interface VoiceWorkVariable {
	id: string;
	label: string;
	value: string;
	line: number;
}

export interface VoiceWorkStep {
	markdown: string;
	kind: VoiceWorkStepKind;
	/** Automatic local preview. The learner has not requested this formula. */
	inferred?: string;
	/** Explicitly requested local physics substitution. */
	calculated?: true;
	warning?: string;
	/** Local notebook annotation. Excluded from the submitted reasoning. */
	assumedUnit?: string;
	/** A live, revisable equation. Never part of the submitted Markdown. */
	composing?: "calculating" | "incomplete";
	/** A readable prefix while waiting for the rest of a dictated equation. */
	preview?: string;
	line?: number;
}

export interface VoiceWorkResult {
	curves?: import("./curves.ts").Curve[];
	motion?: import("./graph.ts").MotionGraph;
	steps: VoiceWorkStep[];
	variables: VoiceWorkVariable[];
	result?: string;
}

/** Exponents on SI base dimensions: m, kg, s, A, K, mol. */
export interface Dimension {
	readonly m: number;
	readonly kg: number;
	readonly s: number;
	readonly A: number;
	readonly K: number;
	readonly mol: number;
}

export interface UnitSpec {
	/** Factor to convert a value in this unit to SI base units (valueSI = value * toSI). */
	readonly toSI: number;
	readonly dim: Dimension;
	/** LaTeX fragment for displaying this unit (without leading space). */
	readonly latex: string;
	/** Optional special angle marker so trig functions convert degrees -> radians cleanly. */
	readonly angle?: "deg" | "rad";
}

export interface Quantity {
	/** Magnitude in SI base units. */
	readonly siValue: number;
	readonly dim: Dimension;
	/** Optional preferred display unit (e.g., original unit on an assignment or same-unit sum). */
	readonly displayUnit?: UnitSpec;
	/** Disambiguate a spoken quantity name without assigning an omitted unit. */
	readonly namedDimension?: Dimension;
}

export interface VarSymbol {
	/** Canonical identifier used as environment key (e.g., "v_i", "Delta_v", "F_net", "theta"). */
	readonly id: string;
	/** KaTeX LaTeX rendering (e.g., "v_i", "\\Delta v", "F_{\\text{net}}", "\\theta"). */
	readonly latex: string;
}

export type BinaryOp = "+" | "-" | "*" | "/" | "^";

export type FuncName =
	| "sqrt" | "cbrt"
	| "sin" | "cos" | "tan"
	| "asin" | "acos" | "atan"
	| "ln" | "log" | "abs";

export interface FunctionDef {
	readonly fn: VarSymbol;
	readonly param: VarSymbol;
	readonly body: ExprNode;
	readonly line: number;
}

export interface FunctionContext {
	readonly defs: ReadonlyMap<string, FunctionDef>;
	readonly values?: ReadonlyMap<string, Quantity>;
	readonly spendCall: () => boolean;
}

export type ExprNode =
	| {
		readonly kind: "number";
		readonly value: number;
		readonly unit?: UnitSpec;
		readonly raw?: string;
		/** True when synthesized from an anaphoric result reference ("this", "that", "the previous result"). */
		readonly fromResultRef?: boolean;
	}
	| {
		readonly kind: "var";
		readonly symbol: VarSymbol;
	}
	| {
		readonly kind: "unary";
		readonly op: "-";
		readonly operand: ExprNode;
	}
	| {
		readonly kind: "binary";
		readonly op: BinaryOp;
		readonly left: ExprNode;
		readonly right: ExprNode;
		/** True when rendered as an implicit juxtaposition (e.g. 2x, m a) rather than \cdot. */
		readonly implicit?: boolean;
		/** True when written as a fraction (`over`, `all over`, `/`, or spoken fraction). */
		readonly fraction?: boolean;
	}
	| {
		readonly kind: "call";
		readonly fn: FuncName;
		readonly arg: ExprNode;
		/** Optional explicit output angle unit for inverse trig calls (defaults to degrees). */
		readonly angleUnit?: "deg" | "rad";
	}
	| {
		readonly kind: "fn_call";
		readonly fn: VarSymbol;
		readonly arg: ExprNode;
	}
	| {
		readonly kind: "group";
		readonly inner: ExprNode;
	};

export type EvalOutcome =
	| { readonly ok: true; readonly quantity: Quantity }
	| { readonly ok: false; readonly warning: string; readonly undefinedVars?: readonly string[] };
