ceiling-raise: dashboard-page JavaScript +8 The bytes are ScrollArea's check that a tabindex move leaves its element focusable, which skips the frame and the focusable query a roving tabindex would cost; CI measured 92,708 over a ceiling of 92,700.[^dashboard]

[^dashboard]: https://github.com/ourostack/ouro-ui/actions/runs/49395652333/job/152031999502 verify:fileLine(registry/ouro/components/ouro/scroll-area/scroll-area.tsx, /hasFocusable && \(r\.target as Element\)\.matches\(focusable\)/) verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49395652333/job/152031999502)
