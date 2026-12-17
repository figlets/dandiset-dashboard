// The starting project of every dashboard: the files in template/ (a standalone Vite app you can also
// run on its own), with the dandiset and the current figlets release filled in.

export type FileMap = Record<string, string>;

const RAW = import.meta.glob(
  ["../../template/**/*", "!../../template/node_modules/**", "!../../template/dist/**", "!../../template/package-lock.json"],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

const TEMPLATE: FileMap = Object.fromEntries(
  Object.entries(RAW).map(([path, content]) => [path.replace(/^\.\.\/\.\.\/template\//, ""), content]),
);

// ---- figlets: not on npm; versions.json names the current release (a jsDelivr URL npm can fetch in a WebContainer) ----
const FIGLETS_SITE = "https://figlets.github.io/lib1";
const FIGLETS_FALLBACK = "https://cdn.jsdelivr.net/gh/figlets/lib1@v0.3.0/releases/figlets-lib1-0.3.0.tgz";
const MIN_FIGLETS = [0, 3, 0];
let figletsUrl: Promise<string> | null = null;

function atLeast(url: string, min: number[]): boolean {
  const m = /lib1-(\d+)\.(\d+)\.(\d+)\.tgz/.exec(url) ?? /@v(\d+)\.(\d+)\.(\d+)/.exec(url);
  if (!m) return true; // e.g. figlets-lib1-latest.tgz
  const v = [Number(m[1]), Number(m[2]), Number(m[3])];
  for (let i = 0; i < 3; i++) if (v[i] !== min[i]) return v[i] > min[i];
  return true;
}
let figletsAt = 0;

export function figletsInstallUrl(): Promise<string> {
  if (!figletsUrl || Date.now() - figletsAt > 60_000) {
    figletsAt = Date.now();
    figletsUrl = Promise.race([
      fetch(`${FIGLETS_SITE}/versions.json`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((v: { install?: string }) => v.install || Promise.reject())
        // The template and the agent rely on lib1 0.3.0 (dandi, volume, baked data): never install an older release.
        .then((url) => (atLeast(url, MIN_FIGLETS) ? url : Promise.reject())),
      new Promise<string>((_, reject) => setTimeout(reject, 4000)),
    ]).catch(() => FIGLETS_FALLBACK);
  }
  return figletsUrl;
}

export async function dashboardFiles(opts: { dandisetId: string; version: string; title?: string }): Promise<FileMap> {
  const files = { ...TEMPLATE };
  files["src/dashboard.config.ts"] = files["src/dashboard.config.ts"]
    .replace(/dandisetId: "[^"]*"/, `dandisetId: ${JSON.stringify(opts.dandisetId)}`)
    .replace(/version: "[^"]*"/, `version: ${JSON.stringify(opts.version)}`)
    .replace(/title: "[^"]*"/, `title: ${JSON.stringify(opts.title ?? "")}`);
  const pkg = JSON.parse(files["package.json"]);
  pkg.name = `dandiset-${opts.dandisetId}-dashboard`;
  pkg.dependencies["@figlets/lib1"] = await figletsInstallUrl();
  files["package.json"] = JSON.stringify(pkg, null, 2) + "\n";
  return files;
}
