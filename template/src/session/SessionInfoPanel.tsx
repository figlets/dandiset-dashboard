import { Empty, KeyValue, NwbSessionInfo, fmtBytes, neurosiftUrl, useAssetMeta, useDandisetRef } from "../dandi";
import type { AssetRef } from "../layout";

/** Subject and session metadata of one file, from DANDI and (for NWB files) from the file itself. */
export function SessionInfoPanel({ asset }: { asset: AssetRef }) {
  const { dandisetId, version } = useDandisetRef();
  const meta = useAssetMeta(asset.assetId);
  const path = meta.data?.path ?? asset.path ?? "";
  const isNwb = path.endsWith(".nwb");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <KeyValue
        rows={[
          ["File", path],
          ["Size", meta.data?.contentSize ? fmtBytes(meta.data.contentSize) : undefined],
          [
            "Open in",
            isNwb ? (
              <a href={neurosiftUrl(dandisetId, version, asset.assetId)} target="_blank" rel="noreferrer">
                Neurosift ↗
              </a>
            ) : undefined,
          ],
        ]}
      />
      {isNwb ? <NwbSessionInfo assetId={asset.assetId} /> : path && <Empty>Not an NWB file.</Empty>}
    </div>
  );
}
