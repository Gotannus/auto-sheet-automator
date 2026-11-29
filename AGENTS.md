# Architecture rules

- Keep business-profit calculations and mutations in dedicated business modules; existing dashboard calculations must remain unchanged.
- Business-profit endpoints resolve the Gotannus workspace and verify company access before reads or writes; all row mutations also scope by company.
- Business periods use URL search parameters and São Paulo dates; query loaders prime the cache and components subscribe with suspense.
