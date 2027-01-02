"use client";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { names } from "@/lib/work";
import { KIND_ROUTES } from "@/lib/routes";

// Display order matching the home page cards.
const order = [0, 3, 2, 1];

// "How it works" (/guide): a short explanation of each tool with a link to
// open it.
export default function Guide() {
  return (
    <section>
      <h2>
        <i />
        How it works
      </h2>
      <p>
        Choose a tool to start. Try it as a guest, then log in to save your
        work for free.
      </p>
      {[
        "Pick a map, then use the tools panel to draw routes, zones, lines, shapes and squad markers. Undo, redo or export the plan as an image.",
        "Post a message on the shared squad board, ask questions and plan together. Everyone can read it; log in to post.",
        "Open a local clip, pause on a decision and add a timestamp. Write what you would change next time.",
        "Enter one match at a time. Compare your placement, eliminations and damage against your saved averages.",
      ].map((text, oi) => (
        <Link key={text} className="row" href={KIND_ROUTES[order[oi]]}>
          <span>
            <strong>{names[order[oi]]}</strong>
            {text}
          </span>
          <ArrowRight />
        </Link>
      ))}
    </section>
  );
}
