import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import type { Backend, Settings } from "../lib/storage";
import { formatPrice, startOAuth, suggestedModels, type ModelInfo } from "../lib/openrouter";
import { helper, HELPER_COMMAND, HELPER_COMMAND_FROM_CLONE } from "../lib/helper";

const CLAUDE_MODELS: { id: string; label: string }[] = [
  { id: "", label: "Default (your Claude Code setting)" },
  { id: "sonnet", label: "Sonnet" },
  { id: "opus", label: "Opus" },
  { id: "haiku", label: "Haiku (fastest)" },
  { id: "fable", label: "Fable" },
];

/** Connect to the local helper, which runs the agent on the user's own Claude Code. */
function ClaudeCodeSection({ sectionRef, settings, onChange }: { sectionRef: RefObject<HTMLElement | null>; settings: Settings; onChange: (p: Partial<Settings>) => void }) {
  const link = useSyncExternalStore(helper.subscribe, helper.getState);
  const [code, setCode] = useState(link.code);
  const active = link.status === "connected" || link.status === "connecting";
  const connect = () => code.trim() && helper.connect(code);

  return (
    <section className="settings-section" ref={sectionRef}>
      <h3>Claude Code (your Claude subscription)</h3>
      <p className="hint">
        Runs the agent on the Claude Code installed on this computer, with your own login. Start the helper in a
        terminal, then paste the pairing code it prints (or open the link it prints). Claude gets no access to your
        computer: its only tools are this page's (the in-browser sandbox and DANDI). The connection goes only to
        127.0.0.1. For your own use: don't run the helper for other people's use of this page.
      </p>
      <div className="cmd-box">
        <code>{HELPER_COMMAND}</code>
        <button className="btn btn-small" onClick={() => navigator.clipboard?.writeText(HELPER_COMMAND)}>
          Copy
        </button>
      </div>
      <div className="key-row">
        <input
          placeholder="Pairing code, e.g. 51745-k3f9x2p8q7"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && connect()}
          autoComplete="off"
          spellCheck={false}
          disabled={active}
        />
        {active ? (
          <button className="btn" onClick={() => helper.disconnect()}>
            Disconnect
          </button>
        ) : (
          <button className="btn btn-primary" onClick={connect} disabled={!code.trim()}>
            Connect
          </button>
        )}
      </div>
      <div className="key-actions">
        <label className="inline-field">
          Model
          <select value={settings.claudeModel} onChange={(e) => onChange({ claudeModel: e.target.value })}>
            {CLAUDE_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <span className={"key-status bridge-status " + (link.mismatch ? "error" : link.status)}>
          {link.status === "off" ? "Not connected" : link.message || link.status}
        </span>
      </div>
      <details className="bridge-setup">
        <summary>Notes</summary>
        <span>
          Needs Node 18+ and Claude Code installed and logged in (run <code>claude</code> once). From a clone of this
          repository you can also run <code>{HELPER_COMMAND_FROM_CLONE}</code> (after <code>npm install</code> in
          helper/).
        </span>
        <span>
          Chrome and Firefox ask once to let this site reach your device; allow it. Safari blocks this from the https
          site: run the builder locally (<code>npm run dev</code>) to use Claude Code with Safari.
        </span>
        <span>If ANTHROPIC_API_KEY is set where the helper runs, it is ignored (pass --use-api-key to use it).</span>
      </details>
    </section>
  );
}

export type SettingsFocus = false | "ai" | "figpack";

interface Props {
  settings: Settings;
  focus: SettingsFocus;
  models: ModelInfo[] | null;
  modelsError: string | null;
  onChange: (patch: Partial<Settings>) => void;
  onClose: () => void;
}

type SortKey = "price" | "newest" | "name";

export default function SettingsModal({ settings, focus, models, modelsError, onChange, onClose }: Props) {
  const [keyDraft, setKeyDraft] = useState(settings.apiKey);
  const [figpackDraft, setFigpackDraft] = useState(settings.figpackApiKey);
  const [showFigpack, setShowFigpack] = useState(false);
  const figpackRef = useRef<HTMLElement>(null);
  const claudeRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const target = focus === "figpack" ? figpackRef.current : focus === "ai" && settings.backend === "claude-code" ? claudeRef.current : null;
    if (target) {
      target.scrollIntoView({ block: "nearest" });
      target.querySelector("input")?.focus();
    }
  }, [focus]);
  const [showKey, setShowKey] = useState(false);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"suggested" | "all">("suggested");
  const [sort, setSort] = useState<SortKey>("price");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const suggested = useMemo(() => (models ? suggestedModels(models) : []), [models]);

  const list = useMemo(() => {
    if (!models) return [];
    const q = query.trim().toLowerCase();
    const base = view === "suggested" && !q ? suggested : models;
    const filtered = q ? base.filter((m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)) : base;
    return [...filtered].sort((a, b) =>
      sort === "price"
        ? a.promptPrice + a.completionPrice - (b.promptPrice + b.completionPrice)
        : sort === "newest"
          ? b.created - a.created
          : a.name.localeCompare(b.name),
    );
  }, [models, suggested, query, view, sort]);

  const saveKey = () => onChange({ apiKey: keyDraft.trim() });

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="modal-header">
          <h2 id="settings-title">Settings</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </header>

        <section className="settings-section">
          <h3>AI</h3>
          <div className="segmented backend-switch" role="radiogroup" aria-label="AI backend">
            {(
              [
                ["openrouter", "OpenRouter API key"],
                ["claude-code", "Claude Code on this computer"],
              ] as [Backend, string][]
            ).map(([id, label]) => (
              <button key={id} role="radio" aria-checked={settings.backend === id} className={settings.backend === id ? "active" : ""} onClick={() => onChange({ backend: id })}>
                {label}
              </button>
            ))}
          </div>
        </section>

        {settings.backend === "claude-code" && <ClaudeCodeSection sectionRef={claudeRef} settings={settings} onChange={onChange} />}

        {settings.backend === "openrouter" && (
        <section className="settings-section">
          <h3>OpenRouter API key</h3>
          <p className="hint">
            Usage is billed to your own OpenRouter account. The key is stored only in this browser and sent only to
            openrouter.ai.
          </p>
          <div className="key-row">
            <input
              type={showKey ? "text" : "password"}
              placeholder="sk-or-v1-…"
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && saveKey()}
              autoComplete="off"
              spellCheck={false}
            />
            <button className="btn" onClick={() => setShowKey(!showKey)}>
              {showKey ? "Hide" : "Show"}
            </button>
            <button className="btn btn-primary" onClick={saveKey} disabled={keyDraft.trim() === settings.apiKey}>
              Save
            </button>
          </div>
          <div className="key-actions">
            <button className="btn" onClick={() => startOAuth()}>
              Connect with OpenRouter
            </button>
            <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">
              Get a key ↗
            </a>
            {settings.apiKey && (
              <button
                className="link-btn danger"
                onClick={() => {
                  setKeyDraft("");
                  onChange({ apiKey: "" });
                }}
              >
                Remove key
              </button>
            )}
            <span className={"key-status " + (settings.apiKey ? "ok" : "")}>{settings.apiKey ? "Key saved" : "No key"}</span>
          </div>
        </section>
        )}


        {settings.backend === "openrouter" && (
        <section className="settings-section models-section">
          <h3>Model</h3>
          <p className="hint">Only models that support tool calling are listed. Prices are USD per 1M input / output tokens.</p>
          <div className="model-controls">
            <input type="search" placeholder="Search models…" value={query} onChange={(e) => setQuery(e.target.value)} />
            <div className="segmented">
              <button className={view === "suggested" ? "active" : ""} onClick={() => setView("suggested")}>
                Suggested
              </button>
              <button className={view === "all" ? "active" : ""} onClick={() => setView("all")}>
                All{models ? ` (${models.length})` : ""}
              </button>
            </div>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort models">
              <option value="price">Cheapest</option>
              <option value="newest">Newest</option>
              <option value="name">Name</option>
            </select>
          </div>
          <div className="model-list" role="listbox" aria-label="Models">
            {modelsError && <div className="banner error">{modelsError}</div>}
            {!models && !modelsError && <div className="hint">Loading models…</div>}
            {list.map((m) => {
              const family = suggested.find((s) => s.id === m.id)?.family;
              return (
                <button
                  key={m.id}
                  role="option"
                  aria-selected={m.id === settings.model}
                  className={"model-row" + (m.id === settings.model ? " selected" : "")}
                  onClick={() => onChange({ model: m.id })}
                >
                  <span className="model-row-main">
                    <span className="model-row-name">
                      {m.name}
                      {family && <span className="tag">{family}</span>}
                      {m.vision && (
                        <span className="tag" title="Accepts images: the agent can see screenshots of the preview">
                          images
                        </span>
                      )}
                    </span>
                    <code className="model-row-id">{m.id}</code>
                  </span>
                  <span className="model-row-price">
                    {formatPrice(m.promptPrice)} / {formatPrice(m.completionPrice)}
                    <small>{m.contextLength ? `${Math.round(m.contextLength / 1000)}K ctx` : ""}</small>
                  </span>
                </button>
              );
            })}
            {models && !list.length && <div className="hint">No models match.</div>}
          </div>
        </section>
        )}

        <section className="settings-section" ref={figpackRef}>
          <h3>figpack API key</h3>
          <p className="hint">
            Used by "Publish to figpack". Each publish becomes a new figure on figures.figpack.org. Figures expire
            after 24 hours unless you pin or renew them in figpack-manage. The key is stored only in this browser and
            sent only to figpack-api.figpack.org.
          </p>
          <div className="key-row">
            <input
              type={showFigpack ? "text" : "password"}
              placeholder="figpack API key"
              value={figpackDraft}
              onChange={(e) => setFigpackDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && onChange({ figpackApiKey: figpackDraft.trim() })}
              autoComplete="off"
              spellCheck={false}
            />
            <button className="btn" onClick={() => setShowFigpack(!showFigpack)}>
              {showFigpack ? "Hide" : "Show"}
            </button>
            <button
              className="btn btn-primary"
              onClick={() => onChange({ figpackApiKey: figpackDraft.trim() })}
              disabled={figpackDraft.trim() === settings.figpackApiKey}
            >
              Save
            </button>
          </div>
          <div className="key-actions">
            <a href="https://manage.figpack.org" target="_blank" rel="noreferrer">
              figpack-manage ↗
            </a>
            {settings.figpackApiKey && (
              <button
                className="link-btn danger"
                onClick={() => {
                  setFigpackDraft("");
                  onChange({ figpackApiKey: "" });
                }}
              >
                Remove key
              </button>
            )}
            <span className={"key-status " + (settings.figpackApiKey ? "ok" : "")}>
              {settings.figpackApiKey ? "Key saved" : "No key"}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
