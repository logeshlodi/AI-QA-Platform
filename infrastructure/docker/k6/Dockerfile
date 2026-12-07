# k6 with the Kafka extension (xk6-kafka), for the kafka load profile. Built with xk6 and pinned:
# k6's automatic extension resolution does not offer xk6-kafka for k6 v2 ("unknown dependency").
# xk6-kafka v2 uses confluent-kafka-go (librdkafka through cgo), so it builds with CGO_ENABLED=1
# against glibc, and runs on Debian rather than k6's own Alpine image.
FROM golang:1.26-bookworm AS build
RUN go install go.k6.io/xk6/cmd/xk6@v1.5.1
RUN CGO_ENABLED=1 xk6 build v2.4.0 --with github.com/mostafa/xk6-kafka/v2@v2.2.0 --output /tmp/k6

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY --from=build /tmp/k6 /usr/bin/k6
# A non-root user by default, like k6's own image; the compose service runs it as root only to write
# its summary into a folder owned by whoever runs the tests.
RUN useradd --uid 12345 --create-home k6
USER k6
ENTRYPOINT ["k6"]
