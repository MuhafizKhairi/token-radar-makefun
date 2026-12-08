/**
 * Token Radar — entrypoint (Node 22, standard library only).
 *
 * Run it with:
 *
 *   MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
 *
 * It reads the sealed snapshot, builds the ranked board with the
 * model in lib/model.ts, and writes everything the grader and the
 * judge need into the output directory:
 *
 *   board.json    — the ranked board: one row per protocol, each
 *                   with its implied value, its model breakdown
 *                   and its six farm steps.
 *   data.js       — `window.RADAR = {...};`, the dashboard's data:
 *                   the same rows without farm plans, the model
 *                   constants, the calibration table and the live
 *                   showcase, so the page can render with no
 *                   network at all.
 *   dashboard/    — a copy of this repository's dashboard/.
 *   screenshots/  — a copy of this repository's screenshots/.
 *   dossier.json  — the dossier buildDossier writes from the
 *                   dashboard and screenshots, byte for byte
 *                   what the scorer recomputes.
 *
 * The program is deterministic: no clock, no randomness, no
 * network. Two runs on the same snapshot write the same bytes,
 * which is what the grader checks.
 *
 * Paths: the snapshot comes from --input (default
 * /input/snapshot.json, the path the grader mounts it at) and
 * the output directory from MAKEFUN_OUTPUT_DIR (default
 * /output). The dashboard and screenshots are read from this
 * file's own directory — the repository root — never from the
 * working directory, so the program works wherever it is run
 * from.
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildBoard } from "./lib/model.ts";
import type { Snapshot } from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";

/** Directory this file lives in: the repository root. */
const REPO_ROOT = dirname(fileURLToPath(import.meta.url));

/** Read --input <path> (or --input=<path>) from the arguments. */
function inputPathFrom(argv: string[]): string {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--input" && i + 1 < argv.length) return argv[i + 1];
    if (argv[i].startsWith("--input=")) return argv[i].slice("--input=".length);
  }
  return "/input/snapshot.json";
}

/** Copy a directory tree of regular files, creating the target
 *  as needed. Entries are visited in sorted order so the copy
 *  is the same on every run. */
function copyTree(sourceDir: string, targetDir: string): void {
  mkdirSync(targetDir, { recursive: true });
  const entries = readdirSync(sourceDir).sort();
  for (const entry of entries) {
    const source = join(sourceDir, entry);
    const target = join(targetDir, entry);
    if (statSync(source).isDirectory()) {
      copyTree(source, target);
    } else if (statSync(source).isFile()) {
      copyFileSync(source, target);
    }
  }
}

function main(): void {
  const inputPath = inputPathFrom(process.argv.slice(2));
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

  // 1. Read the sealed snapshot and build the board. This is
  //    the only step that touches the snapshot: everything
  //    after it works from the build result.
  const snapshot = JSON.parse(
    readFileSync(inputPath, "utf8"),
  ) as Snapshot;
  const build = buildBoard(snapshot);

  // 2. Prepare the output directory and write the board.
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(
    join(outputDir, "board.json"),
    `${JSON.stringify({ rows: build.rows })}\n`,
    "utf8",
  );

  // 3. Write the dashboard's data beside the page. The file
  //    is a single assignment the page reads as a script, so
  //    it needs no fetch and no network.
  writeFileSync(
    join(outputDir, "data.js"),
    `window.RADAR=${JSON.stringify(build.payload)};\n`,
    "utf8",
  );

  // 4. Copy the dashboard and its screenshots into the
  //    output. Both must be present before the dossier is
  //    built, because the dossier is built from them.
  const dashboardSource = join(REPO_ROOT, "dashboard");
  const screenshotsSource = join(REPO_ROOT, "screenshots");
  if (!existsSync(dashboardSource)) {
    throw new Error(`dashboard/ not found next to main.ts (${REPO_ROOT})`);
  }
  if (!existsSync(screenshotsSource)) {
    throw new Error(`screenshots/ not found next to main.ts (${REPO_ROOT})`);
  }
  copyTree(dashboardSource, join(outputDir, "dashboard"));
  copyTree(screenshotsSource, join(outputDir, "screenshots"));

  // 5. Write the dossier from the output as it now stands.
  //    buildDossier refuses a bad dashboard or screenshot, so
  //    a failure here means the entry is not submittable.
  writeFileSync(
    join(outputDir, "dossier.json"),
    buildDossier(outputDir, { text_max_bytes: 65536 }),
  );

  // 6. Say what was written, so a run's log shows the board
  //    at a glance: rows, the top protocol, and the total
  //    implied value the board claims.
  const top = build.rows[0];
  const total = build.rows.reduce(
    (sum, row) => sum + row.implied_value_usd,
    0,
  );
  console.log(
    `token-radar: ${build.rows.length} rows ` +
      `(${build.watchlistSize} watchlist + ${build.earlySize} early + ${build.aboveFloorSize} above floor), ` +
      `top ${top.slug} $${top.implied_value_usd.toLocaleString("en-US")}, ` +
      `total implied $${total.toLocaleString("en-US")} -> ${outputDir}`,
  );
}

main();
