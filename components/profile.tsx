"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, Check, Save } from "lucide-react";
import { client } from "@/lib/auth-client";
import { Entry, names } from "@/lib/work";
import Avatar from "./avatar";

type User = {
  name: string;
  email: string;
  image?: string | null;
  createdAt?: string | Date;
};

// Crop to a centred square and resize so the avatar stays small in the DB.
function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file),
      img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const side = Math.min(img.naturalWidth, img.naturalHeight),
        size = 256,
        canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx || !side) return reject(new Error("Unreadable image"));
      ctx.drawImage(
        img,
        (img.naturalWidth - side) / 2,
        (img.naturalHeight - side) / 2,
        side,
        side,
        0,
        0,
        size,
        size,
      );
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Unreadable image"));
    };
    img.src = url;
  });
}

export default function Profile({
  user,
  rows,
  refetch,
}: {
  user: User;
  rows: Entry[];
  refetch: () => Promise<unknown>;
}) {
  const [name, setName] = useState(user.name),
    [picture, setPicture] = useState(user.image ?? ""),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState<"" | "saved" | "error">(""),
    fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(user.name);
    setPicture(user.image ?? "");
  }, [user.name, user.image]);

  const dirty = name.trim() !== user.name || picture !== (user.image ?? "");
  const joined = user.createdAt
    ? new Date(user.createdAt).toLocaleDateString(undefined, {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

  async function save() {
    const clean = name.trim();
    if (!clean) return;
    setBusy(true);
    setStatus("");
    try {
      const result = await client.updateUser({
        name: clean,
        image: picture || null,
      });
      if (result.error) throw new Error();
      await refetch();
      setStatus("saved");
    } catch {
      setStatus("error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>
        <i />
        Profile
      </h2>
      <div className="profile">
        <div className="panel profileHead">
          <Avatar name={user.name} image={picture} size={92} />
          <div className="grow min-w-0">
            <strong>{user.name}</strong>
            <p>{user.email}</p>
            {joined && <p className="smallNote">Member since {joined}</p>}
          </div>
        </div>
        <div className="stats">
          <div>
            <b>{rows.length}</b>
            <span>Saved items</span>
          </div>
          {names.map((n) => (
            <div key={n}>
              <b>{rows.filter((r) => names[r.data.kind] === n).length}</b>
              <span>{n}</span>
            </div>
          ))}
        </div>
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <h3>Edit profile</h3>
          <div className="flex items-center gap-4">
            <Avatar name={name.trim() || user.name} image={picture} size={64} />
            <div>
              <button
                type="button"
                className="outlineBtn"
                onClick={() => fileInput.current?.click()}
              >
                <Camera size={17} />
                {picture ? "Change picture" : "Upload picture"}
              </button>
              {picture && (
                <button
                  type="button"
                  className="linkBtn"
                  onClick={() => {
                    setPicture("");
                    setStatus("");
                  }}
                >
                  Remove picture
                </button>
              )}
            </div>
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (file.size > 8 * 1024 * 1024) return setStatus("error");
                try {
                  setPicture(await shrink(file));
                  setStatus("");
                } catch {
                  setStatus("error");
                }
              }}
            />
          </div>
          <p>JPG, PNG, WebP or GIF. Your picture is cropped to a square.</p>
          <label>
            Player name
            <input
              required
              maxLength={40}
              pattern=".*\S.*"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setStatus("");
              }}
            />
          </label>
          <label>
            Email address
            <input value={user.email} readOnly disabled />
          </label>
          {status === "saved" && (
            <p role="status" className="text-primary flex items-center gap-2">
              <Check size={16} /> Profile updated.
            </p>
          )}
          {status === "error" && (
            <p role="alert">
              Could not update your profile. Use an image under 8 MB and try
              again.
            </p>
          )}
          <button className="primary" disabled={busy || !dirty || !name.trim()}>
            <Save size={18} />
            {busy ? "Saving…" : "Save changes"}
          </button>
        </form>
      </div>
    </section>
  );
}
