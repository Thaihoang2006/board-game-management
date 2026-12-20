"""Lightweight concurrent load-testing script for BoardRent Cloud (+0.25 bonus)."""
import argparse
import statistics
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests


def run_load_test(base_url: str, total_requests: int, concurrency: int) -> None:
    url = base_url.rstrip("/") + "/health"
    latencies = []
    errors = 0
    started = time.perf_counter()

    def hit(_idx: int):
        t0 = time.perf_counter()
        try:
            resp = requests.get(url, timeout=8)
            ms = (time.perf_counter() - t0) * 1000.0
            return resp.status_code == 200, ms
        except Exception:
            ms = (time.perf_counter() - t0) * 1000.0
            return False, ms

    with ThreadPoolExecutor(max_workers=concurrency) as pool:
        futures = [pool.submit(hit, i) for i in range(total_requests)]
        for f in as_completed(futures):
            ok, ms = f.result()
            latencies.append(ms)
            if not ok:
                errors += 1

    elapsed = time.perf_counter() - started
    latencies.sort()
    p50 = statistics.median(latencies) if latencies else 0.0
    p95 = latencies[min(len(latencies) - 1, int(len(latencies) * 0.95))] if latencies else 0.0
    rps = total_requests / elapsed if elapsed > 0 else 0.0

    print("=== BoardRent Cloud Load Test Summary ===")
    print(f"Target URL      : {url}")
    print(f"Total Requests  : {total_requests}")
    print(f"Concurrency     : {concurrency}")
    print(f"Total Time      : {elapsed:.2f} s")
    print(f"Throughput      : {rps:.2f} req/s")
    print(f"Latency p50     : {p50:.2f} ms")
    print(f"Latency p95     : {p95:.2f} ms")
    print(f"Error Rate      : {errors}/{total_requests} ({(errors / max(1, total_requests)) * 100:.2f}%)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run concurrent load test against BoardRent Cloud.")
    parser.add_argument("--url", default="http://localhost:8080", help="Base URL of deployed app")
    parser.add_argument("--requests", type=int, default=200, help="Total HTTP requests")
    parser.add_argument("--concurrency", type=int, default=20, help="Concurrent workers")
    args = parser.parse_args()
    run_load_test(args.url, args.requests, args.concurrency)
