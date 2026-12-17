namespace Floors

inductive Shape : Type where
  | triangle : Shape
  | square : Shape
  | arrow : Shape
  | turn (s : Shape) : Shape

inductive Color : Type where
  | red : Color
  | blue : Color
  | yellow : Color

inductive Image : Type where
  | paint (c : Color) (s : Shape) : Image
  | stack (top : Image) (bottom : Image) : Image

structure Row : Type where
  color : Color
  shape : Shape
  count : Nat

def pack (c : Color) (s : Shape) : Color × Shape :=
  Prod.mk c s

def tag_batch (art : Color × Shape) (n : Nat) : (Color × Shape) × Nat :=
  Prod.mk art n

def paint_pair (x : Color × Shape) : Image :=
  match x with
  | Prod.mk c s => Image.paint c s

def swap (x : Color × Shape) : Shape × Color :=
  match x with
  | Prod.mk c s => Prod.mk s c

def uncurry (f : Color → Shape → Image) : Color × Shape → Image :=
  fun (p : Color × Shape) => match p with
  | Prod.mk c s => f c s

def curry (f : Color × Shape → Image) : Color → Shape → Image :=
  fun (c : Color) => fun (s : Shape) => f (Prod.mk c s)

def batch_shape (x : (Color × Shape) × Nat) : Shape :=
  match x with
  | Prod.mk p _ => match p with
    | Prod.mk _ s => s

def paint_row (o : Row) : Image :=
  Image.paint o.color o.shape

def recolor_row (o : Row) (c : Color) : Row :=
  Row.mk c o.shape o.count

def join_rows (first : Row) (second : Row) : Row :=
  Row.mk first.color second.shape (first.count + second.count)

end Floors
