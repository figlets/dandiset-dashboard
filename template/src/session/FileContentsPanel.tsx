import { Empty, NwbTree, VideoPlayer } from "../dandi";
import type { AssetRef } from "../layout";

const VIDEO = /\.(mp4|m4v|mov|webm)$/i;

/** An NWB file's groups and datasets (click a group to expand it), or a video file's player. */
export function FileContentsPanel({ asset }: { asset: AssetRef }) {
  if (asset.path && VIDEO.test(asset.path)) return <VideoPlayer assetId={asset.assetId} />;
  if (asset.path && !asset.path.endsWith(".nwb")) return <Empty>Only NWB and video files can be shown here.</Empty>;
  return <NwbTree assetId={asset.assetId} />;
}
