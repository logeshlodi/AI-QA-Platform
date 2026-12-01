# Layers and where code belongs

| Layer                   | Holds                                                         | Never holds                                |
| ----------------------- | ------------------------------------------------------------- | ------------------------------------------ |
| Spec                    | one behaviour, its assertions, `test.step`                    | raw HTTP, raw selectors, set-up loops      |
| Flow                    | a journey across pages                                        | assertions about outcomes                  |
| Page object / component | locators (described), user actions                            | assertions (except page loaded), test data |
| Client                  | one service's HTTP operations, zod parsing                    | assertions                                 |
| Fixture                 | set-up and clean-up, created on demand                        | test logic                                 |
| Engine                  | logic behind an interface; a factory picks the implementation | knowledge of a concrete adapter            |

Signals of a design problem: the same `fetch` or selector in two files; a package importing another's
`src/<internal>` instead of its index; `beforeEach` doing set-up a fixture should own; an empty
`catch`; `Math.random()` or `Date.now()` in logic that a test cannot control.
