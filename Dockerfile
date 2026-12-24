FROM node:26-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
COPY shared/ /src/shared/
RUN npm run build

FROM golang:1.26.12-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/ cmd/
COPY internal/ internal/
RUN CGO_ENABLED=0 go build -o /opdeals-server ./cmd/server

FROM alpine:3
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /app
COPY --from=build /opdeals-server /usr/local/bin/opdeals-server
COPY --from=web /src/web/dist web/dist
EXPOSE 8080
ENTRYPOINT ["opdeals-server"]
# Same flags as startCommand in railway.toml (G531). Railway stops reading
# railway.toml on 2027-01-01; without this, a deploy after that date would start
# prod with -schedule and scrape. docker-compose.yml sets its own command, so the
# local scraper is unchanged. TestDockerCMDMatchesRailway keeps the two in step.
CMD ["-web=web/dist", "-serve-only"]
