// Local helper for the OG image / feature graphic templates: serves public/ plus this folder on 127.0.0.1:3098.
import e from 'express';
import { fileURLToPath } from 'url';
import { join, dirname } from 'path';

const here = dirname(fileURLToPath(import.meta.url));
e().use(e.static(here, { extensions: ['html'] })).use(e.static(join(here, '../../public'))).listen(3098, '127.0.0.1');
