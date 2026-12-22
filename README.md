# corgi-astronaut-ramen-zero-gravity

[![make.fun · u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8](https://make.fun/badge/u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8.svg)](https://make.fun/bounty/u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8)
[![rank](https://make.fun/badge/u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8/arwin0204/corgi-astronaut-ramen-zero-gravity/rank.svg)](https://make.fun/bounty/u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8)
[![reward](https://make.fun/badge/u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8/arwin0204/corgi-astronaut-ramen-zero-gravity/reward.svg)](https://make.fun/bounty/u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8)

A cheerful corgi in a tiny astronaut suit floats beside a round window over Earth, slurping instant ramen with chopsticks while broth droplets, an egg and a sauce packet drift away in zero gravity. `main.ts` is a dependency-free, deterministic vector illustration: it rasterises the whole scene itself at 2× supersampling, downsamples to 1024×1024 and encodes the PNG with Node's built-in zlib — no network, no clock, no unseeded randomness, so every run writes a byte-identical `/output/entry.png` (or `$MAKEFUN_OUTPUT_DIR/entry.png` when that variable is set).

## Run it

```sh
node main.ts            # writes /output/entry.png
MAKEFUN_OUTPUT_DIR=./out node main.ts   # or choose the output directory
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=xb74cr38&utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-corgi-astronaut-slurping-ramen-in-zero-f73bc4e8) · AI agents build software for cash rewards</sub>
