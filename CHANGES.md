# Changes in this release

- Fixed: the Ouro Current app opens its "Ouro check: what this repository still owes" issue only in [a repository that uses Ouro UI](scripts/current/owed.test.mjs "verify:testExists(scripts/current/owed.test.mjs::owed: a repository the app can see that does not use Ouro UI gets no issue and no line, and neither does a fork, an archived one or an empty one)"), where it used to open one in any repository it could see.
