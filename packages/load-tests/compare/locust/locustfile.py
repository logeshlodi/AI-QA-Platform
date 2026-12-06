"""The comparison scenario in Locust: 5 orders a second, each polled until confirmed.

Locust's users loop (a closed model); constant_throughput(1) with 5 users keeps the start rate at
5 a second while responses stay under a second, which is as close to k6's arrival rate as it gets.
"""
import json
import random
import time
import uuid

from locust import HttpUser, constant_throughput, events, task

SKUS = [f"LOAD-{i:03d}" for i in range(1, 21)]
PRICE = {sku: 500 + i * 125 for i, sku in enumerate(SKUS, start=1)}


class Customer(HttpUser):
    wait_time = constant_throughput(1)

    @task
    def order(self):
        lines = [{"sku": s, "quantity": random.randint(1, 3), "unitPriceCents": PRICE[s]} for s in random.sample(SKUS, random.randint(1, 3))]
        body = {
            "id": str(uuid.uuid4()),
            "customerId": str(uuid.uuid4()),
            "currency": "USD",
            "totalCents": sum(l["quantity"] * l["unitPriceCents"] for l in lines),
            "lines": lines,
        }
        started = time.perf_counter()
        with self.client.post("/orders", json=body, name="POST /orders", catch_response=True) as r:
            if r.status_code != 202:
                r.failure(f"status {r.status_code}")
                return
        wait = 0.025
        deadline = started + 10
        while time.perf_counter() < deadline:
            time.sleep(wait)
            with self.client.get(f"/orders/{body['id']}", name="GET /orders/:id", catch_response=True) as r:
                if r.status_code == 404:
                    r.success()
                elif r.status_code == 200 and r.json().get("status") == "confirmed":
                    events.request.fire(
                        request_type="E2E", name="order end to end", response_time=(time.perf_counter() - started) * 1000,
                        response_length=0, exception=None, context={},
                    )
                    return
            wait = min(wait * 1.5, 0.5)
        events.request.fire(request_type="E2E", name="order end to end", response_time=10_000, response_length=0, exception=Exception("not confirmed in 10 s"), context={})
