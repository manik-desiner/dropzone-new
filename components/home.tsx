"use client";
import Link from "next/link";
import {
  Map,
  ChartNoAxesColumn,
  Clapperboard,
  MessagesSquare,
  ArrowRight,
  ArrowUpRight,
  Play,
} from "lucide-react";
import { names } from "@/lib/work";
import { KIND_ROUTES } from "@/lib/routes";

const icons = [Map, ChartNoAxesColumn, Clapperboard, MessagesSquare];
const desc = [
  "Map out drops and squad rotations.",
  "Track results and spot patterns.",
  "Break down clips with timed notes.",
  "Discuss your strategies with your teammates online.",
];
// Display order of the cards, as tool ids (Map Planner, Team Discussion,
// Replay Review, Stat Tracker). Saved work stores the id (kind), so this
// order never moves anyone's plans or stats.
const order = [0, 3, 2, 1];

// Home page (/): hero and the training-tools cards, each linking to its own
// URL (/planner, /stats, /replay, /team).
export default function Home() {
  return (
    <>
      <div className="hero">
        <div className="eyebrow">
          PUBG MOBILE <em /> BGMI
        </div>
        <h1>
          Plan smarter.
          <br />
          <b>Win more.</b>
        </h1>
        <p>
          Map Planner, map analysis and stats, Replay Review and Team
          Discussion — plan rotations and win more with your squad, free.
        </p>
        <div className="flex items-center gap-3">
          <Link className="primary" href="/planner">
            Start planning <ArrowRight size={18} />
          </Link>
          <Link className="guide" href="/guide">
            <Play size={16} fill="currentColor" />
            How it works
          </Link>
        </div>
      </div>
      <section id="tools">
        <h2>
          <i />
          Training tools
        </h2>
        <div className="cards">
          {order.map((i) => {
            const name = names[i],
              Icon = icons[i];
            return (
              <Link className="card" key={name} href={KIND_ROUTES[i]}>
                <span
                  className={i === 3 ? "art artSquad" : "art"}
                  style={
                    i === 3
                      ? undefined
                      : {
                          backgroundPosition: `${50 * (i % 3)}% ${[37, 42, 28][i]}%`,
                        }
                  }
                />
                <span className="symbol">
                  <Icon />
                </span>
                <span className="caption">
                  <strong>{name}</strong>
                  <span>{desc[i]}</span>
                </span>
                <ArrowUpRight className="launch" />
              </Link>
            );
          })}
        </div>
      </section>
    </>
  );
}
