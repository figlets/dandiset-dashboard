import { DandisetDescription, Loaded, useDandiset } from "../dandi";

export function AboutPanel() {
  const meta = useDandiset();
  return <Loaded state={meta}>{(m) => <DandisetDescription meta={m} />}</Loaded>;
}
