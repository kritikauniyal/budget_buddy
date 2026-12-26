import { extendTailwindMerge } from 'tailwind-merge';

const merge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['display', 'title-lg', 'title', 'heading', 'body', 'input', 'label', 'caption'] }],
    },
  },
});
export const cn = (...parts: (string | false | null | undefined)[]) => merge(parts.filter(Boolean).join(' '));
