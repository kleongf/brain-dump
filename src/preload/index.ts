import { contextBridge, ipcRenderer } from "electron";
import { EVENTS, REQUESTS } from "@shared/channels";

function listen<T>(channel: string) {
  return (listener: (value: T) => void): (() => void) => {
    const handler = (_event: unknown, value: T) => listener(value);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.off(channel, handler);
  };
}

const requests = Object.fromEntries(
  REQUESTS.map((name) => [name, (...args: unknown[]) => ipcRenderer.invoke(name, ...args)]),
);

// Has to match BrainApi in shared/types.ts.
contextBridge.exposeInMainWorld("brain", {
  ...requests,
  onStatus: listen(EVENTS.status),
  onSpaces: listen(EVENTS.spaces),
  onGraph: listen(EVENTS.graph),
  onEntry: listen(EVENTS.entry),
  onLooking: listen(EVENTS.looking),
  onMaking: listen(EVENTS.making),
  onBack: listen(EVENTS.back),
  onAppReads: listen(EVENTS.appReads),
  onOpenSettings: listen(EVENTS.openSettings),
  onUpdate: listen(EVENTS.update),
});
