# mario3d

Browser-only 3D platformer (Mario-style, original low-poly assets).

## Run

```bash
python3 -m http.server 8080
# open http://127.0.0.1:8080/index.html
```

three.js is vendored at `assets/vendor/three.module.js`; do not rely on
`node_modules/` being present in a card worktree.

## Verify

```bash
make verify
```
