// Approving an idea puts two tags on its draft: `idea:<id>` links the post back
// to the idea and `format:<class>` feeds Results. They are for the software,
// not for people, so screens leave them out. They must stay on the post.
const FORMAT_TAG = /^format:(text|card|short_loop|short_other|medium|long|unknown)$/;

export const isInternalTag = (name?: string | null): boolean =>
  !!name && (/^idea:\S+$/.test(name) || FORMAT_TAG.test(name));

export const visibleTags = <T,>(
  tags: T[] | null | undefined,
  nameOf: (tag: T) => string | null | undefined
): T[] => (tags || []).filter((tag) => !isInternalTag(nameOf(tag)));

export const isFromIdea = (names: (string | null | undefined)[]): boolean =>
  names.some((name) => !!name && /^idea:\S+$/.test(name));
