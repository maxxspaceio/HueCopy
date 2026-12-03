import { createContext, useContext } from "react";
import type { ReactNode } from "react";

/**
 * The controller's return value is the single state object for the whole app.
 * Deriving the type from the hook avoids a hand-written 100-field interface
 * and keeps every workspace prop in sync automatically.
 */
export type AppStateValue = ReturnType<
  typeof import("./useAppController").useAppController
>;

const AppContext = createContext<AppStateValue | null>(null);

export function AppProvider({
  value,
  children,
}: {
  value: AppStateValue;
  children: ReactNode;
}) {
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppState(): AppStateValue {
  const value = useContext(AppContext);
  if (value === null) {
    throw new Error("useAppState must be used inside AppProvider");
  }
  return value;
}
