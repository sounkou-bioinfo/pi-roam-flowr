import { FlowrAnalyzerBuilder, TreeSitterExecutor } from "@eagleoutice/flowr";
import type {
	DataflowRequest,
	DataflowResponse,
	DependenciesRequest,
	DependenciesResponse,
	FlowrGraphicsTheme,
	SliceRequest,
	SliceResponse,
} from "./contract.ts";

let initPromise: Promise<void> | undefined;

async function ensureTreeSitter(): Promise<void> {
	if (!initPromise) {
		initPromise = TreeSitterExecutor.initTreeSitter();
	}
	await initPromise;
}

export const DEFAULT_THEME: FlowrGraphicsTheme = {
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

/**
 * Extracts R code from `.qmd` / `.Rmd` documents while preserving original 1-based line numbers
 * (non-R lines become empty lines so flowR reports exact `.qmd` / `.Rmd` line numbers).
 */
export function normalizeRSource(code: string, filename?: string): string {
	const isLiterate =
		filename !== undefined
			? /\.(?:qmd|rmd)$/i.test(filename)
			: /^```+\s*\{r\b/m.test(code);
	if (!isLiterate) return code;

	const lines = code.split(/\r?\n/);
	const out: string[] = [];
	let inRChunk = false;
	for (const line of lines) {
		if (!inRChunk) {
			if (/^\s*```+\s*\{r\b[^}]*\}\s*$/i.test(line)) {
				inRChunk = true;
			}
			out.push("");
			continue;
		}
		if (/^\s*```+\s*$/.test(line)) {
			inRChunk = false;
			out.push("");
			continue;
		}
		// Skip Quarto `#|` chunk options inside R chunks so flowR parses clean R
		out.push(/^\s*#\|/.test(line) ? "" : line);
	}
	return out.join("\n");
}

function escapeXml(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

function escapeMermaid(text: string): string {
	return text.replaceAll('"', "'").replaceAll("\n", " ");
}

interface RawNode {
	readonly id: string;
	readonly name: string;
	readonly tag: string;
	readonly line: number;
	readonly inSlice: boolean;
}

interface RawEdge {
	readonly from: string;
	readonly to: string;
	readonly label: string;
}

function extractGraph(
	dfg: { graph: { vertices: (includeEnv?: boolean) => Iterable<[unknown, Record<string, unknown>]>; edges: () => Iterable<[unknown, Iterable<[unknown, Record<string, unknown>]>]> } },
	idMap: { get: (id: unknown) => Record<string, unknown> | undefined },
	sliceIds: ReadonlySet<string>,
	highlightLines?: ReadonlySet<number>,
): { nodes: RawNode[]; edges: RawEdge[] } {
	const nodes: RawNode[] = [];
	const keep = new Set<string>();
	for (const [rawId, vertex] of dfg.graph.vertices(true)) {
		const id = String(rawId);
		const astNode = idMap.get(rawId);
		const loc = Array.isArray(astNode?.location)
			? astNode.location
			: Array.isArray(vertex.location)
				? vertex.location
				: undefined;
		const line = typeof loc?.[0] === "number" && Number.isFinite(loc[0]) ? Math.trunc(loc[0]) : 0;
		const name =
			(typeof vertex.name === "string" && vertex.name.trim()) ||
			(typeof astNode?.lexeme === "string" && astNode.lexeme.trim()) ||
			id;
		const tag = typeof vertex.tag === "string" ? vertex.tag : "node";
		if (line <= 0) continue;
		const inSlice = sliceIds.has(id) || (highlightLines !== undefined && highlightLines.has(line));
		nodes.push({ id, name, tag, line, inSlice });
		keep.add(id);
	}
	nodes.sort((a, b) => a.line - b.line || Number(a.id) - Number(b.id) || a.id.localeCompare(b.id));

	const edges: RawEdge[] = [];
	const seenEdge = new Set<string>();
	for (const [rawFrom, targets] of dfg.graph.edges()) {
		const from = String(rawFrom);
		if (!keep.has(from)) continue;
		for (const [rawTo, edge] of targets) {
			const to = String(rawTo);
			if (!keep.has(to) || from === to) continue;
			const key = `${from}->${to}`;
			if (seenEdge.has(key)) continue;
			seenEdge.add(key);
			const types = typeof edge?.types === "number" ? String(edge.types) : "";
			edges.push({ from, to, label: types });
		}
	}
	return { nodes, edges };
}

export function renderMermaid(nodes: readonly RawNode[], edges: readonly RawEdge[]): string {
	const lines: string[] = ["flowchart TD"];
	for (const n of nodes) {
		const safeId = `n_${n.id.replace(/[^A-Za-z0-9_]/g, "_")}`;
		const label = escapeMermaid(`L${n.line}: ${n.name}`);
		lines.push(`  ${safeId}["${label}"]${n.inSlice ? ":::slice" : ""}`);
	}
	for (const e of edges) {
		const f = `n_${e.from.replace(/[^A-Za-z0-9_]/g, "_")}`;
		const t = `n_${e.to.replace(/[^A-Za-z0-9_]/g, "_")}`;
		lines.push(`  ${f} --> ${t}`);
	}
	lines.push("  classDef slice fill:#1b3358,stroke:#58a6ff,color:#e6edf3,stroke-width:2px");
	return lines.join("\n");
}

export function renderDataflowSvg(
	nodes: readonly RawNode[],
	edges: readonly RawEdge[],
	theme: FlowrGraphicsTheme = DEFAULT_THEME,
): string {
	const byLine = new Map<number, RawNode[]>();
	for (const n of nodes) {
		const arr = byLine.get(n.line) ?? [];
		arr.push(n);
		byLine.set(n.line, arr);
	}
	const sortedLines = [...byLine.keys()].sort((a, b) => a - b);
	const nodeW = 132;
	const nodeH = 30;
	const gapX = 24;
	const gapY = 46;
	const padX = 28;
	const padY = 24;

	const maxCols = Math.max(1, ...sortedLines.map((l) => byLine.get(l)!.length));
	const width = Math.max(360, padX * 2 + maxCols * nodeW + (maxCols - 1) * gapX);
	const height = Math.max(120, padY * 2 + Math.max(1, sortedLines.length) * nodeH + Math.max(0, sortedLines.length - 1) * gapY);

	const pos = new Map<string, { x: number; y: number; inSlice: boolean }>();
	sortedLines.forEach((line, rowIdx) => {
		const row = byLine.get(line)!;
		const rowWidth = row.length * nodeW + (row.length - 1) * gapX;
		const startX = (width - rowWidth) / 2;
		const y = padY + rowIdx * (nodeH + gapY);
		row.forEach((n, colIdx) => {
			pos.set(n.id, { x: startX + colIdx * (nodeW + gapX), y, inSlice: n.inSlice });
		});
	});

	const parts: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="flowR dataflow graph">`,
		`<defs>`,
		`  <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L10 5 L0 9 z" fill="${theme.edge}"/></marker>`,
		`  <marker id="arr-slice" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L10 5 L0 9 z" fill="${theme.sliceEdge}"/></marker>`,
		`</defs>`,
		`<rect width="${width}" height="${height}" rx="10" fill="${theme.bg}"/>`,
	];

	for (const e of edges) {
		const p1 = pos.get(e.from);
		const p2 = pos.get(e.to);
		if (!p1 || !p2) continue;
		const hot = p1.inSlice && p2.inSlice;
		const x1 = p1.x + nodeW / 2;
		const y1 = p1.y + nodeH;
		const x2 = p2.x + nodeW / 2;
		const y2 = p2.y;
		const midY = (y1 + y2) / 2;
		parts.push(
			`<path d="M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}" fill="none" stroke="${hot ? theme.sliceEdge : theme.edge}" stroke-width="${hot ? 2 : 1.25}" stroke-opacity="${hot ? 0.95 : 0.6}" marker-end="url(#${hot ? "arr-slice" : "arr"})"/>`,
		);
	}

	for (const n of nodes) {
		const p = pos.get(n.id);
		if (!p) continue;
		const fill = n.inSlice ? theme.sliceBg : theme.nodeBg;
		const stroke = n.inSlice ? theme.sliceBorder : theme.nodeBorder;
		const label = `L${n.line} · ${n.name}`.slice(0, 18);
		parts.push(
			`<g>`,
			`  <rect x="${p.x}" y="${p.y}" width="${nodeW}" height="${nodeH}" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="${n.inSlice ? 1.8 : 1}"/>`,
			`  <text x="${p.x + nodeW / 2}" y="${p.y + nodeH / 2 + 4}" text-anchor="middle" fill="${theme.text}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11" opacity="${n.inSlice ? 1 : 0.72}">${escapeXml(label)}</text>`,
			`</g>`,
		);
	}

	parts.push(`</svg>`);
	return parts.join("\n");
}

function inferCriterion(code: string, line: number, variable?: string): string {
	if (variable?.trim()) return `${line}@${variable.trim()}`;
	const target = code.split(/\r?\n/)[line - 1] ?? "";
	const assign = target.match(/^\s*([A-Za-z_.][\w.]*)\s*(?:<-|=)/);
	if (assign?.[1]) return `${line}@${assign[1]}`;
	const ident = target.match(/([A-Za-z_][\w.]*)/);
	if (ident?.[1]) return `${line}@${ident[1]}`;
	return `${line}:1`;
}

async function withAnalyzer<T>(code: string, fn: (analyzer: Awaited<ReturnType<FlowrAnalyzerBuilder["build"]>>) => Promise<T>): Promise<T> {
	await ensureTreeSitter();
	const analyzer = await new FlowrAnalyzerBuilder().setParser(new TreeSitterExecutor()).build();
	try {
		analyzer.addRequest(code);
		return await fn(analyzer);
	} finally {
		analyzer.close();
	}
}

export async function sliceR(req: SliceRequest, theme: FlowrGraphicsTheme = DEFAULT_THEME): Promise<SliceResponse> {
	const t0 = Date.now();
	const normalized = normalizeRSource(req.code, req.filename);
	const totalLines = normalized.split(/\r?\n/).length;
	const criterion =
		req.criterion?.trim() ||
		(req.line !== undefined ? inferCriterion(normalized, req.line, req.variable) : `${totalLines}:1`);

	return withAnalyzer(normalized, async (analyzer) => {
		const res = (await analyzer.query([{ type: "static-slice", criteria: [criterion] }])) as Record<string, unknown>;
		const staticSlice = res["static-slice"] as Record<string, unknown> | undefined;
		const results = staticSlice?.results as Record<string, Record<string, unknown>> | undefined;
		const entry = results?.[criterion] ?? (results ? Object.values(results)[0] : undefined);
		const reconstruct = entry?.reconstruct as Record<string, unknown> | undefined;
		const reconstructedCode = typeof reconstruct?.code === "string" ? reconstruct.code : "";
		const sliceObj = entry?.slice as Record<string, unknown> | undefined;
		const rawResult = sliceObj?.result;
		const sliceIds = new Set<string>();
		if (rawResult instanceof Set) {
			for (const id of rawResult) sliceIds.add(String(id));
		}

		const dfg = (await analyzer.dataflow()) as Parameters<typeof extractGraph>[0];
		const norm = (await analyzer.normalize()) as { idMap: Parameters<typeof extractGraph>[1] };
		const { nodes, edges } = extractGraph(dfg, norm.idMap, sliceIds);
		const lineSet = new Set<number>();
		for (const n of nodes) {
			if (n.inSlice && n.line > 0) lineSet.add(n.line);
		}
		// Fallback: if sliceIds wasn't populated as a Set, match reconstructed non-empty lines back to source
		if (lineSet.size === 0 && reconstructedCode.trim()) {
			const srcLines = normalized.split(/\r?\n/);
			const wanted = new Set(
				reconstructedCode
					.split(/\r?\n/)
					.map((l) => l.trim())
					.filter(Boolean),
			);
			srcLines.forEach((l, idx) => {
				if (wanted.has(l.trim())) lineSet.add(idx + 1);
			});
		}
		const lines = [...lineSet].sort((a, b) => a - b);
		const finalGraph = sliceIds.size > 0 ? { nodes, edges } : extractGraph(dfg, norm.idMap, sliceIds, lineSet);

		return {
			criterion,
			reconstructedCode,
			lines,
			totalLines,
			timingMs: Date.now() - t0,
			...(req.includeSvg ? { svg: renderDataflowSvg(finalGraph.nodes, finalGraph.edges, theme) } : {}),
			...(req.includeMermaid ? { mermaid: renderMermaid(finalGraph.nodes, finalGraph.edges) } : {}),
		};
	});
}

function collectValues(items: unknown): string[] {
	if (!Array.isArray(items)) return [];
	const out = new Set<string>();
	for (const item of items) {
		if (typeof item !== "object" || item === null) continue;
		const rec = item as Record<string, unknown>;
		const v =
			(typeof rec.value === "string" && rec.value) ||
			(typeof rec.functionName === "string" && rec.functionName) ||
			"";
		if (v && v !== "unknown") out.add(v);
	}
	return [...out].sort();
}

export async function analyzeDependencies(req: DependenciesRequest): Promise<DependenciesResponse> {
	const t0 = Date.now();
	const normalized = normalizeRSource(req.code, req.filename);
	return withAnalyzer(normalized, async (analyzer) => {
		const res = (await analyzer.query([{ type: "dependencies" }])) as Record<string, unknown>;
		const deps = (res.dependencies ?? {}) as Record<string, unknown>;
		return {
			libraries: collectValues(deps.library),
			sources: collectValues(deps.source),
			reads: collectValues(deps.read),
			writes: collectValues(deps.write),
			visualizes: collectValues(deps.visualize),
			timingMs: Date.now() - t0,
		};
	});
}

export async function analyzeDataflow(
	req: DataflowRequest,
	theme: FlowrGraphicsTheme = DEFAULT_THEME,
): Promise<DataflowResponse> {
	const t0 = Date.now();
	const normalized = normalizeRSource(req.code, req.filename);
	const highlight = req.highlightLines ? new Set(req.highlightLines) : undefined;
	return withAnalyzer(normalized, async (analyzer) => {
		const dfg = (await analyzer.dataflow()) as Parameters<typeof extractGraph>[0];
		const norm = (await analyzer.normalize()) as { idMap: Parameters<typeof extractGraph>[1] };
		const { nodes, edges } = extractGraph(dfg, norm.idMap, new Set(), highlight);
		return {
			nodes,
			edges,
			timingMs: Date.now() - t0,
			...(req.includeSvg ? { svg: renderDataflowSvg(nodes, edges, theme) } : {}),
			...(req.includeMermaid ? { mermaid: renderMermaid(nodes, edges) } : {}),
		};
	});
}
