import { compareHLC, type HLC } from '../hlc.js';

export interface LWWRegister<T> {
  value: T;
  hlc: HLC;
}

export function createLWW<T>(value: T, hlc: HLC): LWWRegister<T> {
  return { value, hlc };
}

export function mergeLWW<T>(a: LWWRegister<T>, b: LWWRegister<T>): LWWRegister<T> {
  return compareHLC(a.hlc, b.hlc) >= 0 ? a : b;
}
