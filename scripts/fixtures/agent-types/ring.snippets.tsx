// What agents write with ring: snippets whose cases are in ring.cases.ts.
import { Ring } from "@/registry/ouro/components/ouro/ring/ring";

export const ring01 = <Ring label="Size" items />;
export const ringOk01 = <Ring label="Size" options={[{ value: "small", label: "Small" }, { value: "medium", label: "Medium" }]} defaultValue="medium" onValueChange={(value) => void value} />;
