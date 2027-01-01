// Dropzone logo: the level-3 helmet badge artwork supplied by the project
// owner (public/logo.webp — circular cut-out, brand yellow badge). The same
// picture is used for the favicon (app/icon.png) and the Apple touch icon
// (app/apple-icon.png). Replace those files (or here) to change the logo.
//
// `title` is only for standalone use; inside the brand button the wordmark
// next to it already names the site, so the default is decorative.
export function Logo({
  size,
  title,
  className,
}: {
  size?: number;
  title?: string;
  className?: string;
}) {
  return (
    // A plain <img> is intentional: the logo is a small fixed-size picture and
    // must render as-is (same pixels in header and footer), not be re-encoded
    // per size by the image optimizer.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/logo.webp"
      width={size ?? 128}
      height={size ?? 128}
      alt={title ?? ""}
      aria-hidden={title ? undefined : true}
      className={className}
      draggable={false}
      decoding="async"
    />
  );
}
