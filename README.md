# just-db

Same-engine only: a Postgres dump restores to Postgres, a MySQL dump restores to MySQL.

Two binaries share one Go engine:

- `just-db serve` — web UI for EasyPanel / Docker
- Wails desktop app — native window on Debian, Fedora, Arch, and macOS

SQLite is not implemented in version 1.0.0.

## Version 1.0.0

- The workspace uses the full window width. On wide screens, Export shows its options side by side, Restore shows the target in two panes, and a side panel shows the latest result, recent dumps, and a live restore plan. Tools & settings uses two columns.
- After a restore starts, the Restore form returns to **Choose a source** with the file and every option cleared.
- Clicking anywhere in the file drop area opens the file picker.
- The Docker image is based on Alpine with only the PostgreSQL 18 and MariaDB client tools, so it can export PostgreSQL 18 servers and is much smaller.

Guides and current limitations: [documentation index](docs/README.md).

## Requirements

- Go 1.25+ (`export PATH="$HOME/.local/go/bin:$PATH"` if you installed the official tarball under `~/.local/go`)
- Node.js 22+ (frontend)
- For desktop: [Wails v2](https://wails.io/) plus GTK/WebKit on Linux
- Client tools on the machine or in the image: `pg_dump`, `pg_restore`, `psql`, `mysqldump`/`mariadb-dump`, `mysql`/`mariadb`

## Commands

```bash
go run ./cmd/just-db version
go run ./cmd/just-db tools
go run ./cmd/just-db serve -listen 127.0.0.1:8080
go run ./cmd/just-db test -engine postgres -host 127.0.0.1 -user justdb -database justdb
go run ./cmd/just-db export -engine postgres -host 127.0.0.1 -user justdb -database justdb -format custom -out ./data/backups/app.dump
go run ./cmd/just-db import -engine postgres -host 127.0.0.1 -user justdb -database justdb -in ./data/backups/app.dump -confirm
go run ./cmd/just-db profile save -name prod -engine postgres -host 127.0.0.1 -user justdb -database justdb
go run ./cmd/just-db test -profile prod
go run ./cmd/just-db export -profile prod -format custom -out ./data/backups/app.dump
go run ./cmd/just-db export -engine mysql -host 127.0.0.1 -port 3306 -user justdb -database justdb -format sql -out ./data/backups/app.sql
go run ./cmd/just-db export -profile prod -tables users,orders -content schema -out ./data/backups/structure.dump
go run ./cmd/just-db import -engine mysql -host 127.0.0.1 -port 3306 -user justdb -database justdb -in ./data/backups/app.sql -confirm
```

Imports also accept `.gz` files containing SQL or PostgreSQL custom dumps, and `.zip` archives containing exactly one `.sql`, `.dump`, `.backup`, or `.pgdump` file. The app detects the decompressed format, validates the archive before restoring, and removes the temporary extracted file afterward. The host needs temporary disk space for the decompressed dump. MySQL / MariaDB accepts SQL contents only.

Password: `-password`, or the environment fallbacks `JUSTDB_PASSWORD`, `PGPASSWORD`, and `MYSQL_PWD`. The engines pass PostgreSQL passwords through the child environment and MySQL passwords through a temporary defaults file.

For PostgreSQL backups intended to restore to the same server major, use matching-major client tools. The app currently selects the first executables found, without automatic version matching. See [tool discovery and version troubleshooting](docs/troubleshooting.md).

```bash
make test
make frontend
make serve
```

Desktop, from the repository root:

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@v2.15.0
wails doctor
make desktop
```

The GUI executable is **`just-db-desktop`**; the macOS bundle is `desktop/build/bin/just-db.app`. For a universal Intel/Apple Silicon installer, install `create-dmg` and run `make dmg`. Version 1.0.0 produces `dist/just-db-1.0.0.dmg`. Details: [desktop builds and packaging](docs/desktop.md).

To build the Linux x86-64 desktop executable and `.deb`/`.rpm` installers from
macOS with Docker running:

```bash
make package-linux-docker
```

Artifacts are exported to `dist/linux-amd64/`. See [Linux build requirements and
verification limits](docs/desktop.md#build-on-macos-with-docker).

To build the Windows x86-64 desktop `.exe` and installer with Docker running:

```bash
make package-windows-docker
```

Artifacts are exported to `dist/windows-amd64/`. See [Windows packaging and
runtime requirements](docs/desktop.md#windows-packages).

## EasyPanel

To build and push an image to your registry, copy `.env.example` to `.env` and
set `DOCKER_REGISTRY` (for example, `registry.example.com/team`, without a
URL scheme or trailing slash). From the repository root, run:

```bash
make docker
```

The Makefile loads `.env` as shell-compatible assignments. This builds
`DOCKER_REGISTRY/just-db:latest` and pushes it after a successful build.
Docker builds both the frontend and Go binary inside the image. Log in with
`docker login <registry-host>` first if your registry requires authentication.

Step-by-step: [docs/easypanel.md](docs/easypanel.md).

Same project as the database, domain to port **8080**, volume `/data`. Optional basic auth: `JUSTDB_AUTH_USER` / `JUSTDB_AUTH_PASSWORD`. Prefill the UI with `JUSTDB_ENGINE`, `JUSTDB_HOST`, `JUSTDB_USER`, `JUSTDB_PASSWORD`, `JUSTDB_DATABASE`. Optional profile key: `JUSTDB_PROFILES_KEY` (keeps the encryption key off the volume).

```bash
docker build -t just-db .
docker run --rm -p 8080:8080 -v justdb-data:/data \
  -e JUSTDB_AUTH_USER=admin \
  -e JUSTDB_AUTH_PASSWORD=secret \
  just-db
```
