namespace Floors

theorem use_rule (Red : Prop) (Turned : Prop) (arrow : Red) (lamp : Red → Turned) : Turned :=
  lamp arrow

theorem use_true (Turned : Prop) (test : True → Turned) : Turned :=
  test True.intro

theorem both (Red : Prop) (Turned : Prop) (arrow : Red) (lamp : Turned) : Red ∧ Turned :=
  And.intro arrow lamp

theorem end_signals (Red : Prop) (Turned : Prop) (Stacked : Prop) (front : Red ∧ Turned) (back : Turned ∧ Stacked) : Red ∧ Stacked :=
  And.intro (And.left front) (And.right back)

theorem both_panels (Red : Prop) (Turned : Prop) (Stacked : Prop) (lamp : Turned) : (Red ∨ Turned) ∧ (Turned ∨ Stacked) :=
  And.intro (Or.inr (a := Red) lamp) (Or.inl (b := Stacked) lamp)

theorem cases (Red : Prop) (Turned : Prop) (Stacked : Prop) (signal : Red ∨ Turned) (sensor : Red → Stacked) (lamp : Turned → Stacked) : Stacked :=
  match signal with
  | Or.inl a => sensor a
  | Or.inr b => lamp b

theorem signal_rule (Red : Prop) (Turned : Prop) (Stacked : Prop) (lamp : Turned) (gate : Red → Stacked) : Red → Turned ∧ Stacked :=
  fun (arrow : Red) => And.intro lamp (gate arrow)

theorem compose (Red : Prop) (Turned : Prop) (Stacked : Prop) (sensor : Red → Turned) (gate : Turned → Stacked) : Red → Stacked :=
  fun (a : Red) => gate (sensor a)

theorem from_curried (Red : Prop) (Turned : Prop) (Stacked : Prop) (gate : Red → Turned → Stacked) : Red ∧ Turned → Stacked :=
  fun (x : Red ∧ Turned) => match x with
  | And.intro a b => gate a b

theorem not_elim (Turned : Prop) (on : Turned) (off : ¬Turned) : False :=
  off on

theorem modus_tollens (Red : Prop) (Turned : Prop) (sensor : Red → Turned) (off : ¬Turned) : ¬Red :=
  fun (a : Red) => off (sensor a)

theorem double_negation (p : Prop) (hp : p) : ¬¬p :=
  fun (hnp : ¬p) => hnp hp

theorem explosion (p : Prop) (h : False) : p :=
  nomatch h

theorem contradiction (p : Prop) (q : Prop) (hp : p) (hnp : ¬p) : q :=
  nomatch hnp hp

theorem not_or_to_and_not (p : Prop) (q : Prop) (h : ¬(p ∨ q)) : ¬p ∧ ¬q :=
  And.intro (fun (hp : p) => h (Or.inl (b := q) hp)) (fun (hq : q) => h (Or.inr (a := p) hq))

theorem or_not_to_not_and (p : Prop) (q : Prop) (h : ¬p ∨ ¬q) : ¬(p ∧ q) :=
  fun (hpq : p ∧ q) => match h with
  | Or.inl hnp => hnp (And.left hpq)
  | Or.inr hnq => hnq (And.right hpq)

theorem and_or (p : Prop) (q : Prop) (r : Prop) (h : p ∧ (q ∨ r)) : p ∧ q ∨ p ∧ r :=
  match h with
  | And.intro hp hqr => match hqr with
    | Or.inl hq => Or.inl (And.intro hp hq)
    | Or.inr hr => Or.inr (And.intro hp hr)

theorem sensor_rule (Red : Prop) (Turned : Prop) (sensor : Red → Turned) (onlyRed : Turned → Red) : Red ↔ Turned :=
  Iff.intro sensor onlyRed

theorem read_back (Red : Prop) (Turned : Prop) (Stacked : Prop) (sensor : Red ↔ Turned) (lit : Turned) (gate : Red → Stacked) : Stacked :=
  gate (Iff.mpr sensor lit)

theorem not_iff (Red : Prop) (Turned : Prop) (sensor : Red ↔ Turned) : ¬Red ↔ ¬Turned :=
  Iff.intro (fun (other : ¬Red) => fun (lit : Turned) => other (Iff.mpr sensor lit)) (fun (off : ¬Turned) => fun (red : Red) => off (Iff.mp sensor red))

end Floors
