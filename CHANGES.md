# Changes in this release

- Fixed: Ouro check times a fixed piece of work before it judges a slow step again, and on a starved runner fails as unjudged instead of reporting a jank finding.
- Improved: TimeGrid keeps its event pieces between renders and caches formatted times, so moving the selection redraws only the events it touches.
