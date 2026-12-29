import { createInterface } from "node:readline";
import { analyzeDataflow, analyzeDependencies, DEFAULT_THEME, sliceR } from "./engine.ts";

const rl = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });

rl.on("line", async (line) => {
	if (!line.trim()) return;
	let msg;
	try {
		msg = JSON.parse(line);
	} catch {
		return;
	}
	const { id, op, req, theme } = msg;
	try {
		let result;
		if (op === "slice") {
			result = await sliceR(req, theme || DEFAULT_THEME);
		} else if (op === "dependencies") {
			result = await analyzeDependencies(req);
		} else if (op === "dataflow") {
			result = await analyzeDataflow(req, theme || DEFAULT_THEME);
		} else {
			throw new Error(`Unknown flowR op: ${op}`);
		}
		process.stdout.write(`${JSON.stringify({ id, ok: true, result })}\n`);
	} catch (err) {
		const error = err instanceof Error ? err.message : String(err);
		process.stdout.write(`${JSON.stringify({ id, ok: false, error })}\n`);
	}
});
