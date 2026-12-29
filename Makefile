.PHONY: test check readme

test:
	node --test test/*.test.ts

check:
	pi-roam plugin check .

readme:
	quarto render README.qmd --to gfm -o README.md
	sed -i '/./,$$!d' README.md
