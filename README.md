# Agentic BSC

Agentic BSC is an exploratory, local-first strategy execution workspace. It models goals, measures, alignment, action plans, teams, review evidence, and versioned strategy publication.

This repository contains synthetic demo data only. It does not contain production credentials, customer data, company datasets, or a production deployment configuration.

## Contents

- `hengce/`: React and Node.js application, SQLite migrations, and automated tests.
- `enterprise-cockpit-prd.md`: product requirements.
- `一期技术方案/`: architecture, data model, OpenAPI contract, and metric design.

## Run locally

Requirements: Node.js 22+, pnpm 10+, and Python 3.11+ for the browser/API test suites.

```sh
cd hengce
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Open <http://127.0.0.1:4317/>. On first startup, synthetic demo users and random initial passwords are written to `hengce/data/测试账号.txt`. Set `HC_TEST_PASSWORD` only when deterministic local test credentials are required.

See [`hengce/README.md`](hengce/README.md) for routes, behavior, test commands, backup guidance, and implementation details.

## Render demo

The included `render.yaml` creates a free Render web service. A sanitized SQLite snapshot in `hengce/seed/demo.sqlite` supplies the initial goals, action plans, metrics, observations, and version history. During Blueprint setup, provide a strong `HC_TEST_PASSWORD` as a secret environment variable. The free service uses an ephemeral filesystem: redeploying or rebuilding resets the SQLite database to this demo snapshot, while the configured demo password remains stable.

## Scope

This is a test and exploration project. Before any production use, replace demo provisioning, review authorization boundaries, configure managed secrets and storage, and perform an independent security assessment.
