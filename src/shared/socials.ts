// The owner's social media links, at the bottom of the about and contact pages.

export const SOCIALS = {
  instagram: { label: "Instagram", host: /(^|\.)instagram\.com$/, fromHandle: "https://www.instagram.com/" },
  // Pinterest has a site per country, e.g. pinterest.com.au
  pinterest: { label: "Pinterest", host: /(^|\.)pinterest\.(com|[a-z]{2}|com?\.[a-z]{2})$|^pin\.it$/, fromHandle: "https://www.pinterest.com/" },
  youtube: { label: "YouTube", host: /(^|\.)youtube\.com$|^youtu\.be$/, fromHandle: "https://www.youtube.com/@" },
} as const;

export type Social = keyof typeof SOCIALS;
export type SocialLinks = Record<Social, string | null>;

export const SOCIAL_NAMES = Object.keys(SOCIALS) as Social[];

export class SocialError extends Error {}

/** A link, with or without https://, or an @name, as a full link to that site. Blank = none. */
function cleanLink(social: Social, input: unknown): string | null {
  const { label, host, fromHandle } = SOCIALS[social];
  const text = typeof input === "string" ? input.trim() : "";
  if (!text) return null;
  if (/^@[\w.-]{1,60}$/.test(text)) return fromHandle + text.slice(1);
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    url.protocol = "https:";
    if (host.test(url.hostname) && !url.username && !url.port && url.href.length <= 300) return url.href;
  } catch {
    // not a link: the error below
  }
  throw new SocialError(`That doesn't look like a ${label} link. Paste the address of your page, or type your @name.`);
}

export function cleanSocials(input: unknown): SocialLinks {
  const v = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  return Object.fromEntries(SOCIAL_NAMES.map((s) => [s, cleanLink(s, v[s])])) as SocialLinks;
}

export const NO_SOCIALS: SocialLinks = cleanSocials(null);
