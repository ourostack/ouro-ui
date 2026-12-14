# Changes in this release

- Fixed: Avatar's presence dot and ring now [draw their squircle as four cubic Bézier quarters](registry/ouro/components/ouro/avatar/avatar.test.tsx "verify:testExists(registry/ouro/components/ouro/avatar/avatar.test.tsx::Avatar presence > draws the filled dot and ring as four cubic squircle curves rather than a segmented polygon, so WebKit paints both layers alike)") instead of a 48-segment polygon, so WebKit paints them identically on composited and non-composited layers.
