# Build-Context ist das Projekt-Root (siehe docker-compose.yml)

# ---- Build-Stage ----
FROM golang:1.22-alpine AS build
WORKDIR /src
COPY backend/go.mod ./
# go.sum optional (wird sonst beim Build erzeugt)
COPY backend/go.su[m] ./
RUN go mod download || true
COPY backend/ ./
RUN go mod tidy && CGO_ENABLED=0 go build -o /piano .

# ---- Runtime-Stage ----
FROM alpine:3.20
WORKDIR /app
COPY --from=build /piano /app/piano
COPY frontend/ /frontend/
ENV FRONTEND_DIR=/frontend
EXPOSE 3000
CMD ["/app/piano"]
