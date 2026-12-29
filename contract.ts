import { arr, bool, int, method, num, obj, opt, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { flowrPlugin } from "./plugin.ts";

export const FLOWR_SWITCHES = ["slice", "dependencies", "dataflow"] as const;

export const FlowrToolsKind = flowrPlugin.thing(
	"tools",
	toolSwitches(FLOWR_SWITCHES, {
		defaults: { name: "flowR" },
	}),
);

export const SliceRequestSchema = obj({
	code: str({ max: 256_000 }),
	filename: opt(str({ max: 512 })),
	criterion: opt(str({ max: 128 })),
	line: opt(int({ min: 1 })),
	variable: opt(str({ max: 128 })),
	includeSvg: opt(bool()),
	includeMermaid: opt(bool()),
});

export type SliceRequest = Static<typeof SliceRequestSchema>;

export const SliceResponseSchema = obj({
	criterion: str(),
	reconstructedCode: str(),
	lines: arr(int()),
	totalLines: int(),
	timingMs: num(),
	svg: opt(str()),
	mermaid: opt(str()),
});

export type SliceResponse = Static<typeof SliceResponseSchema>;

export const DependenciesRequestSchema = obj({
	code: str({ max: 256_000 }),
	filename: opt(str({ max: 512 })),
});

export type DependenciesRequest = Static<typeof DependenciesRequestSchema>;

export const DependenciesResponseSchema = obj({
	libraries: arr(str()),
	sources: arr(str()),
	reads: arr(str()),
	writes: arr(str()),
	visualizes: arr(str()),
	timingMs: num(),
});

export type DependenciesResponse = Static<typeof DependenciesResponseSchema>;

export const DataflowRequestSchema = obj({
	code: str({ max: 256_000 }),
	filename: opt(str({ max: 512 })),
	highlightLines: opt(arr(int())),
	includeSvg: opt(bool()),
	includeMermaid: opt(bool()),
});

export type DataflowRequest = Static<typeof DataflowRequestSchema>;

export const DataflowNodeSchema = obj({
	id: str(),
	name: str(),
	tag: str(),
	line: int(),
	inSlice: bool(),
});

export const DataflowEdgeSchema = obj({
	from: str(),
	to: str(),
	label: str(),
});

export const DataflowResponseSchema = obj({
	nodes: arr(DataflowNodeSchema),
	edges: arr(DataflowEdgeSchema),
	timingMs: num(),
	svg: opt(str()),
	mermaid: opt(str()),
});

export type DataflowResponse = Static<typeof DataflowResponseSchema>;

/**
 * Shared Chord remote service for R static analysis, slicing, and SVG/Mermaid dataflow graphics.
 * Composable by other Pi Roam plugins (e.g. `pi-roam-quarto`, `pi-roam-line-explain`, `pi-roam-bio`).
 */
export const Flowr = flowrPlugin.remote("flowr", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		slice: method(SliceRequestSchema, SliceResponseSchema),
		dependencies: method(DependenciesRequestSchema, DependenciesResponseSchema),
		dataflow: method(DataflowRequestSchema, DataflowResponseSchema),
	},
});

export interface FlowrGraphicsTheme {
	readonly id: string;
	readonly bg: string;
	readonly nodeBg: string;
	readonly nodeBorder: string;
	readonly sliceBg: string;
	readonly sliceBorder: string;
	readonly text: string;
	readonly edge: string;
	readonly sliceEdge: string;
}

/** Optional registry for other plugins (themes/graphics/Quarto) to contribute SVG palettes. */
export const FlowrGraphicsThemes = flowrPlugin.registry<
	FlowrGraphicsTheme,
	ReadonlyMap<string, FlowrGraphicsTheme>
>("graphics-themes", { version: 1 });
