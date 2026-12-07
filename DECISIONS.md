# Design decisions — Lab 7 Inventory Service

- **Item identifier:** PostgreSQL-generated positive `BIGINT` identity; clients cannot choose or modify IDs.
- **Photo relation:** photo is a subresource at `/api/items/{id}/photo`. JSON responses contain only a `photoUrl`, not binary image data.
- **Photo storage:** image bytes are stored as files in a persistent bind-mounted directory; PostgreSQL stores a generated filename and MIME type. This keeps database rows compact and lets the browser request an image directly. File and database operations cannot share one atomic transaction, so the implementation validates/saves the new file before changing metadata and removes the previous file afterward.
- **Accepted image formats:** JPEG, PNG, GIF and WebP, maximum 5 MiB. Declared MIME type is checked and basic file signatures are validated; client-supplied MIME alone is not trusted.
- **Photo optionality:** an item can be created without a photo; JSON uses `photoUrl: null`, while requesting a missing photo returns 404.
- **Forms and payloads:** registration form is multipart/form-data because it includes a file; search form is POST application/x-www-form-urlencoded; API create/update operations use application/json. Unchecked HTML checkboxes are omitted from submitted form fields.
- **Update methods:** PATCH changes only supplied name and/or description. PUT replaces the complete photo subresource.
- **Delete policy:** deleting an item removes its photo file after deleting the database row. Replacing a photo stores the new one and updates the row before best-effort cleanup of the previous image.
- **Persistence:** PostgreSQL uses a named Compose volume; images use a host bind mount at `./uploads`. Both survive `docker compose down`, while `docker compose down --volumes` removes the database volume.
- **Method errors:** a known path with an unsupported method returns 405 and an `Allow` header; a path that does not exist returns 404.
- **Development setup:** nodemon and Node Inspector are enabled in the development container; port 9229 is for local debugging only and should not be exposed publicly.
