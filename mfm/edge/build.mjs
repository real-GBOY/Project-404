// Build the Cloudflare Worker for the MFM Workspace (API + dashboard on one origin).
//
//   1. Compile the backend exactly as for Node (tsc keeps decorator metadata, which Nest's
//      dependency injection needs and esbuild cannot emit), via mfm/backend/scripts/build.mjs.
//   2. Build the dashboard (Vite) into mfm/web/dist, served by the Worker's assets binding.
//   3. Stage the compiled backend in .build/ and swap in the three Workers-specific modules
//      (DB pool, password hasher, email channel). Core's source files are never edited; only
//      this staging copy differs.
//   4. Wrangler bundles .build/edge/worker.mjs (see wrangler.jsonc for the stubbed packages).
import { execFileSync } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const backend = resolve(here, "../backend");
const web = resolve(here, "../web");
const stage = resolve(here, ".build");
const skipWeb = process.argv.includes("--api-only");

const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: "inherit" });
// npm is a .cmd script on Windows; run its JS entry with this Node instead of going through a shell.
const npm = (args, cwd) => run(process.execPath, [process.env.npm_execpath ?? join(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"), ...args], cwd);

console.log("› compiling backend (tsc)");
run(process.execPath, ["scripts/build.mjs"], backend);

if (!skipWeb) {
  console.log("› building dashboard (vite)");
  npm(["run", "build"], web);
}

console.log("› staging worker sources in .build/");
await rm(stage, { recursive: true, force: true });
await cp(join(backend, "dist"), stage, { recursive: true });
await mkdir(join(stage, "edge"), { recursive: true });
for (const f of await readdir(join(here, "src"))) await cp(join(here, "src", f), join(stage, "edge", f));

// Workers replacements for Node-only Core modules (same exports, same contracts).
const swaps = [
  ["edge-pool.mjs", "core/kernel/db/pool.js"],
  ["password-hasher.mjs", "core/identity/infrastructure/password-hasher.js"],
  ["email-channel.mjs", "core/notifications/infrastructure/email-channel.js"],
  ["edge-migrate.mjs", "core/kernel/db/migrate.js"],
];
for (const [from, to] of swaps) {
  const target = join(stage, to);
  if (!existsSync(target)) throw new Error(`Expected Core module ${to} in the compiled backend; Core changed, update build.mjs.`);
  await writeFile(target, await readFile(join(here, "src", from), "utf8"));
}

// The entry imports the staged backend, not mfm/backend/dist.
const entry = join(stage, "edge", "worker.mjs");
const src = (await readFile(entry, "utf8")).replaceAll("../../backend/dist/", "../").replaceAll("./edge-pool.mjs", "../core/kernel/db/pool.js");
await writeFile(entry, src);

console.log("✓ worker staged → mfm/edge/.build/edge/worker.mjs (wrangler bundles it)");
