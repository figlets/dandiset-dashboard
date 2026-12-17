import { Loaded, RelatedResources, useDandiset } from "../dandi";

export function ResourcesPanel() {
  const meta = useDandiset();
  return <Loaded state={meta}>{(m) => <RelatedResources meta={m} />}</Loaded>;
}
