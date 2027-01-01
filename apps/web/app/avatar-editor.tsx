import { useContext, useRef, useState } from "react";
import { useAuth } from "./auth-client";
import { withAvatar } from "./artwork";
import type { Profile } from "./channels";
import { ErrorText, Initials, OrganizationArt, useAction } from "./ui";

async function thumbnail(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)
    throw new Error("Choose a JPEG, PNG or WebP up to 5 MB.");
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) throw new Error("This image could not be opened. Choose a different file.");
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not prepare the photo.");
    const side = Math.min(image.width, image.height);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, 128, 128);
    context.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      128,
      128,
    );
    const photo = canvas.toDataURL("image/jpeg", 0.86);
    if (!photo.startsWith("data:image/jpeg;base64,") || photo.length > 32768)
      throw new Error("Could not make a small photo from this file.");
    return photo;
  } finally {
    image.close();
  }
}

export function AvatarEditor({
  organizationId,
  profile,
  reload,
}: {
  organizationId: string;
  profile: Profile;
  reload: () => Promise<void>;
}) {
  const { client } = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const current = useContext(OrganizationArt)[profile.id];
  const [preview, setPreview] = useState<string>();
  const { pending, error, run, clearError } = useAction();

  function save(photo: string | null) {
    run(async () => {
      const { data, error } = await client.organization.getFullOrganization({
        query: { organizationId },
      });
      if (!data || error)
        throw new Error("Couldn't load the latest settings. Reload before changing the photo.");
      const metadata = withAvatar(data.metadata, profile.id, photo);
      const result = await client.organization.update({ organizationId, data: { metadata } });
      if (result.error) return result;
      await reload();
      dialog.current?.close();
    });
  }

  return (
    <>
      <button
        type="button"
        className="ghost"
        aria-label={"Profile photo for " + profile.name}
        onClick={() => dialog.current?.showModal()}
      >
        Photo
      </button>
      <dialog
        className="card"
        ref={dialog}
        aria-label="Profile photo"
        onCancel={(e) => {
          if (pending) e.preventDefault();
        }}
        onClose={() => {
          setPreview(undefined);
          clearError();
        }}
      >
        <div className="stack">
          <h2>Profile photo</h2>
          <div className="identity photo-preview">
            <Initials name={profile.name} logo={preview ? { file: preview } : current} />
            <strong>{profile.name}</strong>
          </div>
          <p className="muted">
            Everyone in this organization can see this photo. It stays in Postwhere.
          </p>
          <label>
            Choose a photo
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={pending}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) {
                  setPreview(undefined);
                  run(async () => {
                    setPreview(await thumbnail(file));
                  });
                }
              }}
            />
          </label>
          <small>JPEG, PNG or WebP up to 5 MB. The center square is saved.</small>
          <ErrorText error={error} />
          <div className="row">
            <button disabled={pending || !preview} onClick={() => preview && save(preview)}>
              Save photo
            </button>
            <button className="ghost" disabled={pending} onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            {current?.file.startsWith("data:") && (
              <button className="link" disabled={pending} onClick={() => save(null)}>
                Remove photo
              </button>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
