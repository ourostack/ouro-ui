# Changes in this release

- Fixed: [a streaming Markdown link shows its words alone until it closes](registry/ouro/components/ouro/markdown/markdown.test.tsx "verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > keeps a link's words where they are while its address arrives)"), so its words no longer jump left when the link closes, and a half-arrived address no longer shows as a growing link whose icon rides its end and wraps to the next line (#5695).
