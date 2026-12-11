"use client";

import type { Me } from "@shop/shared";
import { createContext, useContext } from "react";

export const MeContext = createContext<Me | null>(null);

export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe must be used inside the portal");
  return me;
}
