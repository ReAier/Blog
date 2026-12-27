import { pathToFileURL } from 'node:url';
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { postSchema } from './lib/post-schema';
import { getContentPaths } from './lib/content-paths';

const blog = defineCollection({
  loader: glob({ base: pathToFileURL(getContentPaths().blog), pattern: '**/*.md' }),
  schema: postSchema,
});

export const collections = { blog };
