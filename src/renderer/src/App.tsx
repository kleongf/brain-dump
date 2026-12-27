import { Toaster } from "sonner";
import ChatPane from "./chat/ChatPane";
import SettingsPage from "./components/SettingsPage";
import SetupScreen from "./components/SetupScreen";
import ExportDialog from "./export/ExportDialog";
import GraphPane from "./graph/GraphPane";
import NewsPage from "./news/NewsPage";
import SearchDialog from "./spaces/SearchDialog";
import Sidebar from "./spaces/Sidebar";
import { useStore } from "./store";

export default function App() {
  const setup = useStore((state) => state.status.setup);
  const spaceId = useStore((state) => state.spaceId);
  const settingsOpen = useStore((state) => state.settingsOpen);
  const newsOpen = useStore((state) => state.newsOpen);
  const settingUp =
    setup.state === "installing" || setup.state === "downloading" || setup.state === "error";

  return (
    <div className="relative flex h-full bg-page text-ink">
      <Sidebar />
      {settingsOpen || settingUp ? (
        <main className="flex min-w-0 flex-1 flex-col border-l border-line bg-surface">
          {settingsOpen ? <SettingsPage /> : <SetupScreen setup={setup} />}
        </main>
      ) : (
        <main className="flex min-w-0 flex-1 border-l border-line bg-surface">
          <ChatPane key={spaceId} />
          {newsOpen ? <NewsPage /> : <GraphPane key={`graph-${spaceId}`} />}
        </main>
      )}
      <SearchDialog />
      <ExportDialog />
      <Toaster
        position="top-center"
        toastOptions={{
          style: {
            background: "var(--tooltip-bg)",
            color: "var(--tooltip-fg)",
            borderColor: "var(--tooltip-border)",
          },
        }}
      />
    </div>
  );
}
