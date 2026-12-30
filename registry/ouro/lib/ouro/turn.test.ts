import { describe, expect, it } from "vitest";
import { TURN, angleOf, coast, follow, grab, nearestStop, onTop, place, release, stopFor, under, type Turning } from "@/registry/ouro/lib/ouro/turn";

const moving = (speed: number): Turning => ({ rotation: 0, speed, angle: 0, at: 1 });

describe("turn", () => {
  it("settles on the spring Ouro's own ring does", () => {
    expect(TURN.spring).toEqual({ response: 0.38, damping: 0.55 });
  });

  it.each([
    { index: 0, x: 0, y: -1 },
    { index: 1, x: 1, y: 0 },
    { index: 2, x: 0, y: 1 },
    { index: 3, x: -1, y: 0 },
  ])("places stop $index of four, and finds its angle again", ({ index, x, y }) => {
    const at = place(index, 4);
    expect(at.angle).toBe(index * 90);
    expect(at.x).toBeCloseTo(x, 9);
    expect(at.y).toBeCloseTo(y, 9);
    expect((angleOf(at.x, at.y) + 360) % 360).toBeCloseTo(at.angle, 9);
  });

  it("finds the choice at the top and the one under a finger", () => {
    expect([0, 90, -90, 720].map((rotation) => onTop(rotation, 4))).toEqual([0, 3, 1, 0]);
    // A ring turned by 90 has its last choice at the top and its first on the right.
    expect([0, 90, 180].map((angle) => under(angle, 90, 4))).toEqual([3, 0, 1]);
  });

  it("takes the short way to a stop, and rests on the nearest", () => {
    expect([stopFor(1, 0, 4), stopFor(3, 0, 4), stopFor(1, 350, 8)]).toEqual([-90, 90, 315]);
    expect([nearestStop(44, 4), nearestStop(46, 4), nearestStop(-46, 4), nearestStop(10, 0)]).toEqual([0, 90, -90, 0]);
  });

  it("follows a finger across the bottom, and learns its speed from how long it took", () => {
    const held = grab(0, 170, 0);
    expect(held).toEqual({ rotation: 0, speed: 0, angle: 170, at: 0 });
    const turned = follow(held, -170, 0.1);
    expect(turned.rotation).toBe(20);
    expect(turned.speed).toBeCloseTo(190.6688, 6);
    // A second move keeps less of the first one's speed the longer it takes.
    expect(follow(turned, -170, 0.2).speed).toBeCloseTo(190.6688 * 0.6 ** 6, 6);
    // Two moves at one moment count as the shortest time between them, not as none.
    expect(follow(held, -170, 0).speed).toBeCloseTo(20 * 240 * (1 - 0.6 ** 0.25), 6);
  });

  it("coasts only after a quick finger that let go at once, and never with reduced motion", () => {
    // From four times the slowest speed.
    const flicked = release(moving(160), 1, 4);
    expect(flicked.coastFor).toBeCloseTo(Math.log(1 / 4) / Math.log(0.18), 9);
    expect(flicked.stopsAt).toBeCloseTo((160 - 40) / -Math.log(0.18), 9);
    expect(flicked.rest).toBe(90);
    // The very last moment a finger can lift and still flick.
    expect(release({ ...moving(160), at: 0 }, TURN.heldFor, 4).coastFor).toBeGreaterThan(0);
    for (const still of [release({ ...moving(160), at: 0 }, 0.081, 4), release(moving(TURN.slowest), 1, 4), release(moving(30), 1, 4), release(moving(0), 1, 4), release(moving(160), 1, 4, true)]) {
      expect(still).toEqual({ rest: 0, stopsAt: 0, coastFor: 0 });
    }
  });

  it.each([1, -1])("coasts no faster than the fastest, either way round (%s)", (way) => {
    expect(release(moving(way * 9000), 1, 4)).toEqual(release(moving(way * TURN.fastest), 1, 4));
    expect(coast({ rotation: 10, speed: way * 9000 }, 1)).toBeCloseTo(10 + (way * TURN.fastest * (1 - 0.18)) / -Math.log(0.18), 6);
    expect(coast({ rotation: 10, speed: way * 100 }, 1)).toBeCloseTo(10 + (way * 100 * (1 - 0.18)) / -Math.log(0.18), 6);
  });
});
