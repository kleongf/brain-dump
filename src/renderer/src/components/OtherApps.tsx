import { Dialog } from "@base-ui/react/dialog";
import { dayOf } from "@shared/days";
import type { AppRead } from "@shared/types";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { nameOfDay } from "../chat/byDay";
import { count } from "../chat/Looking";
import { showError } from "../errors";
import { changeSettings, useSettings } from "../settings";
import { useStore } from "../store";
import Part from "./Part";
import { Row, Rows, Toggle } from "./SettingControls";

const button =
  "h-8 shrink-0 rounded-control px-3 text-[13px] font-medium shadow-btn hover:bg-hover";

/** Which spaces other AI apps may read, how to connect one, and what they have read. */
export default function OtherApps() {
  const spaces = useStore((state) => state.spaces);
  const chosen = useSettings((settings) => settings.spacesForApps);
  const all = [{ id: "", name: "Overall" }, ...spaces];
  // Those of spaces that are gone are dropped on the way.
  const allow = (id: string, on: boolean) =>
    changeSettings({
      spacesForApps: all
        .map((space) => space.id)
        .filter((one) => (one === id ? on : chosen.includes(one))),
    });
  const isOpen = all.some(({ id }) => chosen.includes(id));
  return (
    <Part
      title="Other AI apps"
      about="Choose the spaces in which apps such as Claude may look up your ideas. They can’t change anything. What they read usually leaves this Mac, because most of them run in the cloud."
    >
      <div className="flex flex-col gap-3">
        <Rows>
          {all.map(({ id, name }) => (
            <Row key={id} label={name}>
              <Toggle
                label={`Other AI apps may read ${name}`}
                on={chosen.includes(id)}
                onChange={(on) => allow(id, on)}
              />
            </Row>
          ))}
        </Rows>
        <Rows>
          {isOpen && <Connecting />}
          <WhatWasRead />
        </Rows>
      </div>
    </Part>
  );
}

function Connecting() {
  const copy = async (which: "claudeCode" | "other") => {
    const setup = await window.brain.getAppSetup();
    await navigator.clipboard.writeText(setup[which]);
    toast("Copied");
  };
  return (
    <>
      <Row label="Claude app" about="Claude opens and asks whether to install it.">
        <button
          type="button"
          onClick={() => void window.brain.addToClaude().catch(showError)}
          className={button}
        >
          Add to Claude
        </button>
      </Row>
      <Row label="Claude Code" about="Paste the command into a terminal.">
        <button
          type="button"
          onClick={() => void copy("claudeCode").catch(showError)}
          className={button}
        >
          Copy command
        </button>
      </Row>
      <Row label="Another app" about="Paste this into its settings for MCP servers.">
        <button
          type="button"
          onClick={() => void copy("other").catch(showError)}
          className={button}
        >
          Copy settings
        </button>
      </Row>
    </>
  );
}

const when = (at: number) =>
  `${nameOfDay(dayOf(new Date(at)))}, ${new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;

function WhatWasRead() {
  const [reads, setReads] = useState<AppRead[]>([]);
  useEffect(() => {
    const load = () => void window.brain.listAppReads().then(setReads, showError);
    load();
    return window.brain.onAppReads(load);
  }, []);
  const [last] = reads;
  return (
    <Row
      label="What they have read"
      about={last ? `Last by ${last.app}. ${when(last.at)}` : "Nothing yet."}
    >
      {last && (
        <Dialog.Root>
          <Dialog.Trigger className={button}>Show</Dialog.Trigger>
          <ReadsDialog reads={reads} />
        </Dialog.Root>
      )}
    </Row>
  );
}

function ReadsDialog({ reads }: { reads: AppRead[] }) {
  return (
    <Dialog.Portal>
      <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30" />
      <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100vh-4rem)] w-140 max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-window bg-surface text-ink shadow-overlay outline-none">
        <header className="flex items-start gap-2 p-5 pb-3">
          <div className="min-w-0 flex-1">
            <Dialog.Title className="text-[15px] font-semibold">Read by other AI apps</Dialog.Title>
            <Dialog.Description className="text-[12.5px] text-ink-3">
              The last 200 times, the newest first.
            </Dialog.Description>
          </div>
          <button
            type="button"
            onClick={() => void window.brain.clearAppReads().catch(showError)}
            className={button}
          >
            Clear
          </button>
          <Dialog.Close className={button}>Done</Dialog.Close>
        </header>
        <ul
          aria-label="Read by other AI apps"
          // It scrolls, so the keyboard has to get to it.
          tabIndex={0}
          className="min-h-0 divide-y divide-line overflow-y-auto border-t border-line px-5"
        >
          {reads.map(({ id, app, at, asked, ideas }) => (
            <li key={id} className="py-3 text-[13px]">
              <p className="font-medium wrap-anywhere">{asked}</p>
              <p className="text-[12.5px] text-ink-2">
                {app}. {when(at)}
              </p>
              {ideas.length > 0 && (
                <details className="mt-1 text-[12.5px] text-ink-2">
                  <summary className="cursor-pointer">Got {count(ideas.length, "idea")}</summary>
                  <ul className="mt-1 list-disc pl-5">
                    {ideas.map((idea) => (
                      <li key={idea.id}>{idea.title}</li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      </Dialog.Popup>
    </Dialog.Portal>
  );
}
