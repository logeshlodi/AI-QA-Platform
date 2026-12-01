# Example lines

- [service] order-service — orders and products over HTTP 8080, gRPC 50051, Kafka orders.* (order-service.service)
- [endpoint] POST /orders — place an order (order-service.endpoint.post-orders)
- [topic] orders.dlq — dead letters for unparseable orders (order-service.topic.dead-letter)
