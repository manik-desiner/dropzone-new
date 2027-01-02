"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { maps } from "@/lib/work";
import { loadKnowledge } from "@/lib/knowledge";

type Counts = {
  spawns: number;
  buildings: number;
  compounds: number;
  clusters: number;
};

const ROWS: { key: keyof Counts; label: string }[] = [
  { key: "spawns", label: "Vehicle & boat spawns" },
  { key: "buildings", label: "Buildings" },
  { key: "compounds", label: "Named compounds" },
  { key: "clusters", label: "Building clusters" },
];

// /maps: every map in the rotation with a preview and real counts from the
// same knowledge data the Map Planner uses (vehicles, boats, buildings,
// compounds). Each card opens the Map Planner on that map.
export default function MapsPage() {
  const [counts, setCounts] = useState<Record<string, Counts | "error">>({});
  useEffect(() => {
    let alive = true;
    for (const m of maps) {
      loadKnowledge(m)
        .then((list) => {
          if (!alive) return;
          if (!list.length) {
            setCounts((c) => ({ ...c, [m]: "error" }));
            return;
          }
          const n: Counts = { spawns: 0, buildings: 0, compounds: 0, clusters: 0 };
          for (const b of list) {
            if (b.kind === "Building") n.buildings += 1;
            else if (b.kind === "Compound") n.compounds += 1;
            else if (b.kind === "Cluster") n.clusters += 1;
            else n.spawns += 1;
          }
          setCounts((c) => ({ ...c, [m]: n }));
        })
        .catch(() => {
          if (alive) setCounts((c) => ({ ...c, [m]: "error" }));
        });
    }
    return () => {
      alive = false;
    };
  }, []);
  return (
    <section>
      <h2>
        <i />
        Maps
      </h2>
      <p className="planNote">
        The maps in the rotation, with their vehicle spawns, buildings and
        compounds from the Map Planner&apos;s map data. Open a map to start
        planning on it.
      </p>
      <div className="mapGrid">
        {maps.map((m) => {
          const c = counts[m];
          return (
            <article className="mapCard" key={m}>
              <Link
                className="mapShot"
                href={`/planner?map=${m}`}
                aria-label={`Plan on ${m}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/maps/${m.toLowerCase()}-preview.webp`}
                  alt={`${m} map`}
                  width={640}
                  height={640}
                  loading="lazy"
                  decoding="async"
                />
              </Link>
              <div className="mapBody">
                <h3>{m}</h3>
                <dl className="mapStats">
                  {ROWS.map(({ key, label }) => (
                    <div key={key}>
                      <dt>{label}</dt>
                      <dd>
                        {c === undefined
                          ? "…"
                          : c === "error"
                            ? "—"
                            : c[key].toLocaleString()}
                      </dd>
                    </div>
                  ))}
                </dl>
                <Link className="outlineBtn" href={`/planner?map=${m}`}>
                  Plan on {m} <ArrowUpRight size={16} />
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
