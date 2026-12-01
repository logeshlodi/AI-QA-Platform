# Example

| Step                  | Time  | Fails | Issue   | Proposal                                      | Saves                |
| --------------------- | ----- | ----- | ------- | --------------------------------------------- | -------------------- |
| Install browsers      | 4 min | 0 %   | slow    | cache ~/.cache/ms-playwright by lockfile hash | ~3 min/run           |
| Android emulator boot | 6 min | 8 %   | fragile | snapshot boot, health check before tests      | ~5 min, fewer reruns |
