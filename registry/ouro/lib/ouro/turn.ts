export interface TurnSettings {
  friction: number;
  fastest: number;
  slowest: number;
  heldFor: number;
  tapWithin: number;
  spring: { response: number; damping: number };
  reducedFor: number;
}

export const TURN: TurnSettings = Object.freeze({
  friction: 0.18,
  fastest: 2400,
  slowest: 40,
  heldFor: 0.08,
  tapWithin: 8,
  spring: Object.freeze({ response: 0.38, damping: 0.55 }),
  reducedFor: 0.15,
});

export interface Turning {
  rotation: number;
  speed: number;
  angle: number;
  at: number;
}

const round = (value: number) => Math.sign(value) * Math.floor(Math.abs(value) + 0.5) || 0;
const wrap = (index: number, count: number) => ((index % count) + count) % count || 0;
const short = (angle: number) => angle - 360 * round(angle / 360);

export function place(index: number, count: number): { angle: number; x: number; y: number } {
  const angle = (index * 360) / count;
  const turn = (angle * Math.PI) / 180;
  return { angle, x: Math.sin(turn), y: -Math.cos(turn) };
}

export const angleOf = (x: number, y: number): number => (Math.atan2(x, -y) * 180) / Math.PI;
export const onTop = (rotation: number, count: number): number => wrap(round((-rotation * count) / 360), count);
export const under = (angle: number, rotation: number, count: number): number => wrap(round(((angle - rotation) * count) / 360), count);
export const nearestStop = (rotation: number, count: number): number => (round((rotation * count) / 360) * 360) / count || 0;
export const stopFor = (index: number, rotation: number, count: number): number =>
  nearestStop(rotation + short((-index * 360) / count - rotation), count);
export const grab = (rotation: number, angle: number, at: number): Turning => ({ rotation, speed: 0, angle, at });

export function follow(turning: Turning, angle: number, at: number): Turning {
  const moved = short(angle - turning.angle);
  const time = Math.max(at - turning.at, 1 / 240);
  const kept = 0.6 ** (time * 60);
  return { rotation: turning.rotation + moved, speed: turning.speed * kept + (moved / time) * (1 - kept), angle, at };
}

export function release(turning: Turning, at: number, count: number, reduced = false, settings: TurnSettings = TURN): { rest: number; stopsAt: number; coastFor: number } {
  const speed = Math.min(Math.abs(turning.speed), settings.fastest);
  const flicked = !reduced && at - turning.at <= settings.heldFor && speed > settings.slowest;
  const coastFor = flicked ? Math.log(settings.slowest / speed) / Math.log(settings.friction) : 0;
  const stopsAt = coast(turning, coastFor, settings);
  return { rest: nearestStop(stopsAt, count), stopsAt, coastFor };
}

export function coast({ rotation, speed }: Pick<Turning, "rotation" | "speed">, time: number, settings: TurnSettings = TURN): number {
  const start = Math.max(-settings.fastest, Math.min(settings.fastest, speed));
  return rotation + (start * (settings.friction ** time - 1)) / Math.log(settings.friction);
}
