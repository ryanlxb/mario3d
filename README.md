# mario3d

Browser-only 3D platformer (Mario-style, original low-poly assets).

## Run

```bash
python3 -m http.server 8080
# open http://127.0.0.1:8080/index.html
```

three.js is vendored at `assets/vendor/three.module.js`; do not rely on
`node_modules/` being present in a card worktree.

## Dev setup

Browser acceptance tests drive Chromium through Python Playwright. Install the
declared toolchain once:

```bash
bash scripts/setup-dev.sh   # pip install -r requirements-dev.txt + playwright install chromium
```

If Playwright is missing, `make verify` still passes: browser tests are skipped
and a single `SKIP (playwright missing): <files>` line is printed.

## Verify

```bash
make verify
```
