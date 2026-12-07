# Lab 7 — Inventory Service

Express 5 inventory service with PostgreSQL, browser HTML forms, JSON API, image uploads, OpenAPI/Swagger UI, Docker Compose, nodemon and Node Inspector.

## Requirements

- Docker Engine / Docker Desktop with Docker Compose
- Git (optional)

## First run

```bash
cp .env.sample .env
```

Set a private `DB_PASSWORD` in `.env`; do not commit `.env`. Then start the server and database with one command:

```bash
docker compose up --build
```

The service, forms and Swagger UI use `http://localhost:8080`:

- Swagger: <http://localhost:8080/docs>
- Registration form: <http://localhost:8080/register-form>
- Search form: <http://localhost:8080/search-form>
- Health: <http://localhost:8080/health>

`HOST`, `PORT`, and `PHOTO_DIR` are required command-line arguments to the Node process. Compose passes these arguments from `.env` into the container. The photo directory is bind-mounted as `./uploads` so files survive container recreation and remain outside Git. PostgreSQL data is stored in the named volume `postgres_data`.

Stop containers without erasing the data:

```bash
docker compose down
```

This removes the database and photo files:

```bash
docker compose down --volumes
```

## API overview

| Method | Path | Purpose |
|---|---|---|
| GET | `/register-form` | Serve the registration HTML form |
| POST | `/register` | Submit browser form (`multipart/form-data`) |
| GET | `/search-form` | Serve the search HTML form |
| POST | `/search` | Submit search form (`application/x-www-form-urlencoded`) |
| POST | `/api/items` | Create an item from JSON; photo is optional/later uploaded |
| GET | `/api/items` | List all items as JSON |
| GET | `/api/items/{id}` | Get one item as JSON |
| PATCH | `/api/items/{id}` | Partially update name and/or description |
| GET | `/api/items/{id}/photo` | Serve image bytes inline with `image/*` content type |
| PUT | `/api/items/{id}/photo` | Replace photo using multipart form-data |
| DELETE | `/api/items/{id}` | Delete item and its photo |

IDs are positive PostgreSQL-generated integers. Names are required and up to 200 characters. Descriptions default to empty. Photos are optional during registration, limited to JPEG/PNG/GIF/WebP and 5 MB. The server checks both declared MIME type and file signature. Old photo files are removed after replacement; associated photos are removed when an item is deleted.

## Postman

Import `postman_collection.json`. Set collection variable `baseUrl` once. The photo upload request requires selecting a local image file in Postman (`Body → form-data → photo → File`).

## Debugging and auto-restart

Compose starts nodemon with Node Inspector listening on `0.0.0.0:9229`; the source folder is bind-mounted so edits are visible in the running container. In Chrome, open `chrome://inspect`, configure `localhost:9229`, then inspect the Node target and set a breakpoint in an Express handler. Do not expose port 9229 on a public production server.

## OpenAPI validation

```bash
npm run lint:openapi
```

The SQL bootstrap script runs only for a fresh PostgreSQL volume. For later schema changes, add versioned migrations rather than expecting `init.sql` to rerun.
