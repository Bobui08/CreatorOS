/**
 * A7 CR-01/CR-05: where a 1080x1920 vertical video is covered by the platforms' own UI (search bar, captions, username,
 * like/comment/share column, CTA). Required information (WR captions, the AI disclosure) must sit inside the area that no
 * platform covers. The numbers are per platform, with their source (docs/wr-01/a7/evidence/safe-zones/SAFE_ZONES.md).
 * Most published zones are for ADS (they reserve room for a CTA), so they are conservative for organic posts; WR uses
 * the union of all of them, which keeps required text visible on every platform, and lets VISUALS use the whole frame.
 */
export interface PlatformZone {
  id: string;
  /** px covered from each edge of a 1080x1920 frame */
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** an extra right-side column (action buttons) from this y down */
  rightColumn?: { fromY: number; right: number };
  source: string;
  official: boolean;
}

export const PLATFORM_ZONES: readonly PlatformZone[] = Object.freeze([
  { id: 'youtube-shorts', top: 288, bottom: 672, left: 48, right: 192, source: 'Google Ads vertical safe-zone overlay (services.google.com/fh/files/misc/universalsafezones-youtube.pdf), pixel values as reported by adkit.so / merginit.com', official: false },
  { id: 'tiktok-in-feed', top: 240, bottom: 660, left: 120, right: 120, rightColumn: { fromY: 840, right: 300 }, source: 'TikTok In-Feed safe-zone files (ads.tiktok.com help), pixel values as reported by socialync.io / adkit.so', official: false },
  { id: 'instagram-reels', top: 269, bottom: 672, left: 65, right: 65, source: "Meta Ads Guide Reels safe zone 14% top / 35% bottom / 6% sides, as reported by admanage.ai / billo.app", official: false },
]);

/** The area no platform covers: required text must stay inside it. */
export const REQUIRED_ZONE = Object.freeze({
  x0: Math.max(...PLATFORM_ZONES.map((z) => z.left)),
  y0: Math.max(...PLATFORM_ZONES.map((z) => z.top)),
  x1: 1080 - Math.max(...PLATFORM_ZONES.map((z) => z.right)),
  y1: 1920 - Math.max(...PLATFORM_ZONES.map((z) => z.bottom)),
  /** below this y the right edge moves in to `x1Low` (button column) */
  lowFromY: Math.min(...PLATFORM_ZONES.flatMap((z) => (z.rightColumn ? [z.rightColumn.fromY] : []))),
  x1Low: 1080 - Math.max(...PLATFORM_ZONES.map((z) => Math.max(z.right, z.rightColumn?.right ?? 0))),
});

/** px of the rect [x0, y0, x1, y1] that falls outside the required zone (0 = fully inside), tolerance 2 px. */
export function outsideRequiredZone(r: readonly [number, number, number, number]): number {
  const z = REQUIRED_ZONE;
  const [x0, y0, x1, y1] = r;
  const right = y1 > z.lowFromY ? z.x1Low : z.x1;
  return Math.max(0, z.x0 - x0 - 2, z.y0 - y0 - 2, x1 - right - 2, y1 - z.y1 - 2);
}
