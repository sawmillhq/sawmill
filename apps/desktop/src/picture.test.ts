import { expect, test } from "vitest";
import { centreSquare } from "./picture.ts";

test("a picture is the square in the middle of the image", () => {
  expect(centreSquare(400, 300)).toEqual({ x: 50, y: 0, side: 300 });
  expect(centreSquare(300, 401)).toEqual({ x: 0, y: 50, side: 300 });
  expect(centreSquare(256, 256)).toEqual({ x: 0, y: 0, side: 256 });
});
