# syntax=docker/dockerfile:1
FROM node:24-alpine AS ui
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM golang:1.27-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=ui /src/dist ./frontend/dist
RUN CGO_ENABLED=0 go build -ldflags="-s -w" -o /out/just-db ./cmd/just-db

# Only the database clients are installed, not a database server.
# Match the PostgreSQL client major to the newest server you export from.
FROM alpine:3.23
RUN apk add --no-cache ca-certificates tzdata postgresql18-client mariadb-client \
    && pg_dump --version | grep -q " 18\." \
    && pg_restore --version && psql --version && mariadb-dump --version && mariadb --version
COPY --from=build /out/just-db /usr/local/bin/just-db
COPY --from=ui /src/dist /usr/share/just-db/ui
RUN mkdir -p /data/backups
ENV JUSTDB_LISTEN=0.0.0.0:8080 \
    JUSTDB_DATA=/data \
    JUSTDB_UI_DIR=/usr/share/just-db/ui
EXPOSE 8080
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO /dev/null http://127.0.0.1:8080/health || exit 1
WORKDIR /data
ENTRYPOINT ["/usr/local/bin/just-db"]
CMD ["serve"]
