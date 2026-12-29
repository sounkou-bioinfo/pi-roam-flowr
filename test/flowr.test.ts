import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeDataflow, analyzeDependencies, normalizeRSource, sliceR } from "../engine.ts";

describe("normalizeRSource", () => {
	it("extracts R chunks from Quarto (.qmd) while preserving 1-based line numbers", () => {
		const qmd = [
			"---",
			"title: test",
			"---",
			"```{r}",
			"#| echo: false",
			"x <- 1:10",
			"y <- x * 2",
			"```",
		].join("\n");
		const out = normalizeRSource(qmd, "analysis.qmd").split("\n");
		assert.equal(out.length, 8);
		assert.equal(out[4], ""); // #| echo: false stripped
		assert.equal(out[5], "x <- 1:10");
		assert.equal(out[6], "y <- x * 2");
	});
});

describe("flowR engine", () => {
	it("computes backward program slice, exact lines, SVG, and Mermaid", async () => {
		const code = [
			"library(stats)",
			"x <- c(1, 2, 3, 4)",
			"unused <- 999",
			"y <- x * 2",
			"z <- mean(y)",
			"print(z)",
		].join("\n");
		const res = await sliceR({ code, line: 5, includeSvg: true, includeMermaid: true });
		assert.equal(res.criterion, "5@z");
		assert.match(res.reconstructedCode, /x <- c\(1, 2, 3, 4\)/);
		assert.match(res.reconstructedCode, /y <- x \* 2/);
		assert.match(res.reconstructedCode, /z <- mean\(y\)/);
		assert.doesNotMatch(res.reconstructedCode, /unused/);
		assert.deepEqual(res.lines, [2, 4, 5]);
		assert.match(res.svg ?? "", /^<svg /);
		assert.match(res.mermaid ?? "", /^flowchart TD/);
	});

	it("slices across multiple Quarto .qmd chunks with original line numbers", async () => {
		const qmd = [
			"# Report",
			"```{r}",
			"raw_vals <- c(10, 20, 30)",
			"dead_var <- 42",
			"```",
			"Some prose.",
			"```{r}",
			"scaled <- raw_vals / 10",
			"avg <- mean(scaled)",
			"```",
		].join("\n");
		const res = await sliceR({ code: qmd, filename: "report.qmd", line: 9 });
		assert.equal(res.criterion, "9@avg");
		assert.deepEqual(res.lines, [3, 8, 9]);
		assert.doesNotMatch(res.reconstructedCode, /dead_var/);
	});

	it("extracts libraries and I/O dependencies statically", async () => {
		const code = [
			"library(stats)",
			"df <- read.csv('counts.csv')",
			"write.csv(df, 'out.csv')",
		].join("\n");
		const deps = await analyzeDependencies({ code });
		assert.ok(deps.libraries.includes("stats"));
		assert.ok(deps.reads.includes("counts.csv"));
		assert.ok(deps.writes.includes("out.csv"));
	});

	it("builds dataflow graph and standalone SVG", async () => {
		const code = "a <- 1\nb <- a + 2\nc <- b * 3";
		const df = await analyzeDataflow({ code, highlightLines: [1, 2], includeSvg: true });
		assert.ok(df.nodes.length >= 3);
		assert.ok(df.edges.length >= 2);
		assert.match(df.svg ?? "", /L1 · a/);
	});
});
