import { Contributors, Loaded, useDandiset } from "../dandi";

export function PeoplePanel() {
  const meta = useDandiset();
  return <Loaded state={meta}>{(m) => <Contributors contributors={m.contributor ?? []} />}</Loaded>;
}
