import { Popover } from "@base-ui/react/popover";
import { SEARCH_SERVICES } from "@shared/settings";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Choices, Toggle } from "../components/SettingControls";
import { showError } from "../errors";
import { useSettings } from "../settings";
import { useStore } from "../store";

/** What the app does with new ideas of this space without being asked. */
export default function ByItself() {
  const spaceId = useStore((state) => state.spaceId);
  const looks = useStore((state) => state.looking.alone);
  const makes = useStore((state) => state.making.alone);
  const service = useSettings((settings) => SEARCH_SERVICES[settings.searchService].name);
  const { brain } = window;
  return (
    <Popover.Root>
      <Popover.Trigger className="no-drag flex h-7 shrink-0 items-center gap-1 rounded-control px-2 text-[12.5px] text-ink-2 hover:bg-hover hover:text-ink">
        By itself: {looks || makes ? "on" : "off"}
        <ChevronDown size={13} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={4} className="z-50">
          <Popover.Popup className="flex w-80 flex-col gap-4 rounded-card bg-surface p-4 text-ink shadow-overlay outline-none">
            <Popover.Title className="text-[13.5px] font-semibold">
              With new ideas in this space
            </Popover.Title>
            <Part
              name="Look things up"
              about={`Finds facts for them on the web. A few search words go to ${service}.`}
            >
              <Toggle
                label="Look things up"
                on={looks}
                onChange={(on) => void brain.setLookAlone(spaceId, on).catch(showError)}
              />
            </Part>
            <Part
              name="Make things"
              about="Finishes small things and makes a start on large ones. It can use the internet, and copies of files that an idea names."
            >
              <Toggle
                label="Make things"
                on={makes}
                onChange={(alone) => void brain.setMaking(spaceId, { alone }).catch(showError)}
              />
            </Part>
            <Approvals />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Part({ name, about, children }: { name: string; about: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium">{name}</p>
        <p className="text-[12.5px] text-ink-3">{about}</p>
      </div>
      {children}
    </div>
  );
}

/** Whether every command has to be allowed. Each space has its own answer. */
export function Approvals() {
  const spaceId = useStore((state) => state.spaceId);
  const auto = useStore((state) => state.making.auto);
  return (
    <div className="flex flex-col items-start gap-1.5">
      <p className="text-[12.5px] text-ink-3">
        {auto
          ? "Asks before it changes your own files, may destroy something or send your files away, and if it can’t judge a command."
          : "Asks before every command."}
      </p>
      <Choices
        label="Commands"
        value={auto ? "auto" : "ask"}
        choices={[
          { value: "ask", label: "Ask" },
          { value: "auto", label: "Auto" },
        ]}
        onChange={(value) =>
          void window.brain.setMaking(spaceId, { auto: value === "auto" }).catch(showError)
        }
      />
    </div>
  );
}
