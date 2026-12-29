import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { pluginFile } from "@earendil-works/chord/plugins";
import { allow, constant, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import {
	type DataflowRequest,
	type DataflowResponse,
	type DependenciesRequest,
	type DependenciesResponse,
	Flowr,
	FLOWR_SWITCHES,
	FlowrGraphicsThemes,
	type FlowrGraphicsTheme,
	FlowrToolsKind,
	type SliceRequest,
	type SliceResponse,
} from "./contract.ts";
import { flowrPlugin } from "./plugin.ts";

const DEFAULT_THEME: FlowrGraphicsTheme = {
	id: "default-dark",
	bg: "#0f1117",
	nodeBg: "#1b202c",
	nodeBorder: "#3b4458",
	sliceBg: "#1b3358",
	sliceBorder: "#58a6ff",
	text: "#e6edf3",
	edge: "#4b5568",
	sliceEdge: "#58a6ff",
};

const switches = flowrPlugin.thingValue(FlowrToolsKind, "switches", switchesValue(FLOWR_SWITCHES));

class FlowrWorkerClient {
	private child: ChildProcessWithoutNullStreams | null = null;
	private nextId = 1;
	private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

	private ensure(): ChildProcessWithoutNullStreams {
		if (this.child && !this.child.killed && this.child.exitCode === null) return this.child;
		const script = pluginFile("flowr-worker.mjs");
		const child = spawn(process.execPath, [script], {
			stdio: ["pipe", "pipe", "pipe"],
			env: process.env,
		});
		const rl = createInterface({ input: child.stdout, crlfDelay: Number.POSITIVE_INFINITY });
		rl.on("line", (line) => {
			if (!line.trim()) return;
			let msg: { id?: number; ok?: boolean; result?: unknown; error?: string };
			try {
				msg = JSON.parse(line);
			} catch {
				return;
			}
			if (typeof msg.id !== "number") return;
			const entry = this.pending.get(msg.id);
			if (!entry) return;
			this.pending.delete(msg.id);
			if (msg.ok) entry.resolve(msg.result);
			else entry.reject(new Error(msg.error || "flowR worker error"));
		});
		child.on("exit", (code) => {
			this.child = null;
			for (const [, entry] of this.pending) {
				entry.reject(new Error(`flowR worker exited (code ${code ?? "null"})`));
			}
			this.pending.clear();
		});
		this.child = child;
		return child;
	}

	call<T>(op: "slice" | "dependencies" | "dataflow", req: unknown, theme?: FlowrGraphicsTheme): Promise<T> {
		const child = this.ensure();
		const id = this.nextId++;
		return new Promise<T>((resolve, reject) => {
			const timer = setTimeout(() => {
				if (this.pending.delete(id)) reject(new Error(`flowR ${op} timed out`));
			}, 30_000);
			this.pending.set(id, {
				resolve: (v) => {
					clearTimeout(timer);
					resolve(v as T);
				},
				reject: (e) => {
					clearTimeout(timer);
					reject(e);
				},
			});
			child.stdin.write(`${JSON.stringify({ id, op, req, theme })}\n`);
		});
	}
}

export default defineFacet((host) => {
	serveToolSwitches(host, FlowrToolsKind, FLOWR_SWITCHES, switches);

	host.serve(FlowrGraphicsThemes, {
		compose: (table: readonly { readonly value: FlowrGraphicsTheme }[]): ReadonlyMap<string, FlowrGraphicsTheme> => {
			const map = new Map<string, FlowrGraphicsTheme>([[DEFAULT_THEME.id, DEFAULT_THEME]]);
			for (const { value } of table) map.set(value.id, value);
			return map;
		},
	});

	const worker = new FlowrWorkerClient();

	host.serve(
		Flowr,
		(_params, _principal, _admitted, objSelf) => {
			const themes = objSelf.registry(FlowrGraphicsThemes);
			const activeTheme = () => themes.value.values().next().value ?? DEFAULT_THEME;
			return {
				slice: (req: SliceRequest) => worker.call<SliceResponse>("slice", req, activeTheme()),
				dependencies: (req: DependenciesRequest) => worker.call<DependenciesResponse>("dependencies", req),
				dataflow: (req: DataflowRequest) => worker.call<DataflowResponse>("dataflow", req, activeTheme()),
			};
		},
		{
			admit: (_params, principal) =>
				principal.kind === "person" || principal.kind === "agent" || principal.kind === "server"
					? constant(allow({}))
					: constant(deny("Signed-in person or session agent required")),
		},
	);
});
