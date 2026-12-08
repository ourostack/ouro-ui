# Changes in this release

- Fixed: Composer's resize edge drops its drag highlight at once when a drag ends with the pointer off the edge, so nothing is left half-lit after the drag.
- Changed: [Sheet installs lib/ouro/spring.ts with it, and its carried settle reads Ouro's stiffest response, `STIFFEST_RESPONSE` at 0.25 s as before, from there](registry/ouro/lib/ouro/spring.ts "verify:fileLine(registry/ouro/lib/ouro/spring.ts, /const STIFFEST_RESPONSE = 0\.25;/) verify:fileLine(registry/ouro/components/ouro/sheet/sheet-parts.tsx, /import \{ STIFFEST_RESPONSE \} from/)"): the one constant Ouro Feel's gesture check also judges a flick against.
