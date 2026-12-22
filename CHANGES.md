# Changes in this release

- Fixed: Ouro check, on a phone on its side, reports `http-error` and `not-ready` from the page it checked. A page that asks for the whole screen (`viewport-fit=cover`) is opened twice there, and the check reported the first answer.
