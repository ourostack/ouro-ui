# Changes in this release

- Fixed: Autocomplete mounts its list only once the field has been focused or the list has opened, and skips rendering it while closed, so typing in a field with a closed list does less work.
- Fixed: Ouro Feel's `floatingPlaneTangent` judges a floating composer in a one-sided chat, such as an incoming-only one, against the message column's inner edge on the empty side, so a composer flush with that edge is found.
- Fixed: [A TimeGrid event keeps its words whole](registry/ouro/components/ouro/time-grid/time-grid.test.tsx "verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > keeps a timed event's words whole, truncating an overlong word with an ellipsis in a narrow card)"), so a narrow Week view truncates an overlong word with an ellipsis instead of breaking it mid-word.
