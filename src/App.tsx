import AppShell from "./AppShell";
import { AppProvider } from "./state/AppContext";
import { useAppController } from "./state/useAppController";

export default function App() {
  const value = useAppController();
  return (
    <AppProvider value={value}>
      <AppShell />
    </AppProvider>
  );
}
