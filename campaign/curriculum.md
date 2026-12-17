# Curriculum plan

What each topic introduces, in play order, and the gaps a topic's rewrite fills. The rules are in [README.md](README.md#principles-for-levels-and-scenes): a level or scene uses only what the player has met, places at most one new block, and makes one point that follows from the one before.

## The model

[`curriculum.mjs`](curriculum.mjs) reads the campaign and lists, for each level and scene in play order, what is new to the player there. A topic starts from what its needs-closure taught. Run `node campaign/curriculum.mjs` for the current table.

- **Places**: a block the player places in the reference solution, counted as in the placement test in `campaign.cases.mjs`, except that a Match counts once per type it opens (`match:Prod`). A star level adds nothing.
- **Shows**: a type that a board's statement shows for the first time, by name or notation (`×`, `⊕`, `∧`, `∀`, …).
- **Says**: a game word from `gameTerms`, such as zone, blueprint, Match, case, field or proof.
- **Controls**: a control first used, from `control-features.mjs`.

The checks:

- `campaign.cases.mjs` checks that a level places at most one new block and that the "new" marks sit on first placements.
- `curriculum.cases.mjs` checks that text has no workshop-story words (`storyWords`), uses a game word only in a topic that teaches it or builds on one that does, and that the first board showing a type names it in its text. Text still waiting for its topic's rewrite is listed as pending there; a rewrite removes its entries.

What no check can judge — whether a caption explains what it names, whether a beat follows from the one before, whether a level makes its new thing the player's move — is listed below as gaps for each topic's rewrite. The gaps come from a read of every topic on 2026-12-16; confirm each against the current text before acting on it.

## Topics

Each topic lists the steps that introduce something, then its gaps. Steps not listed add no new block, type, word or control: they combine what the topic has introduced, so each must ask for something the earlier levels did not.

### Functions

- scene opening: shows `Shape`, `Color`, `Image`
- pick_shape: controls pipe, hint, view, undo
- turn_shape: controls parts
- turn_twice: places `Shape.turn`; controls blocks
- first_floor: places `Image.paint`
- blue_arrow: places `Color.blue`
- scene zones: says zone
- zone_part: controls size-part, rename-input
- zone_make: places `lambda`
- scene blueprint: says blueprint
- zone_pipe: controls build, step-count, blueprint
- zone_twice: places `build`
- twice: says Apply
- paint_any: controls add-input
- plus_five: shows `Nat`

Gaps:

- `plus_five` shows `Nat` and the `+` block but supplies the number: start it as `n + _` so the player places the number here, and `InductiveTypes/packing_trays` no longer places two new blocks.
- Scene `opening` makes several points (a level's task, ports and types, a block's one step, a block with two inputs): keep ports and values, and move the block steps to `turn_shape`'s intro or a second scene.
- Scene `makers` adds the `Color → Shape → Image` notation to its point about inputs one at a time: move the notation to `pick_color`.

### Products

- scene pairs: shows `Prod`; says pair
- tag_batch: places `Prod.mk`
- scene open_pair: says case
- swap: places `match:Prod`
- scene opening: shows `Order`; says field, structure
- order_part: places `Order.shape`
- recolor_order: places `Order.count`
- merge_orders: places `Nat.add`

Gaps:

- New scene before `tag_batch`: a pair inside a pair. Show three values (a color, a shape, a count) with a pair that has only two ports, then a pair whose first part is a pair. This is the first board with nested `×`.
- Scene `opening` (Named fields) compares a nested pair with a structure the player has never met. Rebuild it from what the player knows: the nested pair from `tag_batch`, opened by two Matches, then a structure that names each part, built by its block, then a field block that reads one part.
- The structure `Order` and its levels (`order_part`, `recolor_order`, `merge_orders`) carry the workshop story (customer, print run, order). Give the structure a name that says what it holds, never “Copies”, and have the text use the name the board then shows, update its labels in `core/notation.ts`, and retitle and reword the three levels in game terms. Their entries in the pending list of `curriculum.cases.mjs` go with that rewrite.
- `merge_orders` places `+` for the first time in the campaign's needs order; check that the text says what `+` does.

### Sums

- scene sums: shows `Sum`
- wrap: places `Sum.inr`
- scene open_sum: says case
- mirror: places `Sum.inl`
- scene choices: shows `Bool`
- turn_if: places `match:Bool`
- both_true: places `Bool.false`
- swap_red_blue: places `Color.red`
- scene unit: shows `Unit`
- nothing: places `Unit.unit`
- regroup: places `match:Sum`
- same_side: places `Bool.true`

Gaps:

- New scene before `regroup`: how `⊕` groups. `Shape ⊕ Color ⊕ Nat` means `Shape ⊕ (Color ⊕ Nat)`, so a Match on it has two cases and the right one holds another sum. `regroup` then turns it into `(Shape ⊕ Color) ⊕ Nat`, and its text describes only what the board shows.
- `mirror` marks Match new although `fill_part` already used it: pre-place `left` and `right` and let the player place the Match, or move the mark to the level where the player first places it.
- Scene `unit` starts without a link to the scene before: its first caption says why a sum needs a side that carries nothing (a value with no shape) before it shows `Unit`.

### Inductive types

- scene two_rules: says constructor
- swap_stack: places `Image.stack`
- two_inks: places `Design.duo`; shows `Design`
- print_design: places `match:Design`
- packing_trays: places `match:Image`, `number`

Gaps:

- `packing_trays` places a Match on `Image` and a number for the first time; the Functions fix to `plus_five` makes the number familiar.
- `swap_stack`'s outro says "recursive", taught in NaturalNumbersAndRecursion: say that `stack` takes values of the type it makes.

### Natural numbers and recursion

- two: places `Nat.succ`
- try_pred: places `match:Nat`
- double: places `self`
- half: places `Nat.zero`
- try_sub: places `try_pred`

Gaps:

- `try_sub` refers to the block from "Maybe one back" by a label; check that the text uses the label the Blocks panel shows.

### Polymorphism

- pair_types: places `Bool`; controls layers
- scene one_function: shows `Type`
- switch: says type input
- independent: places `switch`
- whole_pair: places `Prod`
- scene a_number_above: shows `Batch`
- scene box_label: shows `Box`
- batch_switch: places `Nat`

Gaps:

- Scene `layers` adds a second point (the board infers types and β marks a type still to pipe): move it into `pair_types`.
- `batch_switch` says the arrow reaches layer 2, which nothing shows: add a beat on layer 2 to `box_label` or drop the clause.
- Scene `a_number_above` is the first board with `Batch`: its text says what `Batch 3` is (three shapes) before using it.

### Type operators

- scene maybe: shows `Option`
- shape_reply: places `Option.some`
- split_sides: places `Option.none`

Gaps:

- The topic sets `"layers": false` but puts type blocks and `Type` ports on the board (`MaybePair`, `MaybeTwo`, `ReportTypes`, `TwoDeep`, scene `type_blocks`). Settle which is right before rewriting the text.
- Scene `type_blocks` makes two points (two ways to carry an optional pair; type blocks and `Type` ports): split it, or move the second to `MaybePair`.

### Lists and trees

- scene opening: shows `List`
- two_list: places `List.cons`
- map: places `List.nil`
- reverse: places `append`
- scene trees: shows `Tree`
- single: places `Tree.leaf`
- zip: places `match:List`

Gaps:

- No gap found. `zip` is the first Match on two lists; keep its intro on that point.

### Functors and monads

- three_steps: places `bind`
- pair_maybe: places `map`
- scene state: shows `State`
- two_readings: places `State.run`
- count_twice: places `State.mk`

Gaps:

- Scene `state` shows `State.run` before its text names the run block: name it in the first beat.
- Scene `closing` recaps three monads and the empty list: keep one point (`bind` chains, `pure` returns) and shorten the rest.

### Propositional logic

- scene claims: shows `Prop`; says proposition, proof
- scene always: shows `True`
- use_true: places `True.intro`
- scene and: shows `And`
- both: places `And.intro`
- end_signals: places `And.right`
- scene or: shows `Or`
- both_panels: places `Or.inl`
- scene not: shows `False`, `Not`
- explosion: places `match:no cases`
- not_or_to_and_not: places `Or.inr`
- or_not_to_not_and: places `And.left`
- and_or: places `match:And`, `match:Or`
- scene both_ways: shows `Iff`
- not_iff: places `Iff.mp`

Gaps:

- `and_or` is the first level whose Match opens `∧` and `∨`; until then only scenes opened them. Its intro says how each case opens.
- Scene `claims` makes two points (a proposition is the type of its proofs; `→` is a function): name `Prop` in its first beats and keep `→` as the second scene's point or a separate scene.
- Scene `two_reasons` shows `let`, which the player has never met: show two Apply blocks chained instead, and split its Match-on-`∧` point into its own scene before `from_curried`.
- Scene `or` adds reading `(A ∨ B) ∧ (C ∨ D)` in groups: move that to `both_panels`.

### Predicate logic

- scene claim_from_number: shows `Forall`
- pick_claim: places `number`
- scene some_value: shows `Exists`
- match_exists: places `match:Exists`, `Exists.intro`

Gaps:

- `match_exists` places a Match on `∃` and the witness block together. `witness` supplies the witness block: let the player place it there, so `match_exists` adds only the Match.
- Scene `claim_from_number` makes four points: keep the predicate and `∀` as a Π zone with its blueprint; move using a `∀` at 2 into `pick_claim` and cut "one 2 is not all".
- Scenes `every_part` and `values` each add a second point (any type α; one proof feeding many Apply blocks): cut those to one sentence or move them to the level text.
- Scene `some_value` names one block two ways (the Exists block, the witness block): use one name.

### Classical logic

- not_not_elim: places `Classical.em`
- forall_em: places `Not`
- exists_counterexample: places `no_counterexample`

Gaps:

- Scene `statements` adds the `Not` block to its point about `∀` propositions: cut the `fault` beat, since `forall_em` marks the block.

### Equality

- scene same: shows `Eq`
- symmetric: places `match:Eq`, `Eq.refl`
- flip_rule: places `Eq.symm`
- chain_two: places `Eq.trans`
- congr_chain: places `congrArg`

Gaps:

- `symmetric` places a Match on `=` and `refl` together. `reflexive` supplies `refl`: let the player place it there, so `symmetric` adds only the Match.
- Scene `same` makes two points (an equality is evidence; `Eq` takes two values while `refl` takes one): fold the second into the `refl` beat.
- `congruence` introduces `congrArg` in text only: say what it does for the two sides.

### Computation and cases



Gaps:

- No gap found.

### Induction on numbers

- succ_add: places `succ_congr`
- mul_one: places `zero_add`
- add_comm: places `succ_add`
- add_right_comm: places `add_comm`

Gaps:

- `zero_add` refers to "the waiting block", which nothing defines: name the block.
- `mul_one` explains `*` in text only: say what the `*` block does where the board first shows it.

### Induction on lists and trees

- reverse_reverse: places `reverse`
- length_reverse: places `length_append`

Gaps:

- `length_append` says the lengths are in "reverse order" before the `reverse` block appears: say "the opposite order".

### Inductive predicates

- scene even: shows `Even`
- even_four: places `Even.step`
- even_add: places `match:Even`
- even_iff_double: places `even_double`

Gaps:

- Scene `count_pairs` adds the witness block's count to its point about steps: move the count into `even_half`.
- `even_half` refers to a second Match where the statement has one: point at the Match on the proof.

### Indexed data

- scene vec: shows `Vec`
- one_item: places `Vec.nil`
- count: places `match:Vec`
- unpair: places `Vec.cons`
- flatten: places `Nat.mul`

Gaps:

- Scene `vec` starts with an empty-list case before its point about a row's length in its type: drop that beat or move it to `first_item`.
- `flatten` first places `*` and does not name it in its text: say what the product of the two lengths is.
