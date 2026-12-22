# Kinds of tests

Guidance for picking the kind of test when you write one, not a rule. The
rules stay in "Test and try it" in the `guidelines` skill: a test that
fails without the change, through the way the code is used, in the style
of the tests already there.

## Start from what the project has

- Use the kinds of tests and the tools the project already has. A kind
  below that needs a tool the project lacks is a suggestion for the
  maintainer, not something to add with the change: a new tool is a new
  dependency ("Dependencies" in the `guidelines` skill).
- When the `project` skill names the kinds of tests the project uses, it
  wins over this file.

## Which kind fits

Look at what the behaviour does. More than one can fit; pick the one
that would catch the bug you fear most, at the lowest cost.

- **Integration test.** The code's path crosses a database, an outside
  service or a permission check. Run the real code, with fakes only for
  the outside services, at their boundary.
- **End-to-end test.** A person goes through it in the browser or the
  app.
- **Snapshot or golden test.** Its output is a contract that other
  people or systems read, such as an API response, an email, a report or
  a request to a service. Compare the output with a committed file.
- **Property-based test.** Pure logic with many possible inputs, such as
  parsing or money math. When the input comes from outside and can be
  malformed, fuzzing fits too.
- **Model-based test.** Rules apply to sequences of actions, such as a
  lifecycle. Run random sequences and compare each step with a simple
  model of the rules.
- **Differential test.** Two implementations must behave the same, such
  as a fake and the real service. Run the same steps on both and compare.
- **Contract test.** The code depends on an outside API. Beside the test
  above, check that the API itself still behaves as the code and its
  fake expect.
- **Unit test.** Pure logic with a few cases. Often the right choice,
  and the cheapest to run and read.

## Signs the kind is wrong

- The test mocks most of what the code does: an integration test would
  show more.
- It needs a dozen hand-picked examples to feel safe: a property-based
  test may cover them.
- It breaks when the code is refactored but the behaviour is not: it
  tests internals.
