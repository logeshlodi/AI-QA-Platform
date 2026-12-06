package aiqa;

import static io.gatling.javaapi.core.CoreDsl.*;
import static io.gatling.javaapi.http.HttpDsl.*;

import io.gatling.javaapi.core.*;
import io.gatling.javaapi.http.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.ThreadLocalRandom;

/** The comparison scenario: 5 orders a second for a minute (open model), each polled until confirmed. */
public class OrderFlowSimulation extends Simulation {
  private static final String BASE = System.getProperty("baseUrl", "http://order-service:8080");

  private static Map<String, Object> order() {
    ThreadLocalRandom r = ThreadLocalRandom.current();
    int sku = r.nextInt(1, 21);
    int quantity = r.nextInt(1, 4);
    int price = 500 + sku * 125;
    String body = String.format(
        "{\"id\":\"%s\",\"customerId\":\"%s\",\"currency\":\"USD\",\"totalCents\":%d,\"lines\":[{\"sku\":\"LOAD-%03d\",\"quantity\":%d,\"unitPriceCents\":%d}]}",
        UUID.randomUUID(), UUID.randomUUID(), quantity * price, sku, quantity, price);
    return Map.of("body", body);
  }

  ScenarioBuilder orders = scenario("orders")
      .feed(java.util.stream.Stream.generate(OrderFlowSimulation::order).iterator())
      .exec(http("POST /orders").post("/orders").body(StringBody("#{body}")).asJson()
          .check(status().is(202), jsonPath("$.orderId").saveAs("id")))
      .exec(session -> session.set("status", "").set("started", System.currentTimeMillis()))
      .asLongAs(session -> !session.getString("status").equals("confirmed") && System.currentTimeMillis() - session.getLong("started") < 10_000)
      .on(pause(Duration.ofMillis(100))
          .exec(http("GET /orders/:id").get("/orders/#{id}").check(status().in(200, 404),
              jsonPath("$.status").optional().saveAs("status"))))
      .exec(session -> session.set("e2e", System.currentTimeMillis() - session.getLong("started")));

  {
    setUp(orders.injectOpen(constantUsersPerSec(5).during(Duration.ofMinutes(1))))
        .protocols(http.baseUrl(BASE).contentTypeHeader("application/json"))
        .assertions(global().failedRequests().percent().lt(1.0), details("POST /orders").responseTime().percentile(95).lt(300));
  }
}
