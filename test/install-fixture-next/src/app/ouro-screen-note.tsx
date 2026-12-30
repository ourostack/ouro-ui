"use client";

import { useState } from "react";
import type { OuroScreenPartProps } from "@/components/ouro/ouro-screen/ouro-screen";

export function OuroScreenNote({ node, children }: OuroScreenPartProps) {
  const [name] = useState(() => `ouro screen part ${node.id}`);
  return <section aria-label={name}><p>{name}</p>{children}</section>;
}
