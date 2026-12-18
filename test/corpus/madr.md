---
status: accepted
date: "2023-11-02"
decision-makers:
  - Ada
  - Lin
tags:
  - storage
---

# Use SQLite for the job queue

## Context and Problem Statement

Jobs are lost when the process restarts. Where should the queue live?

## Considered Options

- SQLite
- Redis
- A file per job

## Decision Outcome

Chosen option: "SQLite", because it needs no second service.

### Consequences

- Good, because a backup is one file.
- Bad, because it takes one writer at a time.

## More Information

See the benchmark in the repository.
