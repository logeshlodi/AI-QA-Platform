# Example

| Service       | Owns             | Interface                              | Depends on                       | Called by                    |
| ------------- | ---------------- | -------------------------------------- | -------------------------------- | ---------------------------- |
| order-service | orders, products | HTTP 8080, gRPC 50051, topics orders.* | Postgres, Mongo, Kafka, RabbitMQ | web, api-framework tests, k6 |
