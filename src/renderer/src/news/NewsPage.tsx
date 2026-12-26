import { dayOf } from "@shared/days";
import type { Back, News, SinceLast } from "@shared/types";
import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { nameOfDay } from "../chat/byDay";
import { WebLink } from "../chat/Looking";
import { iconButton, textButton } from "../components/buttons";
import KindMark from "../components/KindMark";
import Part from "../components/Part";
import { showError } from "../errors";
import { goToNews, setNewsOpen, useStore } from "../store";

/** How much of each part is shown at first, so that the older ideas are not far down. */
const FIRST = 3;

/** What the app found and made while the user was away, and older ideas that fit their last dumps. */
export default function NewsPage() {
  const news = useStore((state) => state.news);
  return (
    <section
      aria-labelledby="news"
      className="relative flex min-w-0 flex-1 flex-col border-l border-line"
    >
      <header className="drag flex h-13 shrink-0 items-center justify-end px-3">
        <button
          type="button"
          aria-label="Close"
          title="Go to the graph"
          onClick={() => setNewsOpen(false)}
          className={iconButton}
        >
          <X size={16} />
        </button>
      </header>
      {news && <Content news={news} />}
    </section>
  );
}

function Content({ news }: { news: SinceLast }) {
  const { since, asking, made, found, back } = news;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-160 flex-col gap-8 px-6 pb-10">
        <div>
          <h2 id="news" className="text-[22px] font-semibold tracking-[-0.02em]">
            Since you were last here
          </h2>
          <p className="text-[13px] text-ink-2">{lastTime(since)}</p>
        </div>
        {asking.length > 0 && (
          <Part title="Waiting for your OK">
            <Some
              all={asking}
              card={(one) => <Card news={one}>The app has a question before it goes on.</Card>}
            />
          </Part>
        )}
        {made.length > 0 && (
          <Part title="Made for you">
            <Some
              all={made}
              card={(one) => (
                <Card news={one}>
                  {one.node.notes[0] && <p className="line-clamp-3">{one.node.notes[0].text}</p>}
                  {one.madeFor && <p className="text-ink-3">For “{one.madeFor}”</p>}
                </Card>
              )}
            />
          </Part>
        )}
        {found.length > 0 && (
          <Part title="Found on the web">
            <Some
              all={found}
              card={(one) => (
                <Card news={one}>
                  <ul className="flex flex-col gap-1.5">
                    {one.findings.map(({ id, text, title, address }) => (
                      <li key={id}>
                        <p>{text}</p>
                        <WebLink address={address} name={title} />
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            />
          </Part>
        )}
        {back.length > 0 && (
          <Part
            title="Worth another look"
            about="Older ideas that fit what you have been dumping lately."
          >
            <Some all={back} card={(one) => <OldIdea back={one} />} />
          </Part>
        )}
      </div>
    </div>
  );
}

function Some<T extends News>({ all, card }: { all: T[]; card: (one: T) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  // The button goes away, and the keyboard would start again at the top.
  useEffect(() => {
    if (open) list.current?.children[FIRST]?.querySelector("button")?.focus();
  }, [open]);
  return (
    <>
      <ul ref={list} className="flex flex-col gap-2">
        {(open ? all : all.slice(0, FIRST)).map((one) => (
          <li key={one.node.id}>{card(one)}</li>
        ))}
      </ul>
      {!open && all.length > FIRST && (
        <button type="button" onClick={() => setOpen(true)} className={`${textButton} mt-1.5`}>
          Show {all.length - FIRST} more
        </button>
      )}
    </>
  );
}

function OldIdea({ back }: { back: Back }) {
  const { node, beside, reason } = back;
  return (
    <Card news={back} beside={beside} day={inText(node.createdAt)}>
      {node.notes[0] && <p className="line-clamp-2">{node.notes[0].text}</p>}
      <p className="text-ink-3">
        Fits “{beside.title}” from {inText(beside.updatedAt)}
        {reason && `, ${reason}`}
      </p>
    </Card>
  );
}

/** The name of an idea leads to it in the graph. */
function Card({
  news: { node, spaceName },
  beside,
  day,
  children,
}: {
  news: News;
  beside?: Back["beside"];
  day?: string;
  children: ReactNode;
}) {
  return (
    <article className="flex flex-col gap-1 rounded-card border border-line bg-surface p-3 text-[13px] [overflow-wrap:anywhere] text-ink-2">
      <div className="flex items-start gap-2">
        <span className="mt-0.75 shrink-0">
          <KindMark kind={node.kind} address={node.address} />
        </span>
        <button
          type="button"
          onClick={() => void goToNews(node, beside).catch(showError)}
          className="min-w-0 flex-1 text-left text-(length:--text) font-medium text-ink hover:underline"
        >
          {node.title}
        </button>
        <span className="mt-0.5 max-w-2/5 shrink-0 truncate text-[12px] text-ink-3">
          {[spaceName, day].filter(Boolean).join(" · ")}
        </span>
      </div>
      <div className="flex flex-col gap-1 pl-5.5">{children}</div>
    </article>
  );
}

/** Such as "today" or "Monday, December 14", in the middle of a sentence. */
function inText(time: number): string {
  const name = nameOfDay(dayOf(new Date(time)));
  return name === "Today" || name === "Yesterday" ? name.toLowerCase() : name;
}

function lastTime(since: number): string {
  const time = new Date(since).toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" });
  const day = inText(since);
  return `That was ${/^[a-z]/.test(day) ? day : `on ${day}`} at ${time}.`;
}
