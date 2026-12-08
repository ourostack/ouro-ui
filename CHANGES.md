# Changes in this release

- Sheet: a sheet let go mid-flick now settles where Ouro's stiffest spring puts it, at any height; a tall sheet's curve gets more points.
- Changed: [Sheet installs lib/ouro/spring.ts with it, and its carried settle reads Ouro's stiffest response, `STIFFEST_RESPONSE` at 0.25 s as before, from there](registry/ouro/lib/ouro/spring.ts "verify:fileLine(registry/ouro/lib/ouro/spring.ts, /const STIFFEST_RESPONSE = 0\.25;/) verify:fileLine(registry/ouro/components/ouro/sheet/sheet-parts.tsx, /import \{ springEasing \} from/) verify:fileLine(registry/ouro/lib/ouro/spring-easing.ts, /response = STIFFEST_RESPONSE, tolerance = 0\.1/)"): the one constant Ouro Feel's gesture check also judges a flick against.
