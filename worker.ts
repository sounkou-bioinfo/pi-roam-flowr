import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { agentTool, bool, contribute, defineFacet, int, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	type CodeModeTool,
	defineTool,
	switchedTools,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	DataflowResponseSchema,
	DependenciesResponseSchema,
	Flowr,
	FLOWR_SWITCHES,
	FlowrToolsKind,
	SliceResponseSchema,
} from "./contract.ts";
import { flowrPlugin } from "./plugin.ts";

async function loadCode(args: { code?: string; path?: string }): Promise<{ code: string; filename?: string }> {
	if (typeof args.code === "string" && args.code.length > 0) {
		return { code: args.code, ...(args.path ? { filename: args.path } : {}) };
	}
	if (typeof args.path === "string" && args.path.trim()) {
		const abs = resolve(args.path.trim());
		const code = await readFile(abs, "utf8");
		return { code, filename: abs };
	}
	throw new Error("Provide either `code` or `path` (.R, .Rmd, or .qmd).");
}

function makeTools(): Record<(typeof FLOWR_SWITCHES)[number], CodeModeTool> {
	return {
		slice: defineTool({
			name: agentTool(FlowrToolsKind.name, "slice"),
			description:
				"Compute a static backward program slice of an R script or Quarto (.qmd/.Rmd) document using flowR. Returns the minimal reconstructed R code, exact 1-based line numbers, and optional SVG/Mermaid dataflow graphics.",
			parameters: obj({
				code: opt(str({ max: 256_000 })),
				path: opt(str({ max: 512 })),
				criterion: opt(str({ max: 128 })),
				line: opt(int({ min: 1 })),
				variable: opt(str({ max: 128 })),
				includeSvg: opt(bool()),
				includeMermaid: opt(bool()),
			}),
			structuredOutputSchema: SliceResponseSchema,
			replay: "safe",
			execute: async (args, _api, context) => {
				const { code, filename } = await loadCode(args);
				const result = await chord(
					async (ctx) =>
						(await ctx.get(Flowr, {})).slice(
							{
								code,
								...(filename ? { filename } : {}),
								...(args.criterion ? { criterion: args.criterion } : {}),
								...(args.line !== undefined ? { line: args.line } : {}),
								...(args.variable ? { variable: args.variable } : {}),
								...(args.includeSvg !== undefined ? { includeSvg: args.includeSvg } : {}),
								...(args.includeMermaid !== undefined ? { includeMermaid: args.includeMermaid } : {}),
							},
							ctx,
						),
					context,
				);
				return answered(result);
			},
		}),

		dependencies: defineTool({
			name: agentTool(FlowrToolsKind.name, "dependencies"),
			description:
				"Statically extract R package libraries, sourced scripts, file reads/writes, and plot/visualization calls from an R script or Quarto (.qmd/.Rmd) document.",
			parameters: obj({
				code: opt(str({ max: 256_000 })),
				path: opt(str({ max: 512 })),
			}),
			structuredOutputSchema: DependenciesResponseSchema,
			replay: "safe",
			execute: async (args, _api, context) => {
				const { code, filename } = await loadCode(args);
				const result = await chord(
					async (ctx) =>
						(await ctx.get(Flowr, {})).dependencies(
							{
								code,
								...(filename ? { filename } : {}),
							},
							ctx,
						),
					context,
				);
				return answered(result);
			},
		}),

		dataflow: defineTool({
			name: agentTool(FlowrToolsKind.name, "dataflow"),
			description:
				"Build the static dataflow graph (nodes, edges, optional SVG and Mermaid) for an R script or Quarto (.qmd/.Rmd) document. Composes directly with Quarto cells, HTML widgets, and Line Explain.",
			parameters: obj({
				code: opt(str({ max: 256_000 })),
				path: opt(str({ max: 512 })),
				includeSvg: opt(bool()),
				includeMermaid: opt(bool()),
			}),
			structuredOutputSchema: DataflowResponseSchema,
			replay: "safe",
			execute: async (args, _api, context) => {
				const { code, filename } = await loadCode(args);
				const result = await chord(
					async (ctx) =>
						(await ctx.get(Flowr, {})).dataflow(
							{
								code,
								...(filename ? { filename } : {}),
								...(args.includeSvg !== undefined ? { includeSvg: args.includeSvg } : {}),
								...(args.includeMermaid !== undefined ? { includeMermaid: args.includeMermaid } : {}),
							},
							ctx,
						),
					context,
				);
				return answered(result);
			},
		}),
	};
}

export default defineFacet((host) => {
	contribute(host, flowrPlugin.id("harness"), (self) => {
		const tools = makeTools();
		thingHarness(self, {
			kind: FlowrToolsKind,
			namespace: {
				name: FlowrToolsKind.name,
				description:
					"Composable R static dataflow analysis, backward program slicing, dependency inspection, and SVG/Mermaid graphics powered by flowR (GPL-3.0).",
			},
			tools: (held, ctx) => [
				...switchedTools(held, tools),
				...switchesTools(held, FLOWR_SWITCHES, ctx),
			],
		});
	});
});
