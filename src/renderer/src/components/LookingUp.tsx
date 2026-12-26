import { SEARCH_SERVICES, type SearchService } from "@shared/settings";
import { type FormEvent, useEffect, useState } from "react";
import { messageOf, showError } from "../errors";
import { changeSettings, useSettings } from "../settings";
import Part from "./Part";
import { Choices, Row, Rows } from "./SettingControls";

const SERVICES = Object.entries(SEARCH_SERVICES).map(([value, { name }]) => ({
  value: value as SearchService,
  label: name,
}));

/** Which search service finds pages for ideas. */
export default function LookingUp() {
  const service = useSettings((settings) => settings.searchService);
  return (
    <Part
      title="Looking things up"
      about="Only a few search words go to the service. Your ideas stay on this Mac."
    >
      <Rows>
        <Row label="Search with">
          <Choices
            label="Search with"
            value={service}
            choices={SERVICES}
            onChange={(searchService) => changeSettings({ searchService })}
          />
        </Row>
        {SEARCH_SERVICES[service].takesKey && <Key key={service} service={service} />}
      </Rows>
    </Part>
  );
}

const button = "h-8 shrink-0 rounded-control px-3 text-[13px] font-medium shadow-btn";

function Key({ service }: { service: SearchService }) {
  const { name } = SEARCH_SERVICES[service];
  const [saved, setSaved] = useState<boolean | null>(null);
  const [key, setKey] = useState("");
  const [trying, setTrying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    window.brain.hasSearchKey(service).then(setSaved, showError);
  }, [service]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setTrying(true);
    setProblem(null);
    try {
      await window.brain.saveSearchKey(service, key);
      setKey("");
      setSaved(true);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setTrying(false);
    }
  };
  const remove = () =>
    void window.brain.saveSearchKey(service, null).then(() => setSaved(false), showError);

  if (saved === null) return null;
  if (saved) {
    return (
      <Row label={`${name} key`} about="Saved, and encrypted on this Mac.">
        <button type="button" onClick={remove} className={`${button} hover:bg-hover`}>
          Remove
        </button>
      </Row>
    );
  }
  return (
    <Row
      label={`${name} key`}
      about={
        problem ? (
          <span role="alert" className="text-red-ink">
            {problem}
          </span>
        ) : (
          "Works without one, but only now and then. A free key is on tavily.com."
        )
      }
    >
      <form onSubmit={(event) => void save(event)} className="flex gap-2">
        <input
          type="password"
          aria-label={`${name} key`}
          placeholder="Paste the key"
          autoComplete="off"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          className="h-8 w-44 rounded-control bg-field px-2.5 text-[13px] text-ink placeholder:text-ink-3"
        />
        <button
          type="submit"
          disabled={!key.trim() || trying}
          className={`${button} enabled:hover:bg-hover disabled:text-ink-3`}
        >
          {trying ? "Trying…" : "Save"}
        </button>
      </form>
    </Row>
  );
}
