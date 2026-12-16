# Changes in this release

- Fix: Ouro base check (`base-check.ts`) keys `@font-face` rules by `font-family`, so an app's own `@font-face` declarations are not flagged as overrides of `ouro-base`'s `Ouro Text` face (#5386).
