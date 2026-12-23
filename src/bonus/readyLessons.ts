import type { BlindCheckSkill } from "./blindCheck";
import type { ClassroomScript } from "./classroomLesson";

/**
 * Classroom lessons made ahead and approved by the owner (rectangle area, 2026-12-23): the first lesson on the skill for a
 * child whose first check was very low, with no paid call. Only the first: if it does not teach her, the tutor writes the
 * next one from what she missed. Checked by classroomScriptProblems like any script, here and again before she gets it.
 */
const say = (line: string, mood = "warm") => ["say", line, mood];

const rectangleArea: unknown[] = [
  say("Look at this floor. We want to cover it with square tiles."),
  ["showGrid", 3, 5],
  say("It has 3 rows. There are 5 squares in each row."),
  ["fillGrid"],
  say("Area just means: how many squares cover it.", "curious"),
  ["askNumber", "Count them. How many squares cover this floor?", 15, {
    right: [say("Yes! You just found the area.", "happy")],
    wrong: [say("Go one row at a time. 5, then 10, then 15.", "gentle")],
  }],
  say("Counting one by one is slow. Every row is the same, so we can count by rows.", "excited"),
  ["showGrid", 4, 7],
  say("Now 4 rows, with 7 squares in each row.", "thinking"),
  ["askNumber", "How many squares are in just the first 2 rows?", 14, {
    right: [say("Yes. 7 and 7.", "happy")],
    wrong: [say("One row is 7. Two rows are 7 and 7 more. That makes 14.", "gentle")],
  }],
  ["fillGrid"],
  ["askNumber", "How many squares are in all the rows?", 28, {
    right: [say("Yes! 4 rows of 7. That is 4 times 7.", "proud")],
    wrong: [say("Add 7 for each row. 7, 14, 21, 28. That is 4 times 7.", "gentle")],
  }],
  say("So we multiply because every row has the same number of squares.", "excited"),
  ["ask", "What does area tell you?", ["squares that cover it", "how long the edge is"], "squares that cover it", {
    right: [say("That's it.", "happy")],
    wrong: [say("The edge goes around the outside. Area is the squares inside.", "gentle")],
  }],
  ["showGrid", 3, 8],
  say("Here are 3 rows of 8. Watch. I will turn it.", "curious"),
  ["showGrid", 8, 3],
  ["ask", "Did the number of squares change?", ["more squares", "the same", "fewer squares"], "the same", {
    right: [say("Right. Turning it does not add or take away any squares.", "happy")],
    wrong: [say("No squares came or went. I only turned it.", "gentle")],
  }],
  ["clearBoard"],
  say("Now with no picture. Make the rows in your head.", "thinking"),
  ["askNumber", "A blanket is 8 feet long and 5 feet wide. How many square feet does it cover?", 40, {
    right: [say("Yes! You saw the rows without a picture.", "proud")],
    wrong: [say("Think of 5 rows with 8 squares in each. 8, 16, 24, 32, 40.", "gentle")],
  }],
  ["showGrid", 5, 8],
  ["fillGrid"],
  say("Here it is: 5 rows of 8.", "happy"),
  ["celebrate"],
];

export const READY_LESSONS: Partial<Record<BlindCheckSkill, ClassroomScript>> = {
  "area-of-rectangles": {
    cause: "She does not yet know that area counts the squares that cover a shape.",
    approach: "Cover a floor, count by rows, see why that is multiplying, then do it with no picture.",
    steps: rectangleArea,
  },
};
