# The build context is the project root (see docker-compose.yml)

# ---- build stage ----
FROM golang:1.22-alpine AS build
WORKDIR /src
COPY backend/go.mod ./
# go.sum is optional (generated during the build otherwise)
COPY backend/go.su[m] ./
RUN go mod download || true
COPY backend/ ./
RUN go mod tidy && CGO_ENABLED=0 go build -o /piano .

# ---- runtime stage ----
FROM alpine:3.20
WORKDIR /app
COPY --from=build /piano /app/piano
COPY frontend/ /frontend/
ENV FRONTEND_DIR=/frontend
EXPOSE 3000
CMD ["/app/piano"]
