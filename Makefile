# Needs gcc, clang and wasm-ld (18), Python 3 with numpy and scipy (for its solver HiGHS), Node,
# and for `make e2e` Playwright with Chromium, openpyxl, Pillow and LibreOffice. Nothing is
# downloaded. The finished app is dist/index.html.
CORE := solver checker bound
.PHONY: all test e2e measure pictures clean
all: dist/index.html $(CORE:%=build/%.so) build/solver_small.so

build/%.so: core/%.c
	@mkdir -p build
	$(CC) -O3 -Wall -Wextra -Werror -shared -fPIC $< -o $@
build/solver_small.so: core/solver.c
	@mkdir -p build
	$(CC) -O3 -DMEMORY="(64 << 10)" -shared -fPIC $< -o $@
build/%.wasm: core/%.c
	@mkdir -p build
	clang --target=wasm32 -O3 -mbulk-memory -nostdlib -fvisibility=hidden -Wl,--no-entry -Wl,--export-dynamic -Wl,-z,stack-size=1048576 $< -o $@
dist/index.html: $(CORE:%=build/%.wasm) $(wildcard app/*) tools/build.py
	python3 tools/build.py $@

# About four minutes together.
test: all
	python3 tests/test_solver.py 3000
	python3 tests/test_answers.py 100
	python3 tools/report.py --check
e2e: all
	node tests/e2e.mjs
# About an hour on two processor cores. Writes results/ and the tables in the documents.
measure: all
	node tools/measure.js 5
	python3 tools/compare.py
	python3 tools/report.py
pictures: all
	node tests/e2e.mjs pictures
clean:
	rm -rf build
