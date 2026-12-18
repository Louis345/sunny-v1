import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GrowthFlower } from "../components/AdventurePreparation/GrowthFlower";

// The flower is pictures only: height is what she has learned, droop is what is due, bloom is what she kept.
describe("GrowthFlower", () => {
  const flower = () => screen.getByTestId("growth-flower");

  it("drops one water drop per answer she got right on her own", () => {
    render(<GrowthFlower progress={0.5} before={0.3} drops={3} thirst={0} bloom={false} />);
    expect(screen.getAllByTestId("growth-drop")).toHaveLength(3);
  });

  it("sends no drops when she earned none this board", () => {
    render(<GrowthFlower progress={0.3} before={0.3} drops={0} thirst={0} bloom={false} />);
    expect(screen.queryAllByTestId("growth-drop")).toHaveLength(0);
  });

  it("always shows the goal outline", () => {
    render(<GrowthFlower progress={0} before={0} drops={0} thirst={0} bloom={false} />);
    expect(screen.getByTestId("growth-goal")).toBeInTheDocument();
    expect(flower().dataset.stage).toBe("seed");
  });

  it("shows a bud at full height until she keeps every skill on a later day", () => {
    render(<GrowthFlower progress={1} before={0.8} drops={2} thirst={0} bloom={false} />);
    expect(flower().dataset.stage).toBe("bud");
  });

  it("blooms only when the record says bloom", () => {
    render(<GrowthFlower progress={1} before={1} drops={1} thirst={0} bloom />);
    expect(flower().dataset.stage).toBe("bloom");
  });

  it("droops when thirsty or wilted, with the same height", () => {
    const { rerender } = render(<GrowthFlower progress={0.6} before={0.6} drops={0} thirst={1} bloom={false} />);
    const height = flower().dataset.height;
    expect(flower().dataset.thirst).toBe("thirsty");
    rerender(<GrowthFlower progress={0.6} before={0.6} drops={0} thirst={2} bloom={false} />);
    expect(flower().dataset.thirst).toBe("wilted");
    expect(flower().dataset.height).toBe(height);
  });

  it("is a picture with a name a screen reader can say, and no text on it", () => {
    render(<GrowthFlower progress={0.5} before={0.3} drops={1} thirst={0} bloom={false} />);
    expect(flower()).toHaveAttribute("role", "img");
    expect(flower().textContent).toBe("");
  });
});
