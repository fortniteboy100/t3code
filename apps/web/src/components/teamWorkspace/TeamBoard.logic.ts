/** The longest copy of a pinned message a post keeps, as the contract allows. */
export const EXCERPT_LENGTH = 600;

/** A message's words without markdown marks, for the copy a post keeps. */
export function plainExcerpt(markdown: string): string {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]{0,3}(?:#{1,6}|>|[-*+]|\d+[.)])[ \t]+/gm, "")
    .replace(/[`*_~]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return (plain === "" ? markdown.trim() : plain).slice(0, EXCERPT_LENGTH);
}

/**
 * One whole word from the excerpt for find to look for. The jump itself starts at the pinned
 * message's id; one plain word is all find needs to land there, and it matches however the
 * message was formatted.
 */
export function findQueryFor(excerpt: string): string | null {
  const words = (excerpt.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? []).slice(0, 16);
  let best: string | null = null;
  for (const word of words) {
    if (Array.from(word).length >= 3 && (best === null || word.length > best.length)) best = word;
  }
  return best;
}
