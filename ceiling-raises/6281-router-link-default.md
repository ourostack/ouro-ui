ceiling-raise: list-detail-page JavaScript +2 The bytes are RouterLink's check for the default link component, which draws the anchor without rendering that component; CI measured 91,956 over a ceiling of 91,954.[^list]

[^list]: https://github.com/ourostack/ouro-ui/actions/runs/49374367369/job/151960839804 verify:fileLine(registry/ouro/lib/ouro/router-link.ts, /linkComponent === DefaultLink \? createElement\("a", linkProps\)/) verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49374367369/job/151960839804)
