# Code health: mistakes typical of AI-assisted code, and how this project removes them

Phase 4 of the [proposal](PROPOSAL.md). Much of this code was written quickly with AI assistance. This page
collects what research says goes wrong in such code, turns it into a checklist for this codebase, and
says how each item is caught automatically so it doesn't come back. The cleanup itself follows the
method at the end.

## What the research says

- **Duplication up, refactoring down.** GitClear's analyses of hundreds of millions of changed lines
  report copy-pasted and duplicated blocks rising sharply since AI assistants spread, while "moved" code,
  the signature of refactoring, fell from about a fifth of changed lines to a few percent, and more new
  code was reverted or rewritten within two weeks.[^gitclear] GitClear sells code analytics, so the exact
  numbers are best read as a direction, but the direction matches every other source below.
- **The same kinds of bugs, again and again.** Studies that classified hundreds to thousands of bugs in
  model-written code find the same families: misread requirements, missing corner cases, "silly"
  mistakes such as wrong conditions or off-by-one errors, calls to functions or attributes that don't
  exist, and code left incomplete.[^tambon][^whatswrong] A 2025 review of 72 studies consolidates these
  into one taxonomy.[^survey]
- **Silent failures are the most serious.** Columbia's DAPLab built more than fifteen applications with
  five coding agents and grouped hundreds of failures into nine patterns. Error handling and business
  logic were the most serious and most common, because the application keeps running while doing the
  wrong thing; agents also repeat code instead of reusing it, lose track of the codebase when
  refactoring, and treat stated requirements as preferences rather than rules.[^daplab] Their follow-up
  finds models adding silent failures across iterations.[^daplab-silent]
- **Security weaknesses in almost half the samples.** Veracode tested 80 tasks across more than 100
  models: 45% of the generated code introduced a known weakness, cross-site scripting was missed in most
  relevant cases, and larger, newer models were not more secure.[^veracode] An academic analysis finds
  security getting worse over repeated rounds of AI edits, not better.[^iterative]
- **Comments and tests that agree with the code instead of the truth.** Practitioners report comments
  that no longer match the code, and generated tests that check what the code does rather than what it
  should do.[^practice]

The maintenance practice that answers this is old and well tested: pin behaviour down with
characterization tests before changing code,[^feathers] change it in small behaviour-preserving
refactoring steps, separate from changes in behaviour,[^fowler] and enforce rules with tools rather than
instructions.

## The checklist

Each item: how to recognise it here, why it hurts, the fix, and the automatic check.

### 1. Errors hidden instead of handled

- **Looks like:** `except Exception:` that prints and carries on; `except: pass`; `.catch(() => {})`;
  `x or default` where `x` being empty is a bug; returning `None` or `[]` on failure without saying so;
  `getattr(self, "_flag", False)` for the object's own state.
- **Why it hurts:** the app keeps running with wrong data: the most serious failure mode in the research.
  In a notes app it means lost or silently changed notes.
- **Fix:** catch only the errors a block can actually handle, and handle them (retry, tell the user,
  refuse the input); let everything else reach a boundary that reports it. Each module raises one kind of
  error for bad input (the Apple Notes decoder now raises only `ValueError`). Initialise state in
  `__init__`.
- **Check:** Ruff `BLE001` (blind except), `S110` (try-except-pass), `E722`; ESLint `no-empty`; the code health
  report counts broad handlers and empty catches, and the count may only go down. A deliberate boundary
  handler carries a comment saying why.

### 2. The same thing done twice

- **Looks like:** several HTML escapers, file-name sanitisers or date formatters; menus and dialogs built
  from long template strings in different styles; near-identical handlers.
- **Why it hurts:** a fix lands in one copy and not the others; the research's clearest trend.
- **Fix:** one implementation, used everywhere; delete the others.
- **Check:** the code health report lists duplicated blocks; review asks "does this exist already?".

### 3. Code that grew instead of being refactored

- **Looks like:** `app.js` (over 1,800 lines) and `editor.js` (over 2,300) doing many unrelated jobs;
  functions hundreds of lines long; deep nesting.
- **Why it hurts:** no one, person or agent, can hold the whole of it in mind, so changes duplicate or
  contradict what is already there.
- **Fix:** split by responsibility (a module per job, as `api/` already is); extract functions with a name
  that says what they do.
- **Check:** the code health report measures file and function length and complexity, with a budget that may only
  shrink; Ruff `C901` and ESLint `complexity` once the budget allows.

### 4. Leftovers: dead code, compatibility shims, history in comments

- **Looks like:** functions nothing calls; aliases "kept for compatibility" after the compatibility
  stopped mattering; comments such as "used to", "for now", "prototype", dated fixes.
- **Why it hurts:** every reader pays for code that does nothing, and wrong comments mislead.
- **Fix:** delete; write comments that say why the code is as it is now.
- **Check:** the code health report finds `N.*` functions and Python functions that nothing references, and
  history words in comments; `tools/check_text.py` can grow the list.

### 5. Unchecked input at the boundaries

- **Looks like:** bridge methods trusting the types the page sends; plugin calls trusting their
  arguments; HTML built from strings without escaping (`innerHTML` with `${...}`).
- **Why it hurts:** the security research's headline: injection and cross-site scripting are what
  generated code misses most.
- **Fix:** validate at the boundary (types, sizes, allowed values) and turn data into well-typed values
  once; build HTML only through the escaping helper or DOM methods.
- **Check:** CodeQL; the code health report lists `innerHTML` assignments whose template interpolates something
  not wrapped in the escaping helper; property tests for every parser (Hypothesis already found three bugs).

### 6. Timing by guesswork

- **Looks like:** `setTimeout(..., 300)` to wait for something to be ready; polling; magic delays.
- **Why it hurts:** works on a fast machine, fails on a slow one (CI found one already).
- **Fix:** wait for the event or promise that means "ready".
- **Check:** the code health report counts `setTimeout` with a delay; each remaining one has a comment saying
  what it waits for and why there is no event.

### 7. Tests that can't fail

- **Looks like:** tests that repeat the implementation, assert nothing important, or wait with fixed
  delays.
- **Why it hurts:** a green suite that doesn't protect anything.
- **Fix:** test behaviour from the outside (page tests, property tests); break the code on purpose and
  check a test fails.
- **Check:** mutation testing on the core modules (planned: `mutmut` in the development tools).

### 8. Rules treated as suggestions

- **Looks like:** em dashes, AI attribution, broad excepts creeping back after being removed.
- **Why it hurts:** the research's "requirements as preferences": instructions alone don't hold.
- **Fix and check:** every rule that a tool can check is a step in `tools/check`; the others are review
  questions in `AGENTS.md` and the pull request template.

## The method

1. **Measure.** `tools/code_health.py` counts each item above; its numbers at the start are the baseline
   in `tools/dev/code-health-baseline.json`.
2. **Ratchet.** `tools/check` fails when a count rises above the baseline, so nothing new is added while
   the old is removed. Lower the baseline whenever a count goes down.
3. **Pin behaviour first.** Before changing an area, make sure tests cover what it does now
   (characterization tests): unit tests, page tests, the 0.1 upgrade fixture.
4. **One area, one kind of change at a time.** A refactoring commit changes no behaviour; a behaviour
   change is its own commit with its own test.
5. **Review against the checklist**, whoever or whatever wrote the change.

[^gitclear]: GitClear's reports, as summarised by [The New Stack](https://thenewstack.io/ai-coding-duplication-rose/) and [Arc](https://arc.dev/developer-blog/impact-of-ai-on-code/).
[^tambon]: Tambon et al., [Bugs in Large Language Models Generated Code: An Empirical Study](https://arxiv.org/abs/2403.08937).
[^whatswrong]: [What's Wrong with Your Code Generated by Large Language Models? An Extensive Study](https://arxiv.org/pdf/2407.06153).
[^survey]: [A Survey of Bugs in AI-Generated Code](https://arxiv.org/html/2512.05239v1).
[^daplab]: Columbia DAPLab, [9 critical failure patterns of coding agents](https://daplab.cs.columbia.edu/general/2026/01/08/9-critical-failure-patterns-of-coding-agents.html) and [Why vibe coding fails](https://daplab.cs.columbia.edu/general/2026/01/07/why-vibe-coding-fails-and-how-to-fix-it.html).
[^daplab-silent]: [Coding agents keep shipping silent failures](https://towardsdatascience.com/coding-agents-keep-shipping-silent-failures-here-is-how-to-catch-them/).
[^veracode]: Veracode, [2025 GenAI Code Security Report](https://www.veracode.com/blog/genai-code-security-report/); a vendor study of code snippets, not whole projects.
[^iterative]: [Security Degradation in Iterative AI Code Generation](https://arxiv.org/pdf/2506.11022).
[^practice]: For example [The vibe coding debt trap](https://dev.to/tamizuddin/the-vibe-coding-debt-trap-why-ai-generated-code-breaks-in-month-3-21p7); practitioner reports, anecdotal.
[^feathers]: Michael Feathers, Working Effectively with Legacy Code; see [Characterization test](https://wikipedia.com/wiki/Characterization_test).
[^fowler]: Martin Fowler, Refactoring.
