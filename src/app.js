import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const IMAGE_TYPES = new Map([
  ['image/jpeg', '.jpg'], ['image/png', '.png'],
  ['image/gif', '.gif'], ['image/webp', '.webp']
]);
const errorBody = (code, message) => ({ error: { code, message } });
const isPositiveId = (value) => /^\d+$/.test(value) && Number(value) > 0;
const cleanName = (value) => typeof value === 'string' ? value.trim() : '';

function hasImageSignature(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer)) return false;
  if (mimeType === 'image/jpeg') return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimeType === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (mimeType === 'image/gif') return buffer.subarray(0, 6).toString('ascii').match(/^GIF8[79]a$/) !== null;
  if (mimeType === 'image/webp') return buffer.length > 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

function createUpload(photoDir) {
  const storage = multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, photoDir),
    filename: (_req, file, callback) => {
      const extension = IMAGE_TYPES.get(file.mimetype);
      callback(null, `${randomUUID()}${extension || '.upload'}`);
    }
  });
  return multer({
    storage,
    limits: { fileSize: MAX_FILE_SIZE, files: 1 },
    fileFilter: (_req, file, callback) => {
      if (!IMAGE_TYPES.has(file.mimetype)) return callback(new Error('UNSUPPORTED_IMAGE_TYPE'));
      callback(null, true);
    }
  }).single('photo');
}

const ERROR_MESSAGES = {
  INVALID_NAME: 'Name is required and must not exceed 200 characters',
  ITEM_NOT_FOUND: 'Inventory item was not found',
  PHOTO_NOT_FOUND: 'This item has no photo',
  INVALID_PHOTO: 'Uploaded file is not a supported image',
  INVALID_ID: 'ID must be a positive integer'
};

export function createApp({ db, express, photoDir, swaggerUi, openapiDocument }) {
  const app = express();
  const upload = createUpload(photoDir);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb', strict: true }));
  app.use(express.urlencoded({ extended: false, limit: '16kb' }));

  const findItem = async (id) => db.oneOrNone(
    'SELECT id, name, description, photo_filename, photo_mime_type, created_at, updated_at FROM inventory_items WHERE id = $1',
    [id]
  );
  const serialize = (row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    photoUrl: row.photo_filename ? `/api/items/${row.id}/photo` : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });
  const sendError = (res, status, code) => res.status(status).json(errorBody(code, ERROR_MESSAGES[code] || code));

  app.get('/health', async (_req, res, next) => {
    try {
      await db.one('SELECT 1');
      res.status(200).json({ status: 'ok', database: 'connected' });
    } catch (err) { next(err); }
  });

  // The two source HTML files are delivered as ordinary browser pages.
  app.get('/register-form', (_req, res) => res.sendFile(path.resolve('public/RegisterForm.html')));
  app.get('/search-form', (_req, res) => res.sendFile(path.resolve('public/SearchForm.html')));

  // HTML registration form: multipart/form-data, including an optional image file.
  app.post('/register', upload, async (req, res, next) => {
    let savedFile = req.file?.filename;
    try {
      const name = cleanName(req.body?.inventory_name);
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      if (!name || name.length > 200) {
        if (savedFile) await fs.unlink(path.join(photoDir, savedFile)).catch(() => {});
        return res.status(400).type('html').send('<h1>Registration failed</h1><p>Name is required (maximum 200 characters).</p><a href="/register-form">Back</a>');
      }
      if (req.file && !hasImageSignature(await fs.readFile(req.file.path), req.file.mimetype)) {
        await fs.unlink(req.file.path).catch(() => {});
        return res.status(415).type('html').send('<h1>Unsupported photo</h1><p>The uploaded file content is not a supported image.</p><a href="/register-form">Back</a>');
      }
      const row = await db.one(
        `INSERT INTO inventory_items(name, description, photo_filename, photo_mime_type)
         VALUES($1, $2, $3, $4)
         RETURNING id, name, description, photo_filename, photo_mime_type, created_at, updated_at`,
        [name, description, req.file?.filename || null, req.file?.mimetype || null]
      );
      savedFile = null;
      res.status(201).type('html').send(
        `<h1>Item registered</h1><p>ID: ${row.id}</p><p>Name: ${escapeHtml(row.name)}</p><p><a href="/search-form">Search items</a></p>`
      );
    } catch (err) {
      if (savedFile) await fs.unlink(path.join(photoDir, savedFile)).catch(() => {});
      next(err);
    }
  });

  // Search form submits application/x-www-form-urlencoded fields. Unchecked checkboxes are omitted by HTML.
  app.post('/search', async (req, res, next) => {
    try {
      const id = String(req.body?.id ?? '');
      if (!isPositiveId(id)) return res.status(400).type('html').send('<h1>Invalid ID</h1><a href="/search-form">Back</a>');
      const row = await findItem(id);
      if (!row) return res.status(404).type('html').send('<h1>Item not found</h1><a href="/search-form">Back</a>');
      const withPhoto = req.body?.includePhoto === 'on';
      const photo = withPhoto && row.photo_filename ? `<p><a href="/api/items/${row.id}/photo">View photo</a></p>` : '';
      res.status(200).type('html').send(`<h1>Inventory item</h1><p>ID: ${row.id}</p><p>Name: ${escapeHtml(row.name)}</p><p>Description: ${escapeHtml(row.description)}</p>${photo}<p><a href="/search-form">Back</a></p>`);
    } catch (err) { next(err); }
  });

  // JSON API registration without a photo (photo is optional).
  app.post('/api/items', async (req, res, next) => {
    try {
      const name = cleanName(req.body?.name);
      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      if (!name || name.length > 200) return sendError(res, 400, 'INVALID_NAME');
      const row = await db.one(
        `INSERT INTO inventory_items(name, description)
         VALUES($1, $2)
         RETURNING id, name, description, photo_filename, photo_mime_type, created_at, updated_at`,
        [name, description]
      );
      res.location(`/api/items/${row.id}`).status(201).json(serialize(row));
    } catch (err) { next(err); }
  });

  app.get('/api/items', async (_req, res, next) => {
    try {
      const rows = await db.manyOrNone(
        'SELECT id, name, description, photo_filename, photo_mime_type, created_at, updated_at FROM inventory_items ORDER BY id'
      );
      res.status(200).json({ items: rows.map(serialize) });
    } catch (err) { next(err); }
  });

  app.get('/api/items/:id', async (req, res, next) => {
    try {
      if (!isPositiveId(req.params.id)) return sendError(res, 400, 'INVALID_ID');
      const row = await findItem(req.params.id);
      if (!row) return sendError(res, 404, 'ITEM_NOT_FOUND');
      res.status(200).json(serialize(row));
    } catch (err) { next(err); }
  });

  // PATCH supports partial changes: name and/or description.
  app.patch('/api/items/:id', async (req, res, next) => {
    try {
      if (!isPositiveId(req.params.id)) return sendError(res, 400, 'INVALID_ID');
      const { name, description } = req.body ?? {};
      if (name === undefined && description === undefined) return sendError(res, 400, 'INVALID_UPDATE');
      if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.trim().length > 200)) return sendError(res, 400, 'INVALID_NAME');
      if (description !== undefined && typeof description !== 'string') return sendError(res, 400, 'INVALID_DESCRIPTION');
      const row = await db.oneOrNone(
        `UPDATE inventory_items
         SET name = COALESCE($2, name), description = COALESCE($3, description), updated_at = NOW()
         WHERE id = $1
         RETURNING id, name, description, photo_filename, photo_mime_type, created_at, updated_at`,
        [req.params.id, name === undefined ? null : name.trim(), description === undefined ? null : description.trim()]
      );
      if (!row) return sendError(res, 404, 'ITEM_NOT_FOUND');
      res.status(200).json(serialize(row));
    } catch (err) { next(err); }
  });

  // Return photo bytes with its image MIME type so browsers render the image inline.
  app.get('/api/items/:id/photo', async (req, res, next) => {
    try {
      if (!isPositiveId(req.params.id)) return sendError(res, 400, 'INVALID_ID');
      const row = await findItem(req.params.id);
      if (!row) return sendError(res, 404, 'ITEM_NOT_FOUND');
      if (!row.photo_filename) return sendError(res, 404, 'PHOTO_NOT_FOUND');
      res.type(row.photo_mime_type);
      res.set('Content-Disposition', 'inline');
      res.sendFile(path.resolve(photoDir, row.photo_filename));
    } catch (err) { next(err); }
  });

  // Replace photo. A metadata update is done after the new file has been validated.
  app.put('/api/items/:id/photo', upload, async (req, res, next) => {
    const newFilename = req.file?.filename;
    try {
      if (!isPositiveId(req.params.id)) {
        if (req.file) await fs.unlink(req.file.path).catch(() => {});
        return sendError(res, 400, 'INVALID_ID');
      }
      if (!req.file) return sendError(res, 400, 'PHOTO_REQUIRED');
      const buffer = await fs.readFile(req.file.path);
      if (!hasImageSignature(buffer, req.file.mimetype)) {
        await fs.unlink(req.file.path).catch(() => {});
        return sendError(res, 415, 'INVALID_PHOTO');
      }
      const previous = await db.oneOrNone(
        'SELECT photo_filename FROM inventory_items WHERE id = $1',
        [req.params.id]
      );
      if (!previous) {
        await fs.unlink(req.file.path).catch(() => {});
        return sendError(res, 404, 'ITEM_NOT_FOUND');
      }
      const row = await db.one(
        `UPDATE inventory_items SET photo_filename = $2, photo_mime_type = $3, updated_at = NOW()
         WHERE id = $1
         RETURNING id, name, description, photo_filename, photo_mime_type, created_at, updated_at`,
        [req.params.id, newFilename, req.file.mimetype]
      );
      // Remove the old file only after the database points to the replacement.
      if (previous.photo_filename && previous.photo_filename !== newFilename) {
        await fs.unlink(path.join(photoDir, previous.photo_filename)).catch((err) => { if (err.code !== 'ENOENT') console.error(err); });
      }
      res.status(200).json(serialize(row));
    } catch (err) {
      if (newFilename) await fs.unlink(path.join(photoDir, newFilename)).catch(() => {});
      next(err);
    }
  });

  app.delete('/api/items/:id', async (req, res, next) => {
    try {
      if (!isPositiveId(req.params.id)) return sendError(res, 400, 'INVALID_ID');
      const row = await db.oneOrNone(
        'DELETE FROM inventory_items WHERE id = $1 RETURNING photo_filename',
        [req.params.id]
      );
      if (!row) return sendError(res, 404, 'ITEM_NOT_FOUND');
      if (row.photo_filename) await fs.unlink(path.join(photoDir, row.photo_filename)).catch((err) => { if (err.code !== 'ENOENT') throw err; });
      res.status(204).end();
    } catch (err) { next(err); }
  });

  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapiDocument));
  // Distinguish an unsupported method on a known route (405) from an unknown path (404).
  app.use((req, res, next) => {
    const routes = [
      [/^\/health$/, ['GET']],
      [/^\/register-form$/, ['GET']],
      [/^\/search-form$/, ['GET']],
      [/^\/register$/, ['POST']],
      [/^\/search$/, ['POST']],
      [/^\/api\/items$/, ['GET', 'POST']],
      [/^\/api\/items\/\d+$/, ['GET', 'PATCH', 'DELETE']],
      [/^\/api\/items\/\d+\/photo$/, ['GET', 'PUT']]
    ];
    const route = routes.find(([pattern]) => pattern.test(req.path));
    if (route && !route[1].includes(req.method)) {
      res.set('Allow', route[1].join(', '));
      return res.status(405).json(errorBody('METHOD_NOT_ALLOWED', `Method ${req.method} is not allowed for ${req.path}`));
    }
    next();
  });
  app.use((req, res) => res.status(404).json(errorBody('NOT_FOUND', `Route ${req.method} ${req.path} was not found`)));
  app.use((err, req, res, _next) => {
    if (res.headersSent) return;
    const fail = (status, code, message) => {
      if (req.path === '/register' && req.accepts('html')) {
        return res.status(status).type('html').send(`<h1>${status} ${escapeHtml(code)}</h1><p>${escapeHtml(message)}</p><a href="/register-form">Back to registration</a>`);
      }
      return res.status(status).json(errorBody(code, message));
    };
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return fail(413, 'FILE_TOO_LARGE', 'Photo must be no larger than 5 MB');
    if (err.message === 'UNSUPPORTED_IMAGE_TYPE') return fail(415, 'INVALID_PHOTO', 'Only JPEG, PNG, GIF and WebP images are accepted');
    if (err instanceof SyntaxError && 'body' in err) return fail(400, 'INVALID_JSON', 'Request body contains invalid JSON');
    if (err.type === 'entity.too.large') return fail(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds the configured limit');
    console.error(err);
    return fail(500, 'INTERNAL_ERROR', 'An unexpected server error occurred');
  });
  return app;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
