# MAG & USAG Routine Builder

A Men's Artistic Gymnastics (MAG) and USAG Men's Development Program (MDP) Start Value calculator and routine builder based on the 2025–2028 FIG Code of Points and USAG MDP level rules.

The inspiration for creating this tool was competing in MAG and noticing the steep learning curve for understanding the FIG Code of Points—helping gymnasts and coaches build, validate, and verify routines without having to look up every table manually.

## Features

- **Multi-Level Rulesets (`fig`, `mdp-10`, `mdp-9`, `mdp-8`):** Evaluates routines across all 6 MAG apparatuses (`fx`, `ph`, `sr`, `vt`, `pb`, `hb`) using a declarative rulebook.
- **Pure Scoring Engine:**
  - Exact integer-tenths arithmetic (avoids floating-point drift).
  - Supports `A`–`J` (`0.1`–`1.0`) Difficulty Values and direct numeric Vault Start Values.
  - Enforces duplicate skill rejection, max 4 counting skills per Element Group, reserved final dismount slot, and Element Group bonuses computed strictly from counting skills.
  - Handles FX tiered EG 4 credit, FX multi-salto dismount penalty (`-0.3` for `fig` and `mdp-10`), PH/SR/PB/HB scaled dismount EG 4 credit (`0.5` max), manual CV Bonus, Stick Bonus (`+0.1`), and Neutral Deductions.
- **Interactive Builder & Scorecard:**
  - Per-row Element Group filter and live keyword/number/letter search across all normalized skills.
  - Row reordering, dynamic slot management, and live status pills (`Counting`, `Dismount`, `Dropped: Duplicate`, `Dropped: EG Cap`, `Dropped: Outside Top 8`).
  - `localStorage` workspace persistence per apparatus, named routine save/load/delete, JSON import/export, and print-ready routine sheet (`Print / Save PDF`).

## Architecture

```text
├── index.html                        # App shell (loads src/main.js as ES module)
├── styles/main.css                   # Responsive layout and @media print styles
├── data/
│   ├── skills/{fx,ph,sr,vt,pb,hb}.json  # Normalized 724-skill CoP dataset
│   └── rulesets/mag-2025-2028.json      # Declarative ruleset & apparatus overrides
├── src/
│   ├── main.js                       # Application bootstrap
│   ├── engine/
│   │   ├── constants.js              # Apparatuses, letter values, tenths math
│   │   ├── validators.js             # Rule resolution, input validation, deduplication
│   │   └── scorer.js                 # Pure evaluateRoutine() scoring engine
│   ├── state/
│   │   └── store.js                  # Reactive store, data cache, localStorage & JSON I/O
│   └── ui/
│       ├── builderView.js            # Interactive routine editor UI
│       └── scorecardView.js          # Scorecard breakdown & print trigger
├── scripts/normalize-skills.mjs      # Migration/validation script from skills/*.json
├── tests/
│   ├── scorer.test.mjs               # Scoring engine unit tests
│   └── store.test.mjs                # Store & persistence tests
├── skills/                           # Archival raw/extracted CoP source data
└── TrimmedCoP2025-2028.pdf           # Reference MAG Code of Points PDF
```

## Running Locally

Because the app fetches JSON data files from `data/`, serve the repository over a local static HTTP server rather than opening `index.html` via `file://`:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000/` in your browser.

## Running Tests

Requires Node.js (tested on Node 24) with no external npm dependencies:

```bash
node --test
```

To regenerate and validate `data/skills/*.json` from the archival `skills/*.json` files:

```bash
node scripts/normalize-skills.mjs
```

### Disclaimer

This project is intended for **educational and research purposes only**.

- **Accuracy**: While every effort has been made to ensure data integrity, this tool should not be used as the sole authority for official competition scoring. Always refer to the most recent FIG and USAG publications for final rule interpretations.
- **Intellectual Property**: All gymnastics skill descriptions and values are the property of the International Gymnastics Federation (FIG) and respective national governing bodies. This project is not affiliated with, endorsed by, or sponsored by the FIG or USAG.
- **Fair Use**: Use of the technical materials within this repository is intended to fall under "fair use" for non-commercial, educational development.
