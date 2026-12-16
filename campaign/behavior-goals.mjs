// @ts-check
// The player's task on each board, independent of how it is built.
const numbers = {
  two: 'Send out 2.',
  plusTwo: 'Add two to the number.',
  pred: 'Give the number before n, or zero if n is zero.',
  double: 'Double the number.',
  add: 'Add m and n, with Self working on smaller values of n.',
  iterate: 'Start at x and apply the function n times.',
};
const lists = {
  nums: 'Make the list [0, 1].',
  two_list: 'Make the list [m, n].',
  length: 'Count the values in the list.',
  append: 'Join xs and ys, with the values of xs first.',
  plus: 'Add m and n, with Self working on smaller values of m.',
  map: 'Apply the function to each value, keeping the list in order.',
  reverse: 'Reverse the list.',
};
const vecs = {
  one_item: 'Make a row with just the given value.',
  first_item: 'Pick the first value in the row.',
  copies: 'Make a row with the given number of copies of the value.',
  count: 'Give the row’s length as a `Nat`.',
  join: 'Join xs and ys with xs first, giving back ys unchanged whenever xs is empty, even if the values in ys are not yet known.',
  pair_up: 'Pair the values of xs and ys, position by position.',
  unpair: 'Split the row into two rows: one of first values and one of second values.',
  flatten: 'Join the rows of v into one long row, in order.',
};
const optionMap = 'Change the value inside the option with f. An empty option stays empty.';
const optionBind = 'Give what f returns for the value inside the option, or none if the option is empty.';

const choices = {
  pack: 'The result pairs the number with the flag.',
  copy: 'The result pairs the number with itself.',
  first_number: 'The result is the first number of the pair.',
  swap: 'The result is a pair with the flag first and the number second.',
  negate: 'The result is false for true, and true for false.',
  uncurry: 'The result is what the function gives for the two numbers in the pair, taken one at a time.',
  curry: 'The result is a function that takes two numbers one at a time and runs the given function on them as a pair.',
  pred: 'Give the number one smaller, or 0 if the input is 0.',
  both_true: 'Give true when both inputs are true, and false otherwise.',
  try_pred: 'Give the number one smaller, or no number if the input is 0.',
};

const records = {
  origin: 'The result is the point (0, 0).',
  swap: 'The result is p with its x and y coordinates swapped.',
  step_right: 'The resulting point has its x one bigger.',
  coord_sum: 'The result is the sum of the point’s x and y.',
  add_points: 'The resulting point’s x and y are the sums of the two points’ x and y.',
  advance: 'The resulting counter starts one step after the given counter’s start and has the same step.',
  run_twice: 'The result is the number the counter reaches in two steps from its start.',
  count_up: 'The resulting counter starts at the given number and goes up by one at each step.',
};

/** The entries of a table for the named jobs. @param {Record<string, string>} table @param {string[]} ids */
const only = (table, ...ids) => Object.fromEntries(ids.map((id) => [id, table[id]]));

/** @type {Record<string, Record<string, string>>} */
const goals = {
  Products: {
    pack: 'Pair the color and shape, with the color first.',
    tag_batch: 'Pair the whole design with the print count.',
    paint_pair: 'Paint the pair’s shape in its color.',
    swap: 'Swap the two values so the shape comes first.',
    uncurry: 'Make a function that takes the color and shape as a pair and gives the same image as the original function.',
    curry: 'Make a function that takes the color and shape separately and gives the same image as the original function.',
    batch_shape: 'Pick the shape from the color-and-shape pair.',
    order_part: 'Paint the order’s shape in the order’s color.',
    recolor_order: 'Change the order’s color without changing its shape or count.',
    merge_orders: 'Make an order with the color from `first`, the shape from `second`, and the sum of their counts.',
  },
  Records: records,
  Sums: {
    wrap: 'Put the input color on the right of `Shape ⊕ Color`.',
    fill_part: 'Paint the shape from the sum in the separate input color, or paint the separate input shape in the color from the sum.',
    mirror: 'Put a shape on the right or a color on the left, without changing the value.',
    turn_if: 'Turn the shape a quarter turn when the Bool is true, and leave it unchanged otherwise.',
    ...only(choices, 'both_true'),
    swap_red_blue: 'Swap red and blue, and leave yellow unchanged.',
    nothing: 'Send the shape on the right when the Bool is true, or send unit on the left when it is false.',
    regroup: 'Regroup `Shape ⊕ Color ⊕ Nat` as `(Shape ⊕ Color) ⊕ Nat` without changing the shape, color, or number inside.',
    same_side: 'Give true if both inputs are on the same side of `Shape ⊕ Color`, and false otherwise.',
  },
  InductiveTypes: {
    add_on_top: 'Put the shape in the given color above the given image.',
    swap_stack: 'Swap the top and bottom images of a stack, and leave a single painted shape unchanged.',
    two_inks: 'Make a duo `Design` from the shape and the colors `upper` and `lower`.',
    print_design: 'Paint the shape in `fallback` for a plain `Design`, or in its own color for a solid `Design`. Stack the shape painted in `upper` above the same shape painted in `lower` for a duo.',
    packing_trays: 'Count the images left after splitting the outer stack and any stacks directly inside it. Give 1 for a single painted shape.',
  },
  NaturalNumbersAndRecursion: { ...only(choices, 'pred', 'try_pred'), ...only(numbers, 'two', 'double', 'iterate'),
    add: 'Add `m` and `n`, with Self working on smaller values of `n`.',
    half: 'Divide the input by 2, rounding down to a whole number.',
    try_sub: 'Give m minus n, or no number if the difference would be below 0.' },

  Polymorphism: {
    pair_types: 'Make a pair with a number first and a Bool second.',
    pair_values: 'Pair the color and shape, in that order.',
    switch: 'Pick yes when the Bool is true and no when it is false.',
    independent: 'Choose red if `useRed` is true and blue otherwise. Choose an arrow if `useArrow` is true and a square otherwise. Pair the color with the shape.',
    whole_pair: 'Pick the first pair when the Bool is true and the second pair when it is false.',
    batch: 'Make a `Batch` with as many copies of the shape as the number input specifies.',
    batch_switch: 'Make a `Box` labeled 3 with three arrows when the `Bool` is true, or one labeled 5 with five squares when it is false.',
  },
  Functions: {
    pick_shape: 'Send the shape out unchanged.',
    turn_shape: 'Give the shape one quarter turn clockwise.',
    turn_twice: 'Give the shape two quarter turns clockwise.',
    first_floor: 'Paint the turned shape in the given color.',
    blue_arrow: 'Make a blue arrow pointing up.',
    plus_five: 'Add five to the number.',
    shape_and_turn: 'Show the original shape above the turned shape, both in the given color.',
    zone_part: 'Stack three shapes in the given color, from top to bottom: `s`, a turned copy of `s`, then `t`.',
    zone_make: 'Stack `s` above a copy of `t` rotated 180°, both in the given color.',
    zone_pipe: 'Stack three shapes in the given color, from top to bottom: `s`, a turned copy of `s`, then `t`.',
    zone_twice: 'Stack four shapes in the given color, from top to bottom: `s`, a turned copy of `s`, `t`, then a turned copy of `t`.',
    send_zone: 'Send out a blueprint that stacks any shape above a turned copy of that shape, both in the given color.',
    apply: 'Give the image that the function makes from the shape.',
    twice: 'Apply the function twice, starting with the given shape.',
    paint_any: 'Make a function that takes a color and a shape and paints the shape in that color above the same shape in yellow.',
    paint_blueprint: 'Make a function that takes a color, then a shape, and paints the shape in that color.',
    pick_color: 'Make a function that needs only a shape and gives the same image as the original function with the given color.',
  },
  InductionOnNumbers: {
    ...numbers,
    pred_or: 'Give the number before n, or m if n is zero.',
    replace_zero: 'Give n unchanged unless it is zero, in which case give m.',
    rebuild: 'Send n out unchanged.',
  },
  ListsAndTrees: {
    ...lists,
    single: 'Make a tree with one branch holding the given value.',
    mirror: 'Swap left and right at every branch, not just at the top.',
    first_or: 'Give the first number in the list, or the separate number input if the list is empty.',
    flatten: 'List the values of the tree on the left, then the branch’s own value, then the values of the tree on the right.',
    zip: 'Pair the values of the two lists in order until either list runs out.',
  },
  Data: {
    negate: 'The result is the opposite Boolean value.',
    both: 'The result is true exactly when both inputs are true.',
    swap: 'The result is the pair with its two values swapped.',
    curry: 'The result is what f gives for the pair (a, b).',
    uncurry: 'The result is what f gives for the two values in the pair, taken as separate inputs.',
    mirror: 'The result keeps the value and switches its tag from left to right or right to left.',
    sum_cases: 'The result is what the matching function gives for the value on the left or right.',
    with_default: 'The result is the value inside the option, or d if the option is empty.',
    option_map: optionMap,
    distribute: 'The result pairs the first value with the tagged value, with the same tag on the whole pair.',
  },
  InductionOnListsAndTrees: {
    next: 'The light advances from red to green, green to amber, and amber to red.',
    single: 'Make a tree with one branch holding the given value.',
    mirror: 'Swap the two subtrees at every branch.',
    total: 'Add up all the numbers in the tree.',
    tree_map: 'Apply f to each value without changing the shape of the tree.',
    double: numbers.double,
  },

  TypeOperators: {
    shape_reply: 'Give the shape as an option, or none if there is no shape.',
    with_default: 'Give the number inside the option, or the separate number input if the option is empty.',
    split_sides: 'Make a pair of options with the number on the left or the `Bool` on the right and `none` on the other side.',
    MaybePair: 'Make the type of an optional pair with a number first and a `Bool` second.',
    MaybeTwo: 'Make a function that takes a type and gives the type of an optional pair whose two values have that type.',
    ReportTypes: 'Make a pair type with an optional pair of numbers first and an optional pair of Bools second.',
    TwoDeep: 'Make a type operator that applies F twice to the given type.',
  },
  IndexedData: vecs,
  FunctorsAndMonads: {
    option_map: 'Apply the function to the value inside the option, leaving an empty option empty.',
    and_then: 'Give the option the function returns for the value inside, or none if the input is empty.',
    three_steps: 'Give the option after three uses of the function, or none if any use fails.',
    pair_maybe: 'Pair the numbers from a and b, in that order. Give none if either is missing.',
    for_each: 'Join the lists the function gives for each input value, in order.',
    all_pairs: 'Make all pairs in order: for each value in the first list, pair it with the values in the second list from first to last.',
    tick: 'Make a `State` with the input number as its result and that number plus one as its updated number.',
    two_readings: 'Pair the results from two uses of the same `State`, in order, with the first use’s updated number as the second use’s input.',
    pass_count: 'Make a `State` that uses the starting `State`’s result to choose the next `State` and starts it at the updated number.',
    count_twice: 'Make a `State` whose result pairs the starting number with the number one higher. Give the starting number plus two as the updated number.',
    all_or_nothing: 'Give the changed values in order, or none if the function fails on any value.',
    number_all: 'Make a `State` whose result pairs each list value with a successive number, starting at the input number. Give the next unused number as the updated number.',
  },
  ContainerZones: {
    crate_map: 'The result holds what the function gives for the value in the crate.',
    option_map: optionMap,
    option_bind: optionBind,
    list_map: lists.map,
    map_crate: 'The result holds the changed value from the crate.',
    map_into_bind: 'The result uses bind to change the value in the option and is empty if the option is empty.',
    map_list: 'The result holds the changed list values in their original order.',
  },
};

/** @type {Record<string, Record<string, string>>} */
const readings = {
  PropositionalLogic: {
    use_rule: 'the lamp is lit',
    use_true: 'the lamp is lit',
    both: 'the arrow is red and the lamp is lit',
    end_signals: 'the arrow is red and the gate is open',
    both_panels: 'the first panel has a red arrow or a lit lamp, and the second has a lit lamp or an open gate',
    cases: 'the gate is open',
    signal_rule: 'if the arrow is red, then the lamp is lit and the gate is open',
    compose: 'if the arrow is red, then the gate is open',
    from_curried: 'if the arrow is red and the lamp is lit, then the gate is open',
    modus_tollens: 'the arrow is not red',
    double_negation: 'not not p',
    not_or_to_and_not: 'neither p nor q',
    or_not_to_not_and: 'not both p and q',
    and_or: 'either both p and q, or both p and r',
    sensor_rule: 'the arrow is red if and only if the lamp is lit',
    not_iff: 'the arrow is not red if and only if the lamp is off',
  },
  PredicateLogic: {
    pick_claim: 'arrow 3 is red',
    generalize: 'every arrow is red or blue',
    forall_trans: 'every part can ship',
    some_number: 'at least one arrow is red',
    witness: 'at least one shape is painted and dry',
    match_exists_build: 'the factory used red paint',
    match_exists: 'at least one shape is painted',
    not_exists: 'no part passed inspection',
    forall_not: 'every part failed inspection',
    moved_witness: 'at least one arrow is red',
  },
  ClassicalLogic: {
    excluded_middle: 'the part passes inspection',
    by_contrapositive: 'the arrow is red',
    de_morgan: 'not p or not q',
    forall_em: 'either every tray is clear or not every tray is clear',
    no_counterexample: 'every part passes inspection',
    exists_counterexample: 'at least one part fails inspection',
  },
  Equality: {
    substitute: 'Fits holds for b',
    flip_rule: 'a equals what f gives for a',
    congruence: 'boxes gives equal results for a and b',
    congr_chain: 'g gives c for a',
    both_arguments: 'f gives the same result for a and c as for b and d',
    through_witness: 'f gives b for a',
  },
  ComputationAndCases: {
    first_true: 'with true as its first input, “both true” gives back b',
    both_same: 'with b at both inputs, “both true” gives back b',
    either_order: '“both true” gives the same result with its inputs swapped',
    use_the_result: 'a is true',
  },
  InductionOnNumbers: {
    add_succ: 'increasing the second number by one increases the sum by one',
    succ_congr: 'the number after a equals the number after b',
    succ_add: 'increasing the first number by one increases the sum by one',
    add_assoc: 'adding a and b first gives the same sum as adding b and c first',
    add_comm: 'swapping the two numbers leaves their sum unchanged',
    add_right_comm: 'swapping the last two numbers leaves the sum unchanged',
    double_is_sum: 'doubling n gives the same result as adding n to itself',
  },
  InductionOnListsAndTrees: {
    length_append: 'the length of the joined list is the sum of the two lengths',
    append_nil: 'joining an empty list onto xs leaves xs unchanged',
    reverse_append_singleton: 'reversing xs with x at the end gives the reversed xs with x at the front',
    reverse_reverse: 'reversing a list twice gives back the original list',
    mirror_mirror: 'swapping left and right at every branch twice gives back the original tree',
    length_reverse: 'reversing a list leaves its length unchanged',
  },
  InductivePredicates: {
    even_double: 'twice n is even',
    even_half: 'there is a number k whose double is n',
    even_or_next: 'n is even or the number after n is even',
    even_iff_double: 'n is even if and only if it is twice some number',
  },
  IndexedData: {
    count_is_index: 'the result of `count` equals the length in the row’s type',
  },
};

/** @param {string} chapter @param {string} job */
export const proofReading = (chapter, job) => Object.hasOwn(readings[chapter] ?? {}, job) ? readings[chapter][job] : '';

// The proposition follows this phrase in the goal line for a theorem.
export const proofGoal = 'Prove';

/** @param {string} chapter @param {string} job */
export const behaviorGoal = (chapter, job) => Object.hasOwn(goals[chapter] ?? {}, job) ? goals[chapter][job] : '';
