# Agent notes

Invariant: **method in the repo, data at local.** Commit code, tests, docs, format specs and small config templates only. Never commit art exports, media, datasets, runtime state or secrets.

`DATA_ROOT` resolution: `--data-dir` flag → `FISHTANK_DATA_DIR` env → `~/.config/fish-tank/config.json`.

```text
DATA_ROOT/
  art/ascii/      ASCII sprite sources
  art/pixel/      .aseprite / .png sheets + atlas json
  art/voxel/      .vox models
  output/atlases/   packed atlases built from art/
  output/holocubic/ built HoloCubic SD-card packages (generated .bin/.bmp/.png)
```

See `docs/rendering-plan.md` for how render backends load art, and `holocubic/tools/build_package.py` for building the deployable HoloCubic package.
