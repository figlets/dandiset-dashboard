import { useEffect, useRef, useState } from "react";
import { fmtBytes, getDandiset, parseDandisetId, preferredVersion, searchDandisets, type DandisetEntry } from "../lib/dandi";

interface Props {
  aiReady: boolean;
  aiLabel: string;
  onCreate: (d: { dandisetId: string; version: string; name: string; instructions: string }) => Promise<void>;
  onOpenSettings: () => void;
  onClose: () => void;
}

/** Pick a dandiset (search the archive or paste an id / URL), add optional guidance, create. */
export default function NewDashboardModal({ aiReady, aiLabel, onCreate, onOpenSettings, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DandisetEntry[] | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<DandisetEntry | null>(null);
  const [instructions, setInstructions] = useState("");
  const [creating, setCreating] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !creating && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, creating]);

  // Search as you type (or look up a pasted id / URL directly).
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setError(null);
      try {
        const id = parseDandisetId(query);
        if (id && /\d{6}/.test(query.trim().slice(0, 40))) {
          const d = await getDandiset(id, ctrl.signal);
          setResults([d]);
          setCount(1);
        } else {
          const r = await searchDandisets(query, ctrl.signal);
          setResults(r.results);
          setCount(r.count);
        }
      } catch (e) {
        if ((e as Error)?.name !== "AbortError") setError((e as Error)?.message ?? String(e));
      }
    }, query ? 300 : 0);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query]);

  const create = async () => {
    if (!picked) return;
    setCreating(true);
    setError(null);
    try {
      const v = preferredVersion(picked);
      await onCreate({ dandisetId: picked.identifier, version: v.version, name: v.name, instructions });
    } catch (e) {
      setError((e as Error)?.message ?? String(e));
      setCreating(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !creating && onClose()}>
      <div className="modal new-modal" role="dialog" aria-modal="true" aria-labelledby="new-title">
        <header className="modal-header">
          <h2 id="new-title">New dashboard</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose} disabled={creating}>
            ×
          </button>
        </header>

        {!picked ? (
          <section className="settings-section">
            <p className="hint">Choose a dandiset from the DANDI Archive. Search by title, keyword, species or technique, or paste a dandiset id or URL.</p>
            <input
              ref={inputRef}
              className="search-input"
              autoFocus
              type="search"
              placeholder="e.g. hippocampus, Neuropixels, 000232"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {error && <div className="banner error">{error}</div>}
            <div className="dandiset-list" role="listbox" aria-label="Dandisets">
              {!results && !error && <div className="hint">Loading…</div>}
              {results?.length === 0 && <div className="hint">No dandisets match.</div>}
              {results?.map((d) => {
                const v = preferredVersion(d);
                return (
                  <button key={d.identifier} role="option" aria-selected={false} className="dandiset-row" onClick={() => setPicked(d)}>
                    <span className="dandiset-row-main">
                      <span className="dandiset-row-name">{v.name || "(untitled)"}</span>
                      <span className="dandiset-row-meta">
                        <code>DANDI:{d.identifier}</code>
                        <span>{v.version === "draft" ? "draft" : `v${v.version}`}</span>
                        <span>{v.asset_count.toLocaleString()} files</span>
                        <span>{fmtBytes(v.size)}</span>
                        {d.contact_person && <span>{d.contact_person}</span>}
                      </span>
                    </span>
                    <span className="dandiset-row-go">›</span>
                  </button>
                );
              })}
              {results && count > results.length && (
                <div className="hint">
                  Showing {results.length} of {count.toLocaleString()}. Refine the search to see others.
                </div>
              )}
            </div>
          </section>
        ) : (
          <section className="settings-section">
            <div className="picked">
              <div>
                <div className="dandiset-row-name">{preferredVersion(picked).name}</div>
                <div className="dandiset-row-meta">
                  <code>DANDI:{picked.identifier}</code>
                  <span>{preferredVersion(picked).version === "draft" ? "draft (no published version yet)" : `version ${preferredVersion(picked).version}`}</span>
                  <span>{preferredVersion(picked).asset_count.toLocaleString()} files</span>
                  <span>{fmtBytes(preferredVersion(picked).size)}</span>
                  <a href={`https://dandiarchive.org/dandiset/${picked.identifier}`} target="_blank" rel="noreferrer">
                    DANDI Archive ↗
                  </a>
                </div>
              </div>
              <button className="link-btn" onClick={() => setPicked(null)} disabled={creating}>
                Change
              </button>
            </div>
            <label className="field-label" htmlFor="instructions">
              Anything the dashboard should focus on? <span className="hint">(optional)</span>
            </label>
            <textarea
              id="instructions"
              rows={4}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="e.g. Emphasise behaviour: trial outcomes per session and the animals' running speed. Skip the raw ephys."
              disabled={creating}
            />
            <p className="hint">
              The agent ({aiLabel}) explores the dandiset's metadata and a few of its NWB files, then builds a first
              dashboard here. Afterwards you can chat with it to change anything.
            </p>
            {error && <div className="banner error">{error}</div>}
            <div className="confirm-actions">
              {!aiReady && (
                <button className="btn" onClick={onOpenSettings}>
                  Set up AI first
                </button>
              )}
              <button className="btn btn-primary" onClick={create} disabled={creating}>
                {creating ? "Creating…" : aiReady ? "Create dashboard" : "Create without AI"}
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
