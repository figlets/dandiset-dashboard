// DANDI for the builder itself: searching dandisets, and the agent's data-exploration tools
// (metadata, file listings, NWB structure and small reads). Runs in this page, not in the sandbox.
import { RemoteH5 } from "@figlets/lib1/nwb";

const API = "https://api.dandiarchive.org/api";

export type VersionSummary = { version: string; name: string; asset_count: number; size: number; status?: string; modified?: string };
export type DandisetEntry = {
  identifier: string;
  created: string;
  modified: string;
  embargo_status?: string;
  contact_person?: string;
  draft_version?: VersionSummary | null;
  most_recent_published_version?: VersionSummary | null;
};

async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url.startsWith("http") ? url : API + url, { signal });
  if (!r.ok) throw new Error(`DANDI API ${r.status} for ${url.replace(API, "")}`);
  return r.json() as Promise<T>;
}

/** The version a dashboard should show: the newest published one, else the draft. */
export function preferredVersion(d: DandisetEntry): VersionSummary {
  return d.most_recent_published_version ?? d.draft_version ?? { version: "draft", name: "", asset_count: 0, size: 0 };
}

export async function searchDandisets(query: string, signal?: AbortSignal): Promise<{ count: number; results: DandisetEntry[] }> {
  const q = query.trim();
  const params = new URLSearchParams({ page_size: "25", empty: "false", embargoed: "false", draft: "true", ordering: "-modified" });
  if (q) params.set("search", q);
  return get(`/dandisets/?${params}`, signal);
}

export function getDandiset(id: string, signal?: AbortSignal): Promise<DandisetEntry> {
  return get(`/dandisets/${id}/`, signal);
}

/** "000232", "DANDI:000232", "https://dandiarchive.org/dandiset/000232/0.240510.2038" → "000232" */
export function parseDandisetId(text: string): string | null {
  const m = /(?:dandiset\/|DANDI:\s*|^\s*)(\d{6})\b/i.exec(text.trim());
  return m ? m[1] : null;
}

export function fmtBytes(b: number): string {
  if (!Number.isFinite(b)) return "–";
  const u = ["B", "kB", "MB", "GB", "TB", "PB"];
  let i = 0;
  while (b >= 1000 && i < u.length - 1) {
    b /= 1000;
    i++;
  }
  return `${b < 10 && i ? b.toFixed(1) : Math.round(b)} ${u[i]}`;
}

// ---- agent tools ----

/** The dandiset's metadata, trimmed to what helps design a dashboard. */
export async function dandisetInfoText(id: string, version: string): Promise<string> {
  const m = await get<Record<string, any>>(`/dandisets/${id}/versions/${version}/`);
  const s = m.assetsSummary ?? {};
  const names = (xs: any[] | undefined) => (xs ?? []).map((x) => x?.name ?? x).filter(Boolean).join("; ");
  const lines = [
    `DANDI:${id} version ${version}`,
    `Name: ${m.name}`,
    `Description: ${String(m.description ?? "").slice(0, 4000)}`,
    `Files: ${s.numberOfFiles ?? "?"}, size: ${fmtBytes(s.numberOfBytes ?? NaN)}, subjects: ${s.numberOfSubjects ?? "?"}` +
      (s.numberOfSamples ? `, samples: ${s.numberOfSamples}` : "") +
      (s.numberOfCells ? `, cells: ${s.numberOfCells}` : ""),
    `Species: ${names(s.species)}`,
    `Approach: ${names(s.approach)}`,
    `Measurement techniques: ${names(s.measurementTechnique)}`,
    `Data standards: ${names(s.dataStandard)}`,
    `Variables measured: ${(s.variableMeasured ?? []).join("; ")}`,
    `Keywords: ${(m.keywords ?? []).join("; ")}`,
    `About: ${names(m.about)}`,
    `Contributors: ${(m.contributor ?? []).map((c: any) => `${c.name}${c.roleName?.length ? ` (${c.roleName.map((r: string) => r.replace("dcite:", "")).join(", ")})` : ""}`).join("; ")}`,
    `License: ${(m.license ?? []).join(", ")}`,
    `Related resources: ${(m.relatedResource ?? []).map((r: any) => `${String(r.relation ?? "").replace("dcite:", "")} ${r.name ?? ""} ${r.url ?? r.identifier ?? ""}`.trim()).join("; ")}`,
    m.protocol?.length ? `Protocols: ${m.protocol.join("; ")}` : "",
    m.citation ? `Citation: ${m.citation}` : "",
  ];
  return lines.filter((l) => l && !/: $/.test(l)).join("\n");
}

type Asset = { asset_id: string; path: string; size: number };

const assetCache = new Map<string, Promise<{ total: number; assets: Asset[] }>>();
function listAssets(id: string, version: string, glob: string | undefined, max: number) {
  const key = `${id}/${version}/${glob ?? ""}/${max}`;
  let p = assetCache.get(key);
  if (!p) {
    p = (async () => {
      const assets: Asset[] = [];
      let total = 0;
      let url: string | null = `/dandisets/${id}/versions/${version}/assets/?page_size=1000&order=path${glob ? `&glob=${encodeURIComponent(glob)}` : ""}`;
      while (url && assets.length < max) {
        const j: { count: number; next: string | null; results: Asset[] } = await get(url);
        total = j.count;
        assets.push(...j.results);
        url = j.next;
      }
      return { total, assets: assets.slice(0, max) };
    })();
    p.catch(() => assetCache.delete(key));
    assetCache.set(key, p);
  }
  return p;
}

/** A summary of the files (counts by extension, subjects, sessions) and a sample of paths with ids. */
export async function listAssetsText(id: string, version: string, opts: { glob?: string; limit?: number }): Promise<string> {
  const limit = Math.min(Math.max(opts.limit ?? 60, 1), 500);
  const { total, assets } = await listAssets(id, version, opts.glob, 5000);
  const byExt = new Map<string, { n: number; bytes: number }>();
  const subjects = new Set<string>();
  const sessions = new Set<string>();
  for (const a of assets) {
    const name = a.path.split("/").pop() ?? "";
    const ext = /(\.nwb\.zarr|\.ome\.zarr|\.nii\.gz|\.[A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase() ?? "(none)";
    const e = byExt.get(ext) ?? { n: 0, bytes: 0 };
    e.n++;
    e.bytes += a.size;
    byExt.set(ext, e);
    const sub = /sub-([^_/]+)/.exec(a.path)?.[1];
    const ses = /ses-([^_/.]+)/.exec(a.path)?.[1];
    if (sub) subjects.add(sub);
    if (sub && ses) sessions.add(`${sub}/${ses}`);
  }
  const sizes = assets.map((a) => a.size).sort((x, y) => x - y);
  const lines = [
    `${total} files${opts.glob ? ` matching ${opts.glob}` : ""}${assets.length < total ? ` (summary of the first ${assets.length})` : ""}.`,
    `By extension: ${[...byExt].map(([ext, e]) => `${ext} ${e.n} (${fmtBytes(e.bytes)})`).join(", ")}`,
    subjects.size ? `Subjects (sub-…): ${subjects.size}${subjects.size <= 30 ? ` [${[...subjects].join(", ")}]` : ""}` : "No sub-… entities in paths.",
    sessions.size ? `Subject/session pairs (ses-…): ${sessions.size}` : "",
    sizes.length ? `File size: min ${fmtBytes(sizes[0])}, median ${fmtBytes(sizes[sizes.length >> 1])}, max ${fmtBytes(sizes[sizes.length - 1])}` : "",
    "",
    `First ${Math.min(limit, assets.length)} files (asset_id  size  path):`,
    ...spread(assets, limit).map((a) => `${a.asset_id}  ${fmtBytes(a.size)}  ${a.path}`),
  ];
  return lines.filter((l) => l !== null).join("\n");
}

/** Up to n items spread over the list (first ones, then evenly), so a sample covers several subjects. */
function spread<T>(xs: T[], n: number): T[] {
  if (xs.length <= n) return xs;
  const h = Math.ceil(n / 2);
  const rest = n - h;
  const out = xs.slice(0, h);
  const step = (xs.length - h) / rest;
  for (let i = 0; i < rest; i++) out.push(xs[h + Math.floor(i * step)]);
  return out;
}

export async function assetMetaText(assetId: string): Promise<string> {
  const m = await get<Record<string, unknown>>(`/assets/${assetId}/`);
  delete (m as any).digest;
  delete (m as any).contentUrl;
  const text = JSON.stringify(m, null, 1);
  return text.length > 12000 ? text.slice(0, 12000) + "\n…(truncated)" : text;
}

// ---- NWB files, read with figlets' RemoteH5 (range requests in workers) ----

const files = new Map<string, Promise<RemoteH5>>();

async function resolveAsset(dandisetId: string, version: string, ref: string): Promise<string> {
  if (/^[0-9a-f-]{36}$/i.test(ref)) return ref;
  const { assets } = await listAssets(dandisetId, version, ref, 2);
  if (!assets.length) throw new Error(`No file matches "${ref}". Pass an asset_id from dandi_list_assets.`);
  return assets[0].asset_id;
}

function openNwb(assetId: string): Promise<RemoteH5> {
  let p = files.get(assetId);
  if (!p) {
    p = (async () => {
      const m = await get<{ contentUrl?: string[]; contentSize?: number; path?: string }>(`/assets/${assetId}/`);
      if (m.path && !m.path.endsWith(".nwb")) throw new Error(`${m.path} is not an HDF5 NWB file.`);
      const url = (m.contentUrl ?? []).find((u) => u.includes("s3.amazonaws.com")) ?? m.contentUrl?.[0];
      if (!url) throw new Error("The asset has no download URL.");
      const h5 = new RemoteH5(url, m.contentSize ?? 0, 2);
      await h5.opened;
      return h5;
    })();
    p.catch(() => files.delete(assetId));
    files.set(assetId, p);
    // keep at most a few files open
    if (files.size > 4) {
      const [oldest] = files.keys();
      files.get(oldest)?.then((h) => h.close(), () => {});
      files.delete(oldest);
    }
  }
  return p;
}

function attrText(v: unknown): string {
  if (typeof v === "string") return v.length > 120 ? v.slice(0, 117) + "…" : v;
  if (typeof v === "number" || typeof v === "bigint" || typeof v === "boolean") return String(v);
  if (Array.isArray(v) || ArrayBuffer.isView(v)) {
    const arr = Array.from(v as ArrayLike<unknown>);
    return `[${arr.slice(0, 6).map(attrText).join(", ")}${arr.length > 6 ? ", …" : ""}]`;
  }
  return v === null || v === undefined ? "" : "{…}";
}

/**
 * The structure of an NWB file: groups (with neurodata_type and description), datasets (shape, dtype,
 * unit / conversion / rate where set), down to `depth` levels below `root`, at most `maxNodes` entries.
 */
export async function nwbTreeText(dandisetId: string, version: string, ref: string, root = "/", depth = 4, maxNodes = 400): Promise<string> {
  const assetId = await resolveAsset(dandisetId, version, ref);
  const h5 = await openNwb(assetId);
  const out: string[] = [`NWB file ${assetId}${ref !== assetId ? ` (${ref})` : ""}, from ${root}:`];
  let count = 0;
  const SKIP_DEEP = /^\/(specifications|general\/(devices|extracellular_ephys\/[^/]+|optophysiology\/[^/]+))$/;
  // Long runs of siblings (e.g. 200 TimeSeries named trial_0…trial_199) are summarised after a few.
  const MAX_CHILDREN = 15;
  const SHOWN = 5;
  const walk = async (path: string, level: number, isTable: boolean) => {
    if (count >= maxNodes) return;
    let keys: string[];
    try {
      keys = await h5.keys(path);
    } catch {
      return;
    }
    const indent = "  ".repeat(level);
    const limit = isTable ? 80 : MAX_CHILDREN;
    const shown = keys.length > limit ? keys.slice(0, SHOWN) : keys;
    for (const k of shown) {
      if (count >= maxNodes) {
        out.push(`${indent}… (stopped after ${maxNodes} entries; call again with a deeper root)`);
        return;
      }
      const p = path === "/" ? `/${k}` : `${path}/${k}`;
      const info = await h5.info(p).catch(() => null);
      count++;
      const a = (info?.attrs ?? {}) as Record<string, unknown>;
      const desc = typeof a.description === "string" && a.description && a.description !== "no description" ? ` "${attrText(a.description)}"` : "";
      if (info?.kind === "dataset") {
        const extras = ["unit", "conversion", "rate", "resolution", "starting_time"]
          .filter((key) => a[key] !== undefined)
          .map((key) => `${key}=${attrText(a[key])}`);
        out.push(`${indent}${k}  [${(info.shape ?? []).join("×") || "scalar"}] ${info.dtype ?? ""}${extras.length ? " " + extras.join(" ") : ""}${desc}`);
      } else {
        const type = typeof a.neurodata_type === "string" ? ` (${a.neurodata_type})` : "";
        const hasCols = Array.isArray(a.colnames) || ArrayBuffer.isView(a.colnames);
        const cols = hasCols ? ` columns: ${Array.from(a.colnames as ArrayLike<string>).join(", ")}` : "";
        const deeper = level + 1 < depth && !SKIP_DEEP.test(p);
        out.push(`${indent}${k}/${type}${desc}${cols}${deeper ? "" : " …"}`);
        if (deeper) await walk(p, level + 1, hasCols);
      }
    }
    if (shown.length < keys.length) {
      const rest = keys.slice(shown.length);
      out.push(`${indent}… and ${rest.length} more like these (${rest.slice(0, 2).join(", ")} … ${rest[rest.length - 1]}); pass root="${path === "/" ? "" : path}/<name>" to look inside one`);
    }
  };
  await walk(root === "/" ? "/" : root.replace(/\/+$/, ""), 0, false);
  return out.join("\n");
}

/** Read (part of) one dataset: scalars and strings fully, arrays the first `count` elements (or a slice). */
export async function nwbReadText(dandisetId: string, version: string, ref: string, path: string, start = 0, count = 20): Promise<string> {
  const assetId = await resolveAsset(dandisetId, version, ref);
  const h5 = await openNwb(assetId);
  const info = await h5.info(path);
  if (!info) throw new Error(`${path} not found in the file.`);
  if (info.kind !== "dataset") {
    const keys = await h5.keys(path);
    return `${path} is a group (${String(info.attrs?.neurodata_type ?? "")}) with: ${keys.join(", ")}\nattributes: ${Object.entries(info.attrs ?? {}).map(([k, v]) => `${k}=${attrText(v)}`).join("; ")}`;
  }
  const shape = info.shape ?? [];
  const n = Math.min(Math.max(count, 1), 500);
  const rows = shape.length ? shape[0] : 1;
  const slice: [number, number] | undefined = shape.length ? [Math.min(start, rows), Math.min(start + n, rows)] : undefined;
  const r = await h5.read(path, slice ? { slice } : {});
  const v = r.value as unknown;
  let text: string;
  if (typeof v === "string" || typeof v === "number" || typeof v === "bigint" || typeof v === "boolean") text = String(v);
  else if (Array.isArray(v) || ArrayBuffer.isView(v)) {
    const arr = Array.from(v as ArrayLike<unknown>);
    const cols = shape.length > 1 ? shape.slice(1).reduce((a, b) => a * b, 1) : 1;
    text =
      cols > 1
        ? Array.from({ length: Math.ceil(arr.length / cols) }, (_, i) => arr.slice(i * cols, i * cols + Math.min(cols, 16)).map(attrText).join(", ") + (cols > 16 ? ", …" : "")).join("\n")
        : arr.map(attrText).join(", ");
  } else text = JSON.stringify(v)?.slice(0, 4000) ?? String(v);
  const attrs = Object.entries(info.attrs ?? {}).map(([k, val]) => `${k}=${attrText(val)}`).join("; ");
  return `${path}  shape [${shape.join("×") || "scalar"}] ${info.dtype ?? ""}${slice ? `, rows ${slice[0]}–${slice[1] - 1}` : ""}\nattributes: ${attrs || "(none)"}\nvalues:\n${text.slice(0, 8000)}`;
}
